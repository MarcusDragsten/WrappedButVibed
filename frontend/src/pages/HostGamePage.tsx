import { type MouseEvent, useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowRight, Crown, Disc3, Sparkles, Trophy, Users, Volume2, VolumeX, WifiOff } from 'lucide-react';
import { api, wsUrl } from '../api/client';
import { AnswerShape, PAD_THEMES } from '../components/AnswerShape';
import { MysteryProfileCard } from '../components/MysteryProfileCard';
import { QrCodeBox } from '../components/QrCodeBox';
import { SpotifyPlayerDeck } from '../components/SpotifyPlayerDeck';
import { usePreviewAudioPlayer } from '../hooks/usePreviewAudioPlayer';
import { useSpotifyPlayer } from '../hooks/useSpotifyPlayer';
import { CATEGORY_LABELS, type LiveGameState, type LiveTrackPayload } from '../types/models';
import { safePreviewAudioUrl } from '../utils/spotifyPlayback';
import {
  COUNTDOWN_SFX_MUTED_KEY,
  getActiveTimerCue,
  playIntroCountdownSfx,
  playTimerTickSfx,
  unlockCountdownAudio,
} from '../utils/countdownSfx';
import {
  getIntroCountdownButtonLabel,
  getIntroCountdownDisplay,
  INTRO_COUNTDOWN_START,
  isIntroAdvanceBlocked,
  isIntroCountdownActive,
  shouldScheduleIntroCountdownTimer,
  stepIntroCountdown,
} from '../utils/hostCountdown';
import { computeUnlockedClueStage } from '../utils/profileClues';
import {
  getReconnectDelayMs,
  HOST_KEEPALIVE_INTERVAL_MS,
  isTerminalWsCloseCode,
  startHostKeepalive,
  WS_PING_INTERVAL_MS,
} from '../utils/wsReconnect';

export function HostGamePage() {
  const { pin = '' } = useParams();
  const cleanPin = pin.toUpperCase();
  const [state, setState] = useState<LiveGameState | null>(null);
  const [wsError, setWsError] = useState('');
  const [connectionStatus, setConnectionStatus] = useState<'connected' | 'reconnecting'>('connected');
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [startCountdown, setStartCountdown] = useState<number | null>(null);
  const [lastActiveTrack, setLastActiveTrack] = useState<LiveTrackPayload | null>(null);
  const [spotifyConnected, setSpotifyConnected] = useState<boolean | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewStatusError, setPreviewStatusError] = useState('');
  const [sfxMuted, setSfxMuted] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(COUNTDOWN_SFX_MUTED_KEY) === 'true';
    } catch {
      return false;
    }
  });
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectNowRef = useRef<(() => void) | null>(null);
  const lastPlayedRef = useRef<string>('');
  const pausedIntroKeyRef = useRef<string>('');
  const previewUrlsRef = useRef<Map<string, string | null>>(new Map());
  const lastPreviewPlayedRef = useRef<string>('');
  const lastPreviewStoppedRef = useRef<string>('');
  const lastActiveQuestionIdRef = useRef<string | null>(null);
  const pendingStartRef = useRef<boolean>(false);
  const lastIntroSfxKeyRef = useRef<string>('');
  const lastTimerSfxRef = useRef<{ questionId: string; second: number | null }>({
    questionId: '',
    second: null,
  });

  const spotify = useSpotifyPlayer();
  const {
    status: spotifyStatus,
    deviceId: spotifyDeviceId,
    isPlayPending: spotifyIsPlayPending,
    activate: spotifyActivate,
    reconnect: spotifyReconnect,
    playTrack: spotifyPlayTrack,
    pause: spotifyPause,
    unlockAudio: spotifyUnlockAudio,
  } = spotify;

  const previewPlayer = usePreviewAudioPlayer();
  const {
    unlockAudio: previewUnlockAudio,
    playUrl: previewPlayUrl,
    togglePlay: previewTogglePlay,
    replay: previewReplay,
    pause: previewPause,
    stop: previewStop,
    setVolume: previewSetVolume,
  } = previewPlayer;
  const usePreviewMode = spotifyConnected === false;

  useEffect(() => {
    let active = true;
    api
      .getAuthMe()
      .then((me) => {
        if (active) {
          setSpotifyConnected(Boolean(me.host?.spotify_connected));
        }
      })
      .catch(() => {
        if (active) {
          setSpotifyConnected(false);
        }
      });
    return () => {
      active = false;
    };
  }, []);

  const resetStartCountdown = useCallback(() => {
    pendingStartRef.current = false;
    setStartCountdown(null);
  }, []);

  useEffect(() => {
    const token = sessionStorage.getItem(`wbv_host_${cleanPin}`);
    if (!token) {
      setWsError('Missing host token for this room. Launch the game from Host Studio.');
      return;
    }

    let disposed = false;
    let attempt = 0;
    let reconnectTimer: number | null = null;
    let pingTimer: number | null = null;
    let activeWs: WebSocket | null = null;

    // Periodic HTTP ping keeps free-tier hosting from spinning down during an active quiz.
    const stopKeepalive = startHostKeepalive(
      () => fetch('/api/health', { cache: 'no-store' }),
      HOST_KEEPALIVE_INTERVAL_MS
    );

    const clearReconnectTimer = () => {
      if (reconnectTimer !== null) {
        window.clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
    };

    const clearPingTimer = () => {
      if (pingTimer !== null) {
        window.clearInterval(pingTimer);
        pingTimer = null;
      }
    };

    const scheduleReconnect = () => {
      if (disposed || reconnectTimer !== null) return;
      const delay = getReconnectDelayMs(attempt);
      attempt += 1;
      setConnectionStatus('reconnecting');
      reconnectTimer = window.setTimeout(() => {
        reconnectTimer = null;
        openSocket();
      }, delay);
    };

    const openSocket = () => {
      if (disposed) return;
      clearReconnectTimer();
      clearPingTimer();
      if (activeWs) {
        activeWs.onopen = null;
        activeWs.onmessage = null;
        activeWs.onerror = null;
        activeWs.onclose = null;
        if (
          activeWs.readyState === WebSocket.OPEN ||
          activeWs.readyState === WebSocket.CONNECTING
        ) {
          activeWs.close();
        }
        activeWs = null;
      }

      const ws = new WebSocket(wsUrl(`/ws/host/${cleanPin}?token=${encodeURIComponent(token)}`));
      activeWs = ws;
      wsRef.current = ws;

      ws.onopen = () => {
        if (disposed || activeWs !== ws) return;
        attempt = 0;
        setConnectionStatus('connected');
        setWsError('');
        clearPingTimer();
        pingTimer = window.setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'ping' }));
          }
        }, WS_PING_INTERVAL_MS);
      };

      ws.onmessage = (ev) => {
        if (disposed || activeWs !== ws) return;
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(ev.data) as Record<string, unknown>;
        } catch {
          return;
        }
        if (msg.type === 'pong') return;
        if (msg.type === 'state') {
          attempt = 0;
          setConnectionStatus('connected');
          setWsError('');
          setState(msg as unknown as LiveGameState);
        } else if (msg.type === 'error' && typeof msg.message === 'string') {
          resetStartCountdown();
          setWsError(msg.message);
        } else if (msg.type === 'closed') {
          disposed = true;
          stopKeepalive();
          sessionStorage.removeItem(`wbv_host_${cleanPin}`);
          clearReconnectTimer();
          clearPingTimer();
        }
      };

      ws.onerror = () => {
        resetStartCountdown();
      };

      ws.onclose = (ev) => {
        resetStartCountdown();
        if (disposed || activeWs !== ws) return;
        clearPingTimer();
        activeWs = null;
        if (wsRef.current === ws) {
          wsRef.current = null;
        }
        if (isTerminalWsCloseCode(ev.code)) {
          stopKeepalive();
          setConnectionStatus('connected');
          setState(null);
          setWsError(
            ev.code === 4404 ? 'Room not found or has ended.' : 'Invalid or expired host session.'
          );
          return;
        }
        scheduleReconnect();
      };
    };

    const reconnectImmediately = () => {
      if (disposed) return;
      if (
        !activeWs ||
        activeWs.readyState === WebSocket.CLOSED ||
        activeWs.readyState === WebSocket.CLOSING
      ) {
        clearReconnectTimer();
        setConnectionStatus('reconnecting');
        openSocket();
      }
    };

    reconnectNowRef.current = reconnectImmediately;

    const onOnline = () => reconnectImmediately();
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        reconnectImmediately();
      }
    };

    window.addEventListener('online', onOnline);
    document.addEventListener('visibilitychange', onVisibilityChange);
    openSocket();

    return () => {
      disposed = true;
      reconnectNowRef.current = null;
      stopKeepalive();
      clearReconnectTimer();
      clearPingTimer();
      window.removeEventListener('online', onOnline);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      if (activeWs) {
        activeWs.onopen = null;
        activeWs.onmessage = null;
        activeWs.onerror = null;
        activeWs.onclose = null;
        activeWs.close();
        activeWs = null;
      }
      wsRef.current = null;
    };
  }, [cleanPin, resetStartCountdown]);

  const sendAdvance = useCallback((): boolean => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      resetStartCountdown();
      reconnectNowRef.current?.();
      return false;
    }
    ws.send(JSON.stringify({ type: 'advance' }));
    return true;
  }, [resetStartCountdown]);

  const sendRevealNextClue = useCallback(() => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    ws.send(JSON.stringify({ type: 'reveal_next_clue' }));
  }, []);

  const handleAdvance = useCallback(() => {
    if (!state || state.phase === 'PODIUM') return;
    // Unlock audio synchronously inside the host's click/key gesture before the 3-2-1 countdown.
    spotifyUnlockAudio();
    previewUnlockAudio();
    unlockCountdownAudio();
    if (state.phase === 'QUESTION_INTRO') {
      if (isIntroAdvanceBlocked(state.phase, startCountdown, pendingStartRef.current)) return;
      if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
        resetStartCountdown();
        return;
      }
      setStartCountdown(INTRO_COUNTDOWN_START);
      return;
    }
    sendAdvance();
  }, [
    state,
    startCountdown,
    sendAdvance,
    resetStartCountdown,
    spotifyUnlockAudio,
    previewUnlockAudio,
  ]);

  const handleToggleSfx = useCallback(
    (e: MouseEvent<HTMLButtonElement>) => {
      // Blur so Space keeps advancing the quiz instead of re-toggling SFX.
      e.currentTarget.blur();
      const nextMuted = !sfxMuted;
      setSfxMuted(nextMuted);
      try {
        window.localStorage.setItem(COUNTDOWN_SFX_MUTED_KEY, String(nextMuted));
      } catch {
        // Ignore storage restrictions.
      }
      if (!nextMuted) {
        unlockCountdownAudio();
        playTimerTickSfx(5);
      }
    },
    [sfxMuted]
  );

  // Play 3-2-1-GO! intro countdown cues once per (question, countdown) value
  useEffect(() => {
    if (state?.phase !== 'QUESTION_INTRO' || startCountdown === null) {
      lastIntroSfxKeyRef.current = '';
      return;
    }
    const introKey = state.question?.id ?? String(state.question_index);
    const cueKey = `${introKey}:${startCountdown}`;
    if (lastIntroSfxKeyRef.current === cueKey) return;
    lastIntroSfxKeyRef.current = cueKey;
    if (!sfxMuted) {
      playIntroCountdownSfx(startCountdown);
    }
  }, [state?.phase, state?.question?.id, state?.question_index, startCountdown, sfxMuted]);

  // 3-2-1 countdown before opening voting on QUESTION_INTRO
  useEffect(() => {
    if (state?.phase !== 'QUESTION_INTRO') {
      resetStartCountdown();
      return;
    }
    if (!shouldScheduleIntroCountdownTimer(state.phase, startCountdown)) return;
    const id = window.setTimeout(() => {
      const step = stepIntroCountdown(startCountdown);
      if (step.shouldAdvance) {
        if (pendingStartRef.current) return;
        if (sendAdvance()) {
          pendingStartRef.current = true;
          setStartCountdown(step.nextCountdown);
        }
      } else {
        setStartCountdown(step.nextCountdown);
      }
    }, 1000);
    return () => window.clearTimeout(id);
  }, [startCountdown, state?.phase, sendAdvance, resetStartCountdown]);

  // Keyboard shortcut (Space / ArrowRight) for big-screen presentation remote
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.code === 'Space' || e.code === 'ArrowRight') {
        e.preventDefault();
        if (e.repeat) return;
        handleAdvance();
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [handleAdvance]);

  // Countdown timer & progressive clue clock synced to server started_at_ms
  useEffect(() => {
    const q = state?.question;
    if (state?.phase !== 'QUESTION_ACTIVE' || !q || !q.timer_enabled || !q.started_at_ms) {
      setSecondsLeft(null);
      return;
    }
    const deadline = q.started_at_ms + q.timer_seconds * 1000;
    const tick = () => {
      const now = Date.now();
      setNowMs(now);
      const rem = Math.max(0, Math.ceil((deadline - now) / 1000));
      setSecondsLeft(rem);
    };
    tick();
    const id = window.setInterval(tick, 200);
    return () => window.clearInterval(id);
  }, [state?.phase, state?.question]);

  // Play subtle final-5s clock ticks and time-up chime once per second during QUESTION_ACTIVE
  useEffect(() => {
    const q = state?.question;
    if (state?.phase !== 'QUESTION_ACTIVE' || !q || !q.timer_enabled || secondsLeft === null) {
      if (state?.phase !== 'QUESTION_ACTIVE') {
        lastTimerSfxRef.current = { questionId: '', second: null };
      }
      return;
    }
    const prevSecond =
      lastTimerSfxRef.current.questionId === q.id ? lastTimerSfxRef.current.second : null;
    const cue = getActiveTimerCue(secondsLeft, prevSecond);
    lastTimerSfxRef.current = { questionId: q.id, second: secondsLeft };
    if (cue && !sfxMuted) {
      playTimerTickSfx(secondsLeft);
    }
  }, [state?.phase, state?.question, secondsLeft, sfxMuted]);

  // Retain the currently playing track while on LEADERBOARD / PODIUM
  useEffect(() => {
    if (!state) return;
    if (state.phase === 'LOBBY' || state.phase === 'QUESTION_INTRO') {
      setLastActiveTrack(null);
      lastActiveQuestionIdRef.current = null;
    } else if (state.question?.track) {
      setLastActiveTrack(state.question.track);
      lastActiveQuestionIdRef.current = state.question.id;
    }
  }, [state]);

  const fetchQuestionPreview = useCallback(
    async (questionId: string): Promise<string | null> => {
      if (previewUrlsRef.current.has(questionId)) {
        return previewUrlsRef.current.get(questionId) ?? null;
      }
      try {
        const res = await api.getGameQuestionPreview(cleanPin, questionId);
        const safeUrl = safePreviewAudioUrl(res.preview_url);
        previewUrlsRef.current.set(questionId, safeUrl);
        return safeUrl;
      } catch {
        return null;
      }
    },
    [cleanPin]
  );

  // Auto-cue linked Spotify track when a question goes live; pause cleanly on the next intro
  useEffect(() => {
    if (usePreviewMode) return;
    const q = state?.question;
    if (spotifyStatus === 'idle' || spotifyStatus === 'error') {
      // Allow a fresh auto-play attempt once the host activates or recovers mid-round.
      lastPlayedRef.current = '';
    }
    if (state?.phase === 'QUESTION_INTRO') {
      const introKey = q ? q.id : String(state.question_index);
      if (pausedIntroKeyRef.current !== introKey) {
        pausedIntroKeyRef.current = introKey;
        void spotifyPause();
      }
      return;
    }
    if (spotifyStatus !== 'ready' || !spotifyDeviceId || spotifyIsPlayPending) {
      return;
    }
    if (state?.phase === 'QUESTION_ACTIVE' && q?.track) {
      const key = `${q.id}:${q.track.uri}`;
      if (lastPlayedRef.current !== key) {
        lastPlayedRef.current = key;
        void spotifyPlayTrack(q.track.uri, q.track.start_ms, spotifyDeviceId);
      }
    }
  }, [
    usePreviewMode,
    state?.phase,
    state?.question,
    state?.question_index,
    spotifyStatus,
    spotifyDeviceId,
    spotifyIsPlayPending,
    spotifyPlayTrack,
    spotifyPause,
  ]);

  // Zero-login 30s audio preview lifecycle for non-Spotify hosts:
  // prefetch during QUESTION_INTRO, auto-play on QUESTION_ACTIVE, pause cleanly on reveal/next round
  useEffect(() => {
    if (!usePreviewMode || !state) return;
    const q = state.question;

    if (state.phase === 'LOBBY') {
      lastPreviewPlayedRef.current = '';
      lastPreviewStoppedRef.current = '';
      setPreviewStatusError('');
      setPreviewLoading(false);
      previewStop();
      return;
    }

    if (state.phase === 'QUESTION_INTRO') {
      const introKey = `intro:${q ? q.id : String(state.question_index)}`;
      if (lastPreviewStoppedRef.current !== introKey) {
        lastPreviewStoppedRef.current = introKey;
        setPreviewStatusError('');
        previewStop();
      }
      if (q?.track) {
        void fetchQuestionPreview(q.id);
      }
      return;
    }

    if (state.phase === 'QUESTION_ACTIVE' && q?.track) {
      const playKey = `active:${q.id}`;
      if (lastPreviewPlayedRef.current === playKey) return;
      lastPreviewPlayedRef.current = playKey;
      let cancelled = false;
      setPreviewStatusError('');
      setPreviewLoading(true);
      void (async () => {
        const url = await fetchQuestionPreview(q.id);
        if (cancelled) return;
        setPreviewLoading(false);
        if (!url) {
          setPreviewStatusError('No 30s preview found for this track — use Open in Spotify.');
          return;
        }
        await previewPlayUrl(url);
      })();
      return () => {
        cancelled = true;
      };
    }

    if (state.phase === 'QUESTION_REVEAL') {
      const revealKey = `reveal:${q ? q.id : String(state.question_index)}`;
      if (lastPreviewStoppedRef.current !== revealKey) {
        lastPreviewStoppedRef.current = revealKey;
        previewPause();
      }
    }
  }, [
    usePreviewMode,
    state,
    fetchQuestionPreview,
    previewPlayUrl,
    previewPause,
    previewStop,
  ]);

  const handleReconnectSpotify = useCallback(() => {
    lastPlayedRef.current = '';
    void spotifyReconnect();
  }, [spotifyReconnect]);

  const handleCueTrack = useCallback(
    async (uri: string, startMs: number) => {
      spotifyUnlockAudio();
      const targetDeviceId =
        spotifyStatus === 'ready' && spotifyDeviceId
          ? spotifyDeviceId
          : await spotifyActivate();
      if (!targetDeviceId) return;
      await spotifyPlayTrack(uri, startMs, targetDeviceId);
    },
    [spotifyUnlockAudio, spotifyStatus, spotifyDeviceId, spotifyActivate, spotifyPlayTrack]
  );

  const resolveDeckPreviewUrl = useCallback(async (): Promise<string | null> => {
    const qId = state?.question?.id ?? lastActiveQuestionIdRef.current;
    if (!qId) return null;
    setPreviewStatusError('');
    setPreviewLoading(true);
    try {
      const url = await fetchQuestionPreview(qId);
      if (!url) {
        setPreviewStatusError('No 30s preview found for this track — use Open in Spotify.');
      }
      return url;
    } finally {
      setPreviewLoading(false);
    }
  }, [state?.question?.id, fetchQuestionPreview]);

  const handleReplayPreview = useCallback(async () => {
    previewUnlockAudio();
    const url = await resolveDeckPreviewUrl();
    if (!url) return;
    await previewReplay(url);
  }, [previewUnlockAudio, resolveDeckPreviewUrl, previewReplay]);

  const handleTogglePreview = useCallback(async () => {
    previewUnlockAudio();
    const qId = state?.question?.id ?? lastActiveQuestionIdRef.current;
    if (!qId) return;
    if (previewUrlsRef.current.has(qId)) {
      const cached = previewUrlsRef.current.get(qId) ?? null;
      if (!cached) {
        setPreviewStatusError('No 30s preview found for this track — use Open in Spotify.');
        return;
      }
      await previewTogglePlay(cached);
      return;
    }
    const url = await resolveDeckPreviewUrl();
    if (!url) return;
    await previewPlayUrl(url);
  }, [
    previewUnlockAudio,
    state?.question?.id,
    previewTogglePlay,
    resolveDeckPreviewUrl,
    previewPlayUrl,
  ]);

  const joinUrl = `${window.location.origin}/join/${cleanPin}`;

  const nextLabel: Record<string, string> = {
    LOBBY: 'Start Quiz',
    QUESTION_INTRO: 'Open Voting',
    QUESTION_ACTIVE: 'Lock & Reveal Answer',
    QUESTION_REVEAL:
      state && state.question_index >= state.total_questions - 1
        ? 'Show Final Podium'
        : 'Show Leaderboard',
    LEADERBOARD: 'Next Question',
    PODIUM: 'Game Complete',
  };

  if (wsError && !state) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-[#0B0D0E] px-6 text-center space-y-4">
        <h1 className="text-3xl font-bold">Cannot open Big Screen</h1>
        <p className="text-[#E84545]">{wsError}</p>
        <Link to="/host" className="rounded-lg bg-[#1ED760] px-5 py-2.5 text-sm font-bold text-[#071A0D]">
          Back to Host Studio
        </Link>
      </div>
    );
  }

  if (!state) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#0B0D0E] text-xl text-[#B3BDB8]">
        {connectionStatus === 'reconnecting'
          ? `Reconnecting to room ${cleanPin}…`
          : `Connecting to room ${cleanPin}...`}
      </div>
    );
  }

  const q = state.question;
  const isCountingDown = isIntroCountdownActive(state.phase, startCountdown);
  const deckTrack =
    q?.track ??
    (state.phase === 'LEADERBOARD' || state.phase === 'PODIUM' ? lastActiveTrack : null);
  const pointsMultiplier = q?.points_multiplier ?? 1;
  const unlockedClueStage = q?.profile_dossier
    ? computeUnlockedClueStage({
        phase: state.phase,
        timerEnabled: q.timer_enabled,
        timerSeconds: q.timer_seconds,
        startedAtMs: q.started_at_ms,
        nowMs,
        manualStage: q.unlocked_clue_stage,
      })
    : 1;
  const revealedNickname =
    state.phase === 'QUESTION_REVEAL' &&
    q &&
    q.correct_option_index !== null &&
    q.correct_option_index !== undefined
      ? (q.options[q.correct_option_index] ?? null)
      : null;

  return (
    <div className="flex min-h-screen flex-col bg-[#0B0D0E] text-[#F5F7F5]">
      <header className="border-b border-[#2A3137] bg-[#14171A] px-6 py-4">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Disc3 className="h-7 w-7 text-[#1ED760]" aria-hidden="true" />
            <span className="font-[family-name:var(--font-display)] text-xl font-bold">
              {state.quiz_title}
            </span>
          </div>

          <div className="flex items-center gap-4 sm:gap-6">
            <div className="flex items-center gap-2 text-base font-semibold text-[#B3BDB8]">
              <Users className="h-5 w-5 text-[#1ED760]" aria-hidden="true" />
              <span className="tabular-nums-mono">{state.player_count}</span>
            </div>
            <button
              type="button"
              onClick={handleToggleSfx}
              aria-pressed={!sfxMuted}
              aria-label={sfxMuted ? 'Unmute countdown sound effects' : 'Mute countdown sound effects'}
              title={sfxMuted ? 'Countdown SFX muted — click to enable' : 'Countdown SFX on — click to mute'}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-sm font-semibold transition-colors ${
                sfxMuted
                  ? 'border-[#2A3137] bg-[#0B0D0E] text-[#8B9690] hover:border-[#3D474F] hover:text-[#B3BDB8]'
                  : 'border-[#3D474F] bg-[#1D2226] text-[#F5F7F5] hover:border-[#1ED760]'
              }`}
            >
              {sfxMuted ? (
                <VolumeX className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Volume2 className="h-4 w-4 text-[#1ED760]" aria-hidden="true" />
              )}
              <span>SFX</span>
            </button>
            <div className="rounded-lg bg-[#1D2226] border border-[#3D474F] px-3.5 py-1.5 text-sm">
              <span className="text-[#8B9690] mr-2">PIN</span>
              <span className="tabular-nums-mono font-bold tracking-widest text-[#1ED760]">
                {state.pin}
              </span>
            </div>
            {state.phase !== 'PODIUM' ? (
              <button
                type="button"
                onClick={handleAdvance}
                disabled={isCountingDown}
                className="inline-flex items-center gap-2 rounded-lg bg-[#1ED760] px-5 py-2.5 text-base font-bold text-[#071A0D] hover:bg-[#19C255] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isCountingDown && startCountdown !== null
                  ? getIntroCountdownButtonLabel(startCountdown)
                  : nextLabel[state.phase]}
                {!isCountingDown && <ArrowRight className="h-5 w-5" aria-hidden="true" />}
              </button>
            ) : (
              <Link
                to="/host"
                className="rounded-lg border border-[#3D474F] bg-[#1D2226] px-5 py-2.5 text-base font-semibold text-[#F5F7F5] hover:border-[#1ED760]"
              >
                Exit to Studio
              </Link>
            )}
          </div>
        </div>
      </header>

      {connectionStatus === 'reconnecting' && (
        <div
          role="status"
          aria-live="polite"
          className="flex items-center justify-center gap-2 border-b border-[#F5B82E]/40 bg-[#F5B82E]/15 px-6 py-2 text-sm font-semibold text-[#F5B82E]"
        >
          <WifiOff className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Reconnecting to room…</span>
        </div>
      )}

      <main className="mx-auto flex w-full max-w-7xl flex-1 flex-col justify-center px-8 py-10">
        {state.phase === 'LOBBY' && (
          <div className="grid gap-12 lg:grid-cols-12 lg:items-center">
            <div className="space-y-6 lg:col-span-5">
              <h1 className="text-4xl font-extrabold lg:text-5xl">Join on your phone</h1>
              <p className="text-lg text-[#B3BDB8]">
                Scan the QR code or go to <strong>{window.location.host}/join</strong> and enter:
              </p>
              <div className="tabular-nums-mono inline-block rounded-2xl border-2 border-[#1ED760] bg-[#14171A] px-8 py-5 text-6xl font-bold tracking-[0.2em] text-[#1ED760]">
                {state.pin}
              </div>
              <div>
                <QrCodeBox url={joinUrl} size={220} label={`Join room ${state.pin} QR code`} />
              </div>
            </div>

            <div className="space-y-6 lg:col-span-7">
              <div className="flex items-center justify-between border-b border-[#2A3137] pb-4">
                <h2 className="text-2xl font-bold">
                  Players in Lobby ({state.player_count})
                </h2>
                <span className="text-sm text-[#8B9690]">
                  {state.total_questions} rounds ready · Press Space to advance
                </span>
              </div>

              {state.players.length === 0 ? (
                <p className="py-12 text-xl text-[#8B9690]">
                  Waiting for contestants to scan in...
                </p>
              ) : (
                <div className="flex flex-wrap gap-3">
                  {state.players.map((p) => (
                    <span
                      key={p.id}
                      className={`rounded-xl border px-5 py-3 text-xl font-bold ${
                        p.connected
                          ? 'border-[#3D474F] bg-[#14171A] text-[#F5F7F5]'
                          : 'border-[#2A3137] bg-[#0B0D0E] text-[#8B9690]'
                      }`}
                    >
                      {p.nickname}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {state.phase === 'QUESTION_INTRO' && q && (
          <div className="mx-auto max-w-4xl text-center space-y-6">
            {pointsMultiplier > 1 && (
              <div className="inline-flex items-center gap-2 rounded-full bg-[#F5B82E] px-5 py-2 text-sm font-extrabold uppercase tracking-widest text-[#1A1202] shadow-[0_0_24px_rgba(245,184,46,0.35)]">
                <Crown className="h-4 w-4" aria-hidden="true" />
                {pointsMultiplier}× Points Boss Round
              </div>
            )}
            <p className="tabular-nums-mono text-lg font-bold text-[#1ED760]">
              Round {q.index + 1} of {q.total} · {CATEGORY_LABELS[q.category]}
            </p>
            <h1 className="text-5xl font-extrabold lg:text-6xl">{q.prompt}</h1>
            {q.subtitle && <p className="text-2xl text-[#B3BDB8]">{q.subtitle}</p>}
            {startCountdown !== null ? (
              <div
                role="status"
                aria-live="assertive"
                className="mx-auto mt-6 inline-flex min-w-[18rem] flex-col items-center gap-2 rounded-3xl border-2 border-[#1ED760] bg-[#14171A] px-14 py-8 lg:min-w-[22rem]"
              >
                <span className="text-sm font-bold uppercase tracking-[0.2em] text-[#B3BDB8]">
                  Get ready!
                </span>
                <span className="tabular-nums-mono text-8xl font-extrabold leading-none text-[#1ED760] lg:text-9xl">
                  {getIntroCountdownDisplay(startCountdown)}
                </span>
              </div>
            ) : (
              <p className="pt-4 text-base text-[#8B9690]">
                Press Space or click &ldquo;Open Voting&rdquo; when everyone is ready.
              </p>
            )}
          </div>
        )}

        {(state.phase === 'QUESTION_ACTIVE' || state.phase === 'QUESTION_REVEAL') && q && (
          <div className="space-y-8">
            <div className="flex flex-wrap items-start justify-between gap-6">
              <div className="space-y-2 max-w-4xl">
                <div className="flex flex-wrap items-center gap-3">
                  <p className="tabular-nums-mono text-base font-bold text-[#1ED760]">
                    Round {q.index + 1} / {q.total} · {CATEGORY_LABELS[q.category]}
                  </p>
                  {pointsMultiplier > 1 && !q.profile_dossier && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-[#F5B82E] px-3 py-0.5 text-xs font-extrabold uppercase tracking-wider text-[#1A1202]">
                      <Crown className="h-3.5 w-3.5" aria-hidden="true" />
                      {pointsMultiplier}× BOSS ROUND
                    </span>
                  )}
                </div>
                <h1 className="text-4xl font-extrabold lg:text-5xl">{q.prompt}</h1>
                {q.subtitle && <p className="text-xl text-[#B3BDB8]">{q.subtitle}</p>}
              </div>

              <div className="flex items-center gap-4">
                <div className="rounded-xl border border-[#2A3137] bg-[#14171A] px-5 py-3 text-center">
                  <div className="tabular-nums-mono text-3xl font-bold text-[#F5F7F5]">
                    {q.answered_count}/{state.player_count}
                  </div>
                  <div className="text-xs font-medium text-[#8B9690]">Answers In</div>
                </div>
                {state.phase === 'QUESTION_ACTIVE' && secondsLeft !== null && (
                  <div
                    className={`rounded-xl border px-6 py-3 text-center ${
                      secondsLeft <= 5
                        ? 'border-[#E84545] bg-[#14171A] text-[#E84545]'
                        : 'border-[#1ED760] bg-[#14171A] text-[#1ED760]'
                    }`}
                  >
                    <div className="tabular-nums-mono text-4xl font-bold">{secondsLeft}s</div>
                    <div className="text-xs font-medium text-[#B3BDB8]">Remaining</div>
                  </div>
                )}
              </div>
            </div>

            {q.profile_dossier && (
              <MysteryProfileCard
                dossier={q.profile_dossier}
                revealed={state.phase === 'QUESTION_REVEAL'}
                revealedNickname={revealedNickname}
                unlockedStage={unlockedClueStage}
                pointsMultiplier={pointsMultiplier}
                timerEnabled={q.timer_enabled}
                hasTrack={Boolean(q.track)}
                onRevealNextClue={sendRevealNextClue}
              />
            )}

            {state.phase === 'QUESTION_REVEAL' && q.reveal_detail && !q.profile_dossier && (
              <div className="rounded-2xl border border-[#1ED760] bg-[#14171A] px-6 py-5 text-2xl font-bold text-[#1ED760]">
                {q.reveal_detail}
              </div>
            )}

            {q.kind === 'multiple_choice' ? (
              <div className="grid gap-4 sm:grid-cols-2">
                {q.options.map((opt, idx) => {
                  const theme = PAD_THEMES[idx % 4];
                  const isReveal = state.phase === 'QUESTION_REVEAL';
                  const isCorrect = isReveal && q.correct_option_index === idx;
                  const count = q.option_counts?.[idx] ?? 0;
                  const maxCount = Math.max(1, ...(q.option_counts ?? [1]));
                  const widthPct = Math.round((count / maxCount) * 100);

                  return (
                    <div
                      key={idx}
                      className={`rounded-2xl p-6 transition-opacity ${theme.bg} ${theme.ink} ${
                        isReveal && !isCorrect ? 'opacity-35' : 'opacity-100'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-4">
                        <div className="flex items-center gap-4">
                          <AnswerShape index={idx} size={28} />
                          <span className="text-2xl font-extrabold lg:text-3xl">{opt}</span>
                        </div>
                        {isReveal && (
                          <span className="tabular-nums-mono text-2xl font-bold">
                            {count} {count === 1 ? 'vote' : 'votes'}
                          </span>
                        )}
                      </div>
                      {isReveal && (
                        <div className="mt-4 h-2.5 w-full rounded-full bg-black/25">
                          <div
                            className="h-full rounded-full bg-current"
                            style={{ width: `${widthPct}%` }}
                          />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="rounded-2xl border border-[#2A3137] bg-[#14171A] p-8 space-y-6">
                {state.phase === 'QUESTION_ACTIVE' ? (
                  <p className="text-2xl text-[#B3BDB8]">
                    Contestants are dialing in their closest guess ({q.numeric_unit ?? 'number'})...
                  </p>
                ) : (
                  <>
                    <div className="flex flex-wrap items-baseline gap-4">
                      <span className="text-xl text-[#B3BDB8]">Exact Answer:</span>
                      <span className="tabular-nums-mono text-5xl font-extrabold text-[#1ED760]">
                        {q.correct_numeric_value?.toLocaleString()} {q.numeric_unit ?? ''}
                      </span>
                    </div>
                    {q.numeric_guesses && q.numeric_guesses.length > 0 && (
                      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                        {q.numeric_guesses.map((g, i) => (
                          <div
                            key={`${g.nickname}-${i}`}
                            className="rounded-xl bg-[#1D2226] p-4 space-y-1"
                          >
                            <div className="font-bold text-[#F5F7F5]">{g.nickname}</div>
                            <div className="tabular-nums-mono text-xl font-bold text-[#F5B82E]">
                              {g.value.toLocaleString()}
                            </div>
                            <div className="tabular-nums-mono text-xs text-[#1ED760]">
                              +{g.points} pts
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </>
                )}
              </div>
            )}
          </div>
        )}

        {state.phase === 'LEADERBOARD' && (
          <div className="mx-auto w-full max-w-3xl space-y-6">
            <h1 className="text-4xl font-extrabold">Scoreboard</h1>
            <div className="divide-y divide-[#2A3137] rounded-2xl border border-[#2A3137] bg-[#14171A]">
              {state.leaderboard.slice(0, 8).map((entry) => (
                <div key={entry.player_id} className="flex items-center justify-between px-6 py-4">
                  <div className="flex items-center gap-5">
                    <span className="tabular-nums-mono w-10 text-2xl font-extrabold text-[#1ED760]">
                      #{entry.rank}
                    </span>
                    <div>
                      <div className="text-2xl font-bold">{entry.nickname}</div>
                      {entry.streak >= 2 && (
                        <div className="text-xs font-semibold text-[#FF6B2B]">
                          {entry.streak} in a row
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-5">
                    {entry.rank_delta !== 0 && (
                      <span
                        className={`tabular-nums-mono text-sm font-bold ${
                          entry.rank_delta > 0 ? 'text-[#1ED760]' : 'text-[#E84545]'
                        }`}
                      >
                        {entry.rank_delta > 0 ? `+${entry.rank_delta}` : entry.rank_delta}
                      </span>
                    )}
                    <span className="tabular-nums-mono text-2xl font-extrabold text-[#F5F7F5]">
                      {entry.score.toLocaleString()}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {state.phase === 'PODIUM' && (
          <div className="mx-auto w-full max-w-4xl text-center space-y-10">
            <div className="space-y-2">
              <Trophy className="mx-auto h-14 w-14 text-[#F5B82E]" aria-hidden="true" />
              <h1 className="text-5xl font-extrabold">2026 Wrapped Champions</h1>
            </div>

            <div className="grid gap-6 sm:grid-cols-3 sm:items-end">
              {[1, 0, 2].map((spot) => {
                const entry = state.leaderboard[spot];
                if (!entry) return <div key={spot} />;
                const isFirst = spot === 0;
                const badgeColor =
                  spot === 0 ? 'border-[#F5B82E]' : spot === 1 ? 'border-[#B3BDB8]' : 'border-[#FF6B2B]';
                return (
                  <div
                    key={entry.player_id}
                    className={`rounded-2xl border-2 ${badgeColor} bg-[#14171A] p-6 space-y-2 ${
                      isFirst ? 'sm:py-12' : 'sm:py-8'
                    }`}
                  >
                    <div className="tabular-nums-mono text-xl font-bold text-[#8B9690]">
                      #{entry.rank}
                    </div>
                    <div className="text-3xl font-extrabold">{entry.nickname}</div>
                    <div className="tabular-nums-mono text-2xl font-bold text-[#1ED760]">
                      {entry.score.toLocaleString()} pts
                    </div>
                  </div>
                );
              })}
            </div>

            {state.quiz_id && (
              <div className="pt-2">
                <Link
                  to={`/host/quizzes/${state.quiz_id}/wrapped`}
                  className="inline-flex items-center gap-2.5 rounded-xl bg-[#1ED760] px-7 py-4 text-lg font-extrabold text-[#071A0D] shadow-[0_0_28px_rgba(30,215,96,0.28)] hover:bg-[#19C255]"
                >
                  <Sparkles className="h-5 w-5" aria-hidden="true" />
                  Open Team Wrapped 2026
                  <ArrowRight className="h-5 w-5" aria-hidden="true" />
                </Link>
              </div>
            )}
          </div>
        )}
      </main>

      {usePreviewMode ? (
        <SpotifyPlayerDeck
          track={deckTrack}
          playbackMode="preview"
          sdkStatus="idle"
          sdkMessage=""
          playbackError={previewStatusError || previewPlayer.error}
          isPaused={previewPlayer.isPaused}
          volume={previewPlayer.volume}
          previewLoading={previewLoading || previewPlayer.loading}
          onActivate={() => {}}
          onPlayTrack={() => {
            void handleReplayPreview();
          }}
          onTogglePlay={() => {
            void handleTogglePreview();
          }}
          onVolumeChange={previewSetVolume}
        />
      ) : (
        <SpotifyPlayerDeck
          track={deckTrack}
          sdkStatus={spotify.status}
          sdkMessage={spotify.statusMessage}
          playbackError={spotify.playbackError}
          isPaused={spotify.isPaused}
          volume={spotify.volume}
          onActivate={spotify.activate}
          onReconnect={handleReconnectSpotify}
          onPlayTrack={handleCueTrack}
          onTogglePlay={() => {
            spotify.unlockAudio();
            if (deckTrack) {
              void spotify.toggleOrPlayTrack(deckTrack.uri, deckTrack.start_ms);
            } else {
              void spotify.togglePlay();
            }
          }}
          onSkipBy={spotify.skipBy}
          onVolumeChange={spotify.setVolume}
        />
      )}
    </div>
  );
}
