import { FormEvent, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { CheckCircle2, Crown, Disc3, Trophy, WifiOff, XCircle } from 'lucide-react';
import { api, HttpError, wsUrl } from '../api/client';
import { AnswerShape, PAD_THEMES } from '../components/AnswerShape';
import type { LiveGameState } from '../types/models';
import {
  computeUnlockedClueStage,
  getUnlockedClues,
  TOTAL_CLUE_STAGES,
} from '../utils/profileClues';
import {
  getReconnectDelayMs,
  isTerminalHttpStatus,
  isTerminalWsCloseCode,
  WS_PING_INTERVAL_MS,
} from '../utils/wsReconnect';

export function PlayerPage() {
  const { pin: paramPin } = useParams();
  const navigate = useNavigate();

  const [pinInput, setPinInput] = useState((paramPin ?? '').toUpperCase());
  const [nickname, setNickname] = useState('');
  const [joinedPin, setJoinedPin] = useState('');
  const [reconnectToken, setReconnectToken] = useState('');
  const [state, setState] = useState<LiveGameState | null>(null);
  const [connectionStatus, setConnectionStatus] = useState<'connected' | 'reconnecting'>('connected');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const [numericGuess, setNumericGuess] = useState<number>(0);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectNowRef = useRef<(() => void) | null>(null);

  // Auto-rejoin from sessionStorage when landing on /join/:pin after lock or refresh
  useEffect(() => {
    const clean = (paramPin ?? '').toUpperCase();
    if (!clean) return;
    setPinInput(clean);
    if (joinedPin === clean && reconnectToken) return;
    const saved = sessionStorage.getItem(`wbv_player_${clean}`);
    if (!saved) return;
    let cancelled = false;
    const controller = new AbortController();
    api
      .joinGame(clean, '', saved, {
        signal: controller.signal,
        onWakeupRetry: () => {
          if (!cancelled) setConnectionStatus('reconnecting');
        },
      })
      .then((res) => {
        if (cancelled) return;
        setConnectionStatus('connected');
        setJoinedPin(res.pin);
        setReconnectToken(res.reconnect_token);
      })
      .catch((err) => {
        if (cancelled) return;
        setConnectionStatus('connected');
        // Only drop the saved token on definitive 4xx errors; preserve it across 502/503 cold starts.
        if (err instanceof HttpError && isTerminalHttpStatus(err.status)) {
          sessionStorage.removeItem(`wbv_player_${clean}`);
        } else if (err instanceof Error && err.name !== 'AbortError') {
          setError(err.message);
        }
      });
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [paramPin, joinedPin, reconnectToken]);

  // Own the player WebSocket lifecycle, keepalive ping, and auto-reconnect
  useEffect(() => {
    if (!joinedPin || !reconnectToken) {
      reconnectNowRef.current = null;
      setConnectionStatus('connected');
      return;
    }

    let disposed = false;
    let attempt = 0;
    let reconnectTimer: number | null = null;
    let pingTimer: number | null = null;
    let activeWs: WebSocket | null = null;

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

      const ws = new WebSocket(
        wsUrl(`/ws/player/${joinedPin}?token=${encodeURIComponent(reconnectToken)}`)
      );
      activeWs = ws;
      wsRef.current = ws;

      ws.onopen = () => {
        if (disposed || activeWs !== ws) return;
        attempt = 0;
        setConnectionStatus('connected');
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
          setState(msg as unknown as LiveGameState);
          setError('');
        } else if (msg.type === 'error' && typeof msg.message === 'string') {
          setError(msg.message);
        }
      };

      ws.onclose = (ev) => {
        if (disposed || activeWs !== ws) return;
        clearPingTimer();
        activeWs = null;
        if (wsRef.current === ws) {
          wsRef.current = null;
        }
        if (isTerminalWsCloseCode(ev.code)) {
          sessionStorage.removeItem(`wbv_player_${joinedPin}`);
          setJoinedPin('');
          setReconnectToken('');
          setState(null);
          setConnectionStatus('connected');
          setError('Room closed or session expired.');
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
  }, [joinedPin, reconnectToken]);

  // Reset numeric slider midpoint when a new numeric question starts
  useEffect(() => {
    const q = state?.question;
    if (q?.kind === 'numeric_guess') {
      const lo = q.numeric_min ?? 0;
      const hi = q.numeric_max ?? 100000;
      setNumericGuess(Math.round((lo + hi) / 2));
    }
  }, [state?.question?.id, state?.question?.kind, state?.question?.numeric_min, state?.question?.numeric_max]);

  // Sync progressive clue unlocks with the countdown timer on player phones
  useEffect(() => {
    const q = state?.question;
    if (
      state?.phase !== 'QUESTION_ACTIVE' ||
      !q?.profile_dossier ||
      !q.timer_enabled ||
      !q.started_at_ms
    ) {
      return;
    }
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 250);
    return () => window.clearInterval(id);
  }, [state?.phase, state?.question]);

  async function handleJoin(e: FormEvent) {
    e.preventDefault();
    const clean = pinInput.trim().toUpperCase();
    if (!clean || !nickname.trim()) return;
    setError('');
    setBusy(true);
    try {
      const res = await api.joinGame(clean, nickname.trim());
      sessionStorage.setItem(`wbv_player_${res.pin}`, res.reconnect_token);
      setJoinedPin(res.pin);
      setReconnectToken(res.reconnect_token);
      if (paramPin?.toUpperCase() !== res.pin) {
        navigate(`/join/${res.pin}`, { replace: true });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not join game.');
    } finally {
      setBusy(false);
    }
  }

  function sendAnswer(payload: { option_index?: number; numeric_value?: number }) {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      setConnectionStatus('reconnecting');
      setError('Reconnecting — tap again in a second');
      reconnectNowRef.current?.();
      return;
    }
    ws.send(JSON.stringify({ type: 'answer', ...payload }));
  }

  function submitChoice(optionIndex: number) {
    sendAnswer({ option_index: optionIndex });
  }

  function submitNumeric(e: FormEvent) {
    e.preventDefault();
    sendAnswer({ numeric_value: numericGuess });
  }

  if (!joinedPin || !reconnectToken) {
    return (
      <div className="flex min-h-dvh flex-col justify-center bg-[#0B0D0E] px-6 py-12">
        <div className="mx-auto w-full max-w-sm space-y-8">
          <div className="space-y-2 text-center">
            <Link to="/" className="inline-flex items-center gap-2 text-[#1ED760]">
              <Disc3 className="h-6 w-6" aria-hidden="true" />
              <span className="font-[family-name:var(--font-display)] text-xl font-bold text-[#F5F7F5]">
                WrappedButVibed
              </span>
            </Link>
            <h1 className="text-3xl font-extrabold">Join Game</h1>
            <p className="text-sm text-[#B3BDB8]">No account needed — just a room PIN and nickname.</p>
          </div>

          <form
            onSubmit={handleJoin}
            className="rounded-2xl border border-[#2A3137] bg-[#14171A] p-6 space-y-5"
          >
            <div>
              <label htmlFor="p-pin" className="block text-sm font-medium text-[#B3BDB8] mb-1.5">
                Room PIN
              </label>
              <input
                id="p-pin"
                required
                maxLength={6}
                value={pinInput}
                onChange={(e) => setPinInput(e.target.value.toUpperCase().slice(0, 6))}
                placeholder="A7K9P2"
                className="tabular-nums-mono w-full rounded-lg border border-[#3D474F] bg-[#0B0D0E] px-4 py-3 text-center text-2xl font-bold tracking-widest text-[#F5F7F5] focus:border-[#1ED760] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="p-nick" className="block text-sm font-medium text-[#B3BDB8] mb-1.5">
                Nickname
              </label>
              <input
                id="p-nick"
                required
                maxLength={24}
                value={nickname}
                onChange={(e) => setNickname(e.target.value)}
                placeholder="Your name on the scoreboard"
                className="w-full rounded-lg border border-[#3D474F] bg-[#0B0D0E] px-4 py-3 text-base text-[#F5F7F5] focus:border-[#1ED760] focus:outline-none"
              />
            </div>

            {error && (
              <div role="alert" className="rounded-lg border border-[#E84545] p-3 text-sm text-[#E84545]">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={busy}
              className="w-full rounded-lg bg-[#1ED760] py-3.5 text-base font-bold text-[#071A0D] hover:bg-[#19C255] disabled:opacity-50"
            >
              {busy ? 'Joining...' : 'Join Room'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  const me = state?.me;
  const q = state?.question;
  const pointsMultiplier = q?.points_multiplier ?? 1;
  const unlockedClueStage =
    state && q?.profile_dossier
      ? computeUnlockedClueStage({
          phase: state.phase,
          timerEnabled: q.timer_enabled,
          timerSeconds: q.timer_seconds,
          startedAtMs: q.started_at_ms,
          nowMs,
          manualStage: q.unlocked_clue_stage,
        })
      : 1;
  const unlockedClues = q?.profile_dossier
    ? getUnlockedClues(q.profile_dossier.clues, unlockedClueStage)
    : [];

  return (
    <div className="flex h-dvh flex-col overflow-hidden overscroll-none bg-[#0B0D0E] text-[#F5F7F5]">
      <header className="flex shrink-0 items-center justify-between border-b border-[#2A3137] bg-[#14171A] px-4 py-3">
        <div className="font-bold">{me?.nickname ?? nickname}</div>
        <div className="flex items-center gap-3 text-sm">
          <span className="tabular-nums-mono rounded bg-[#1D2226] px-2.5 py-1 font-bold text-[#1ED760]">
            {(me?.score ?? 0).toLocaleString()} pts
          </span>
          {me?.rank && (
            <span className="tabular-nums-mono text-[#B3BDB8]">#{me.rank}</span>
          )}
        </div>
      </header>

      {connectionStatus === 'reconnecting' && (
        <div
          role="status"
          aria-live="polite"
          className="flex shrink-0 items-center justify-center gap-2 border-b border-[#F5B82E]/40 bg-[#F5B82E]/15 px-4 py-2 text-sm font-semibold text-[#F5B82E]"
        >
          <WifiOff className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Reconnecting to game…</span>
        </div>
      )}

      <main className="mx-auto flex min-h-0 w-full max-w-lg flex-1 flex-col overflow-y-auto overscroll-y-contain px-4 py-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:p-5">
        <div className="my-auto w-full space-y-4">
        {error && (
          <div role="alert" className="rounded-lg border border-[#E84545] bg-[#14171A] p-3 text-sm text-[#E84545]">
            {error}
          </div>
        )}

        {!state || state.phase === 'LOBBY' ? (
          <div className="rounded-2xl border border-[#2A3137] bg-[#14171A] p-8 text-center space-y-3">
            <h1 className="text-2xl font-extrabold">You&apos;re in!</h1>
            <p className="text-sm text-[#B3BDB8]">
              Look at the big screen for <strong>{state?.quiz_title ?? joinedPin}</strong>. Your
              session is saved if your phone locks.
            </p>
          </div>
        ) : state.phase === 'QUESTION_INTRO' ? (
          <div className="rounded-2xl border border-[#2A3137] bg-[#14171A] p-8 text-center space-y-3">
            {pointsMultiplier > 1 && (
              <div className="inline-flex items-center gap-1.5 rounded-full bg-[#F5B82E] px-3.5 py-1 text-xs font-extrabold uppercase tracking-wider text-[#1A1202]">
                <Crown className="h-3.5 w-3.5" aria-hidden="true" />
                {pointsMultiplier}× BOSS ROUND
              </div>
            )}
            <p className="tabular-nums-mono text-sm font-bold text-[#1ED760]">
              Round {(q?.index ?? 0) + 1} of {state.total_questions}
            </p>
            <h1 className="text-2xl font-extrabold">Eyes on the big screen</h1>
            <p className="text-sm text-[#B3BDB8]">Answer buttons unlock in a moment.</p>
          </div>
        ) : state.phase === 'QUESTION_ACTIVE' && q ? (
          me?.has_answered ? (
            <div className="rounded-2xl border border-[#1ED760] bg-[#14171A] p-8 text-center space-y-3">
              <CheckCircle2 className="mx-auto h-12 w-12 text-[#1ED760]" aria-hidden="true" />
              <h1 className="text-2xl font-extrabold">Answer Locked In</h1>
              <p className="text-sm text-[#B3BDB8]">Waiting for the reveal on the big screen...</p>
            </div>
          ) : q.kind === 'multiple_choice' ? (
            <div className="space-y-4">
              {pointsMultiplier > 1 && (
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-[#F5B82E] px-3 py-1 text-xs font-extrabold uppercase tracking-wider text-[#1A1202]">
                    <Crown className="h-3.5 w-3.5" aria-hidden="true" />
                    {pointsMultiplier}× BOSS ROUND
                  </span>
                  {q.profile_dossier && (
                    <span className="tabular-nums-mono text-xs font-bold text-[#F5B82E]">
                      Clues {unlockedClueStage}/{TOTAL_CLUE_STAGES}
                    </span>
                  )}
                </div>
              )}
              <h1 className="text-lg font-bold leading-snug">{q.prompt}</h1>
              {q.profile_dossier && (
                <div
                  aria-label="Unlocked mystery profile clues"
                  className="rounded-xl border border-[#F5B82E]/40 bg-[#14171A] p-3.5 space-y-2.5"
                >
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold uppercase tracking-wider text-[#8B9690]">
                      Wrapped Dossier Clues
                    </span>
                    <span className="tabular-nums-mono font-bold text-[#1ED760]">
                      {unlockedClues.length}/{q.profile_dossier.clues.length} shown
                    </span>
                  </div>
                  <div className="grid gap-2">
                    {unlockedClues.map((clue, idx) => (
                      <div
                        key={`${clue.label}-${idx}`}
                        className="clue-drop-in flex items-baseline justify-between gap-3 rounded-lg bg-[#1D2226] px-3 py-2"
                      >
                        <span className="text-xs font-semibold uppercase tracking-wide text-[#8B9690]">
                          {clue.label}
                        </span>
                        <span className="text-right text-sm font-bold text-[#F5F7F5]">
                          {clue.value}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              <div className="grid grid-cols-2 gap-3">
                {q.options.map((opt, idx) => {
                  const theme = PAD_THEMES[idx % 4];
                  return (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => submitChoice(idx)}
                      className={`flex min-h-28 sm:min-h-32 flex-col items-center justify-center gap-3 rounded-2xl p-4 text-center font-extrabold break-words touch-manipulation ${theme.bg} ${theme.hover} ${theme.ink}`}
                    >
                      <AnswerShape index={idx} size={28} />
                      <span className="w-full text-base leading-tight">{opt}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <form
              onSubmit={submitNumeric}
              className="rounded-2xl border border-[#2A3137] bg-[#14171A] p-6 space-y-6"
            >
              {pointsMultiplier > 1 && (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-[#F5B82E] px-3 py-1 text-xs font-extrabold uppercase tracking-wider text-[#1A1202]">
                  <Crown className="h-3.5 w-3.5" aria-hidden="true" />
                  {pointsMultiplier}× BOSS ROUND
                </span>
              )}
              <h1 className="text-xl font-bold">{q.prompt}</h1>
              <div className="space-y-3">
                <div className="tabular-nums-mono text-center text-4xl font-extrabold text-[#1ED760]">
                  {numericGuess.toLocaleString()} {q.numeric_unit ?? ''}
                </div>
                <input
                  type="range"
                  min={q.numeric_min ?? 0}
                  max={q.numeric_max ?? 100000}
                  step={(q.numeric_max ?? 100) > 1000 ? 100 : 1}
                  value={numericGuess}
                  onChange={(e) => setNumericGuess(Number(e.target.value))}
                  aria-label="Numeric guess slider"
                  className="w-full accent-[#1ED760]"
                />
                <input
                  type="number"
                  step="any"
                  value={numericGuess}
                  onChange={(e) => setNumericGuess(Number(e.target.value))}
                  aria-label="Exact numeric guess"
                  className="tabular-nums-mono w-full rounded-lg border border-[#3D474F] bg-[#0B0D0E] px-4 py-3 text-center text-lg font-bold text-[#F5F7F5]"
                />
              </div>
              <button
                type="submit"
                className="w-full rounded-lg bg-[#1ED760] py-4 text-base font-bold text-[#071A0D] hover:bg-[#19C255]"
              >
                Lock In Guess
              </button>
            </form>
          )
        ) : state.phase === 'QUESTION_REVEAL' ? (
          <div className="rounded-2xl border border-[#2A3137] bg-[#14171A] p-8 text-center space-y-4">
            {me?.last_answer?.is_correct ? (
              <>
                <CheckCircle2 className="mx-auto h-14 w-14 text-[#1ED760]" aria-hidden="true" />
                <h1 className="text-3xl font-extrabold text-[#1ED760]">
                  +{me.last_answer.points_awarded.toLocaleString()} pts
                </h1>
                {pointsMultiplier > 1 && (
                  <p className="inline-flex items-center gap-1 rounded-full bg-[#F5B82E] px-3 py-0.5 text-xs font-extrabold uppercase tracking-wider text-[#1A1202]">
                    <Crown className="h-3.5 w-3.5" aria-hidden="true" />
                    {pointsMultiplier}× Boss Bonus
                  </p>
                )}
                <p className="text-sm text-[#B3BDB8]">Nice call! Streak: {me.streak}</p>
              </>
            ) : (
              <>
                <XCircle className="mx-auto h-14 w-14 text-[#E84545]" aria-hidden="true" />
                <h1 className="text-3xl font-extrabold">Not this round</h1>
                <p className="text-sm text-[#B3BDB8]">Check the big screen for the reveal.</p>
              </>
            )}
          </div>
        ) : state.phase === 'LEADERBOARD' ? (
          <div className="rounded-2xl border border-[#2A3137] bg-[#14171A] p-8 text-center space-y-3">
            <p className="text-sm text-[#B3BDB8]">Current Standing</p>
            <h1 className="tabular-nums-mono text-5xl font-extrabold text-[#1ED760]">
              #{me?.rank ?? '—'}
            </h1>
            <p className="tabular-nums-mono text-xl font-bold">
              {(me?.score ?? 0).toLocaleString()} points
            </p>
          </div>
        ) : (
          <div className="rounded-2xl border border-[#F5B82E] bg-[#14171A] p-8 text-center space-y-4">
            <Trophy className="mx-auto h-14 w-14 text-[#F5B82E]" aria-hidden="true" />
            <h1 className="text-3xl font-extrabold">Final Rank: #{me?.rank ?? '—'}</h1>
            <p className="tabular-nums-mono text-2xl font-bold text-[#1ED760]">
              {(me?.score ?? 0).toLocaleString()} points
            </p>
            <Link
              to="/"
              className="inline-block rounded-lg border border-[#3D474F] px-5 py-2.5 text-sm font-semibold text-[#F5F7F5]"
            >
              Done
            </Link>
          </div>
        )}
        </div>
      </main>
    </div>
  );
}
