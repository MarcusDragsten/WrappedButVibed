import { useEffect, useSyncExternalStore } from 'react';
import { api } from '../api/client';
import {
  clampSeekPosition,
  isBenignSpotifySdkError,
  playTrackWithAutoReconnect,
  SPOTIFY_PLAYER_NAME,
  toggleOrPlayTrackAction,
} from '../utils/spotifyPlayback';

const SDK_SCRIPT_SRC = 'https://sdk.scdn.co/spotify-player.js';
const CHANNEL_NAME = 'wbv-spotify-player';
const UNMOUNT_DISCONNECT_GRACE_MS = 1500;
const TAB_ID =
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function'
      ? Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) =>
          b.toString(16).padStart(2, '0')
        ).join('')
      : String(Date.now());

interface SpotifyPlaybackState {
  position: number;
  duration: number;
  paused: boolean;
  track_window?: {
    current_track?: {
      uri?: string | null;
    } | null;
  } | null;
}

interface SpotifyWebPlayerInstance {
  connect: () => Promise<boolean>;
  disconnect: () => void;
  activateElement?: () => Promise<void>;
  togglePlay: () => Promise<void>;
  pause: () => Promise<void>;
  setVolume: (v: number) => Promise<void>;
  getCurrentState: () => Promise<SpotifyPlaybackState | null>;
  seek: (positionMs: number) => Promise<void>;
  addListener: (event: string, cb: (payload: Record<string, unknown> | null) => void) => void;
}

declare global {
  interface Window {
    Spotify?: {
      Player: new (opts: {
        name: string;
        getOAuthToken: (cb: (token: string) => void) => void;
        volume?: number;
      }) => SpotifyWebPlayerInstance;
    };
    onSpotifyWebPlaybackSDKReady?: () => void;
  }
}

export type SdkStatus = 'idle' | 'connecting' | 'ready' | 'non_premium' | 'error';

interface SpotifyPlayerSnapshot {
  status: SdkStatus;
  statusMessage: string;
  playbackError: string;
  deviceId: string | null;
  isPaused: boolean;
  isPlayPending: boolean;
  currentTrackUri: string | null;
  volume: number;
}

let sharedSnapshot: SpotifyPlayerSnapshot = {
  status: 'idle',
  statusMessage: '',
  playbackError: '',
  deviceId: null,
  isPaused: true,
  isPlayPending: false,
  currentTrackUri: null,
  volume: 0.8,
};

let sharedPlayer: SpotifyWebPlayerInstance | null = null;
let readyPromise: Promise<string | null> | null = null;
let sdkLoadPromise: Promise<void> | null = null;
let connectionGeneration = 0;
let playGeneration = 0;
let inFlightPlay: { uri: string; startMs: number; promise: Promise<boolean> } | null = null;
let unloadListenerRegistered = false;
let activeHookCount = 0;
let unmountDisconnectTimer: number | null = null;
let playerChannel: BroadcastChannel | null = null;
const subscribers = new Set<() => void>();

function notifySubscribers() {
  for (const listener of subscribers) {
    listener();
  }
}

function setSnapshot(patch: Partial<SpotifyPlayerSnapshot>) {
  sharedSnapshot = { ...sharedSnapshot, ...patch };
  notifySubscribers();
}

function subscribe(listener: () => void): () => void {
  subscribers.add(listener);
  return () => {
    subscribers.delete(listener);
  };
}

function getSnapshot(): SpotifyPlayerSnapshot {
  return sharedSnapshot;
}

function clearUnmountDisconnectTimer() {
  if (unmountDisconnectTimer !== null && typeof window !== 'undefined') {
    window.clearTimeout(unmountDisconnectTimer);
  }
  unmountDisconnectTimer = null;
}

function ensurePlayerChannel(): BroadcastChannel | null {
  if (playerChannel) return playerChannel;
  if (typeof BroadcastChannel === 'undefined') return null;
  try {
    const channel = new BroadcastChannel(CHANNEL_NAME);
    channel.addEventListener('message', (event: MessageEvent) => {
      const data = event.data as { type?: unknown; tabId?: unknown } | null;
      if (!data || data.type !== 'claim' || data.tabId === TAB_ID) return;
      if (
        sharedPlayer ||
        readyPromise ||
        sharedSnapshot.deviceId ||
        sharedSnapshot.status === 'ready' ||
        sharedSnapshot.status === 'connecting'
      ) {
        disconnectSharedPlayer({ resetStatus: true });
      }
    });
    playerChannel = channel;
    return channel;
  } catch {
    return null;
  }
}

function claimTabOwnership() {
  const channel = ensurePlayerChannel();
  if (!channel) return;
  try {
    channel.postMessage({ type: 'claim', tabId: TAB_ID });
  } catch {
    // Ignore BroadcastChannel postMessage failures
  }
}

function ensureBeforeUnloadCleanup() {
  if (unloadListenerRegistered || typeof window === 'undefined') return;
  unloadListenerRegistered = true;
  window.addEventListener('beforeunload', () => {
    clearUnmountDisconnectTimer();
    sharedPlayer?.disconnect();
    sharedPlayer = null;
    try {
      playerChannel?.close();
    } catch {
      // Ignore channel close failures during unload
    }
    playerChannel = null;
  });
}

function loadSdkScript(): Promise<void> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return Promise.reject(new Error('Spotify SDK unavailable outside browser.'));
  }
  if (window.Spotify?.Player) {
    return Promise.resolve();
  }
  if (sdkLoadPromise) {
    return sdkLoadPromise;
  }

  const promise = new Promise<void>((resolve, reject) => {
    let settled = false;
    let timeoutId: number | null = null;

    const finish = (err?: Error) => {
      if (settled) return;
      settled = true;
      if (timeoutId !== null) {
        window.clearTimeout(timeoutId);
      }
      if (err) {
        sdkLoadPromise = null;
        reject(err);
      } else {
        resolve();
      }
    };

    const previousReady = window.onSpotifyWebPlaybackSDKReady;
    window.onSpotifyWebPlaybackSDKReady = () => {
      previousReady?.();
      finish();
    };

    timeoutId = window.setTimeout(() => {
      if (window.Spotify?.Player) {
        finish();
      } else {
        finish(new Error('Timed out loading Spotify Web Playback SDK.'));
      }
    }, 15000);

    const existing = document.querySelector<HTMLScriptElement>(`script[src="${SDK_SCRIPT_SRC}"]`);
    if (existing) {
      if (window.Spotify?.Player) {
        finish();
        return;
      }
      existing.addEventListener('error', () => {
        finish(new Error('Failed to load Spotify Web Playback SDK.'));
      });
      existing.addEventListener('load', () => {
        if (window.Spotify?.Player) {
          finish();
        }
      });
      return;
    }

    const script = document.createElement('script');
    script.src = SDK_SCRIPT_SRC;
    script.async = true;
    script.onerror = () => {
      script.remove();
      finish(new Error('Failed to load Spotify Web Playback SDK.'));
    };
    document.body.appendChild(script);
  });

  sdkLoadPromise = promise;
  return promise;
}

function unlockAudio(): void {
  const player = sharedPlayer;
  if (!player?.activateElement) return;
  try {
    void player.activateElement().catch(() => {});
  } catch {
    // Ignore synchronous activateElement errors outside user gestures
  }
}

function disconnectSharedPlayer(options?: { resetStatus?: boolean; preservePlay?: boolean }) {
  clearUnmountDisconnectTimer();
  connectionGeneration += 1;
  readyPromise = null;
  if (!options?.preservePlay) {
    playGeneration += 1;
    inFlightPlay = null;
  }
  if (sharedPlayer) {
    try {
      sharedPlayer.disconnect();
    } catch {
      // Ignore disconnect errors on stale SDK instances
    }
    sharedPlayer = null;
  }
  setSnapshot({
    ...(options?.resetStatus ? { status: 'idle' as SdkStatus, statusMessage: '' } : {}),
    ...(!options?.preservePlay ? { isPlayPending: false } : {}),
    deviceId: null,
    isPaused: true,
    currentTrackUri: null,
    playbackError: '',
  });
}

function activate(options?: { force?: boolean; preservePlay?: boolean }): Promise<string | null> {
  ensureBeforeUnloadCleanup();
  claimTabOwnership();
  const force = Boolean(options?.force);

  if (!force && sharedSnapshot.deviceId && sharedPlayer && sharedSnapshot.status === 'ready') {
    unlockAudio();
    return Promise.resolve(sharedSnapshot.deviceId);
  }
  if (!force && readyPromise) {
    unlockAudio();
    return readyPromise;
  }
  if (force) {
    disconnectSharedPlayer({ preservePlay: options?.preservePlay });
  }

  const gen = ++connectionGeneration;
  let initialToken: string | null = null;

  const createPlayerInstance = () => {
    if (!window.Spotify?.Player) {
      throw new Error('Spotify SDK unavailable in this browser.');
    }
    return new window.Spotify.Player({
      name: SPOTIFY_PLAYER_NAME,
      getOAuthToken: (cb) => {
        if (initialToken) {
          const token = initialToken;
          initialToken = null;
          cb(token);
          return;
        }
        api
          .getSpotifyToken()
          .then((res) => cb(res.access_token))
          .catch(() => cb(''));
      },
      volume: sharedSnapshot.volume,
    });
  };

  // Instantiate & call activateElement() synchronously while the browser click gesture is active.
  let prebuiltPlayer: SpotifyWebPlayerInstance | null = null;
  let activateElementPromise: Promise<void> | undefined;
  if (typeof window !== 'undefined' && window.Spotify?.Player) {
    sharedPlayer?.disconnect();
    prebuiltPlayer = createPlayerInstance();
    sharedPlayer = prebuiltPlayer;
    if (prebuiltPlayer.activateElement) {
      activateElementPromise = prebuiltPlayer.activateElement().catch(() => {});
    }
  }

  const promise = (async (): Promise<string | null> => {
    setSnapshot({
      status: 'connecting',
      statusMessage: 'Connecting Spotify Web Playback SDK...',
      playbackError: '',
      deviceId: null,
      currentTrackUri: null,
    });

    let activePlayer = prebuiltPlayer;
    try {
      // Verify host has a live Spotify session before connecting the device
      const tokenRes = await api.getSpotifyToken();
      initialToken = tokenRes.access_token;

      if (gen !== connectionGeneration) {
        activePlayer?.disconnect();
        return null;
      }

      if (!activePlayer) {
        await loadSdkScript();
        if (gen !== connectionGeneration) return null;
        sharedPlayer?.disconnect();
        activePlayer = createPlayerInstance();
        sharedPlayer = activePlayer;
        if (activePlayer.activateElement) {
          activateElementPromise = activePlayer.activateElement().catch(() => {});
        }
      }

      if (activateElementPromise) {
        await activateElementPromise;
      }
      if (gen !== connectionGeneration) {
        activePlayer.disconnect();
        return null;
      }

      let resolveReady!: (id: string | null) => void;
      let settled = false;
      const finishReady = (id: string | null) => {
        if (settled) return;
        settled = true;
        resolveReady(id);
      };
      const waitForReady = new Promise<string | null>((resolve) => {
        resolveReady = resolve;
      });
      const timeoutId = window.setTimeout(() => {
        if (!settled) {
          if (gen === connectionGeneration) {
            setSnapshot({
              status: 'error',
              statusMessage: 'Timed out connecting Spotify Web Player.',
            });
          }
          finishReady(null);
        }
      }, 15000);

      activePlayer.addListener('ready', (payload) => {
        if (gen !== connectionGeneration) return;
        const id = String(payload?.device_id ?? '') || null;
        setSnapshot({
          deviceId: id,
          status: id ? 'ready' : 'error',
          statusMessage: id ? 'Spotify Web Player ready.' : 'Spotify device ID missing.',
          playbackError: '',
        });
        finishReady(id);
      });

      activePlayer.addListener('not_ready', () => {
        if (gen !== connectionGeneration) return;
        setSnapshot({
          deviceId: null,
          status: 'error',
          statusMessage: 'Spotify device went offline.',
        });
        finishReady(null);
      });

      activePlayer.addListener('account_error', () => {
        if (gen !== connectionGeneration) return;
        // 2026 rule: detect non-Premium via SDK account_error, not GET /me.product
        setSnapshot({
          deviceId: null,
          status: 'non_premium',
          statusMessage:
            'In-browser Spotify playback requires Spotify Premium. Use the Open in Spotify fallback.',
        });
        finishReady(null);
      });

      activePlayer.addListener('authentication_error', (payload) => {
        if (gen !== connectionGeneration) return;
        setSnapshot({
          deviceId: null,
          status: 'error',
          statusMessage: String(payload?.message ?? 'Spotify authentication error.'),
        });
        finishReady(null);
      });

      activePlayer.addListener('initialization_error', (payload) => {
        if (gen !== connectionGeneration) return;
        setSnapshot({
          deviceId: null,
          status: 'error',
          statusMessage: String(payload?.message ?? 'Spotify player initialization error.'),
        });
        finishReady(null);
      });

      activePlayer.addListener('playback_error', (payload) => {
        if (gen !== connectionGeneration) return;
        const msg = String(payload?.message ?? 'Spotify playback error.');
        if (isBenignSpotifySdkError(msg)) return;
        setSnapshot({
          playbackError: msg,
          statusMessage: msg,
        });
      });

      activePlayer.addListener('autoplay_failed', () => {
        if (gen !== connectionGeneration) return;
        const msg = 'Browser blocked automatic audio playback — click Play to unlock audio.';
        setSnapshot({
          isPaused: true,
          playbackError: msg,
          statusMessage: msg,
        });
      });

      activePlayer.addListener('player_state_changed', (payload) => {
        if (gen !== connectionGeneration) return;
        if (!payload) {
          setSnapshot({ isPaused: true, currentTrackUri: null });
          return;
        }
        const state = payload as unknown as Partial<SpotifyPlaybackState>;
        const patch: Partial<SpotifyPlayerSnapshot> = {};
        if (typeof state.paused === 'boolean') {
          patch.isPaused = state.paused;
          if (!state.paused) {
            patch.playbackError = '';
          }
        }
        const uri = state.track_window?.current_track?.uri;
        patch.currentTrackUri = typeof uri === 'string' && uri ? uri : null;
        setSnapshot(patch);
      });

      const ok = await activePlayer.connect();
      if (!ok && gen === connectionGeneration) {
        setSnapshot({
          status: 'error',
          statusMessage: 'Could not connect to Spotify Web Player.',
        });
        finishReady(null);
      }

      const resolvedId = await waitForReady;
      window.clearTimeout(timeoutId);
      return resolvedId;
    } catch (err) {
      if (gen === connectionGeneration) {
        if (activePlayer) {
          try {
            activePlayer.disconnect();
          } catch {
            // Ignore cleanup failure
          }
          if (sharedPlayer === activePlayer) {
            sharedPlayer = null;
          }
        }
        setSnapshot({
          status: 'error',
          deviceId: null,
          statusMessage: err instanceof Error ? err.message : 'Spotify player error.',
        });
      }
      return null;
    } finally {
      if (gen === connectionGeneration) {
        readyPromise = null;
      }
    }
  })();

  readyPromise = promise;
  return promise;
}

function reconnect(): Promise<string | null> {
  return activate({ force: true });
}

async function playTrack(
  uri: string,
  startMs = 0,
  overrideDeviceId?: string
): Promise<boolean> {
  unlockAudio();
  const normalizedStartMs = Math.max(0, Math.round(startMs));
  if (
    inFlightPlay &&
    inFlightPlay.uri === uri &&
    inFlightPlay.startMs === normalizedStartMs
  ) {
    return inFlightPlay.promise;
  }

  if (!overrideDeviceId && !sharedSnapshot.deviceId && !readyPromise) {
    setSnapshot({
      playbackError: 'Spotify Web Player is not connected. Click Activate Spotify Web Player.',
    });
    return false;
  }

  const myPlayGen = ++playGeneration;
  const isSuperseded = () => myPlayGen !== playGeneration;

  const run = (async (): Promise<boolean> => {
    setSnapshot({ isPlayPending: true });
    try {
      const targetDeviceId =
        overrideDeviceId ?? sharedSnapshot.deviceId ?? (readyPromise ? await readyPromise : null);
      if (isSuperseded()) {
        return false;
      }
      if (!targetDeviceId) {
        setSnapshot({
          playbackError: 'Spotify Web Player is not connected. Click Activate Spotify Web Player.',
        });
        return false;
      }

      const result = await playTrackWithAutoReconnect({
        deviceId: targetDeviceId,
        uri,
        startMs: normalizedStartMs,
        playerName: SPOTIFY_PLAYER_NAME,
        getAccessToken: async () => (await api.getSpotifyToken()).access_token,
        reconnectDevice: () =>
          isSuperseded() ? Promise.resolve(null) : activate({ force: true, preservePlay: true }),
        shouldAbort: isSuperseded,
      });
      if (isSuperseded()) {
        return false;
      }
      if (!result.ok) {
        const msg =
          result.errorMessage ?? 'Spotify playback failed — try Reconnect or Open in Spotify.';
        if (sharedSnapshot.status !== 'non_premium') {
          setSnapshot({
            playbackError: msg,
            statusMessage: msg,
          });
        }
        return false;
      }
      setSnapshot({
        ...(result.resolvedDeviceId && sharedSnapshot.status === 'ready'
          ? { deviceId: result.resolvedDeviceId }
          : {}),
        isPaused: false,
        currentTrackUri: uri,
        playbackError: '',
        statusMessage: 'Spotify Web Player ready.',
      });
      return true;
    } catch (err) {
      if (isSuperseded()) {
        return false;
      }
      const msg =
        err instanceof Error
          ? `Spotify playback failed: ${err.message}`
          : 'Spotify playback failed — try Reconnect or Open in Spotify.';
      setSnapshot({
        playbackError: msg,
        statusMessage: msg,
      });
      return false;
    } finally {
      if (!isSuperseded()) {
        inFlightPlay = null;
        setSnapshot({ isPlayPending: false });
      }
    }
  })();

  inFlightPlay = { uri, startMs: normalizedStartMs, promise: run };
  return run;
}

async function toggleOrPlayTrack(uri: string, startMs = 0): Promise<boolean> {
  unlockAudio();
  if (sharedSnapshot.status !== 'ready' || !sharedPlayer || !sharedSnapshot.deviceId) {
    const id = await activate();
    if (!id) return false;
    return playTrack(uri, startMs, id);
  }
  return toggleOrPlayTrackAction(sharedPlayer, uri, startMs, (trackUri, posMs) =>
    playTrack(trackUri, posMs)
  );
}

async function togglePlay(): Promise<void> {
  unlockAudio();
  const player = sharedPlayer;
  if (!player) return;
  try {
    const state = await player.getCurrentState();
    if (!state || !state.track_window?.current_track?.uri || state.duration <= 0) {
      return;
    }
    await player.togglePlay();
  } catch {
    // Ignore togglePlay errors when no track is loaded
  }
}

async function pause(): Promise<void> {
  playGeneration += 1;
  inFlightPlay = null;
  const player = sharedPlayer;
  if (player) {
    try {
      const state = await player.getCurrentState();
      if (state && !state.paused && state.track_window?.current_track?.uri) {
        await player.pause();
      }
    } catch {
      // Ignore pause errors if no active playback exists
    }
  }
  setSnapshot({ isPaused: true, isPlayPending: false, playbackError: '' });
}

async function skipBy(deltaMs: number): Promise<boolean> {
  const player = sharedPlayer;
  if (!player) return false;
  try {
    const state = await player.getCurrentState();
    if (!state) return false;
    const nextPos = clampSeekPosition(state.position, deltaMs, state.duration);
    await player.seek(nextPos);
    return true;
  } catch {
    return false;
  }
}

async function setVolume(val: number): Promise<void> {
  setSnapshot({ volume: val });
  await sharedPlayer?.setVolume(val);
}

export function useSpotifyPlayer() {
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);

  useEffect(() => {
    activeHookCount += 1;
    clearUnmountDisconnectTimer();
    ensureBeforeUnloadCleanup();
    ensurePlayerChannel();
    // Passively preload SDK script so Spotify.Player is synchronously available on click.
    void loadSdkScript().catch(() => {});
    return () => {
      activeHookCount = Math.max(0, activeHookCount - 1);
      if (!sharedSnapshot.isPaused) {
        void pause();
      }
      if (activeHookCount === 0 && typeof window !== 'undefined') {
        clearUnmountDisconnectTimer();
        // Disconnect shortly after leaving all player routes so non-player tabs (e.g. /join) never hold a zombie device.
        unmountDisconnectTimer = window.setTimeout(() => {
          unmountDisconnectTimer = null;
          if (
            activeHookCount === 0 &&
            (sharedPlayer || readyPromise || sharedSnapshot.status !== 'idle')
          ) {
            disconnectSharedPlayer({ resetStatus: true });
          }
        }, UNMOUNT_DISCONNECT_GRACE_MS);
      }
    };
  }, []);

  return {
    status: snapshot.status,
    statusMessage: snapshot.statusMessage,
    playbackError: snapshot.playbackError,
    deviceId: snapshot.deviceId,
    isPaused: snapshot.isPaused,
    isPlayPending: snapshot.isPlayPending,
    currentTrackUri: snapshot.currentTrackUri,
    volume: snapshot.volume,
    activate,
    reconnect,
    unlockAudio,
    playTrack,
    toggleOrPlayTrack,
    togglePlay,
    pause,
    skipBy,
    setVolume,
  };
}
