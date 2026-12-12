import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api/client';
import { clampSeekPosition } from '../utils/spotifyPlayback';

interface SpotifyPlaybackState {
  position: number;
  duration: number;
  paused: boolean;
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
  addListener: (event: string, cb: (payload: Record<string, unknown>) => void) => void;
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

export function useSpotifyPlayer() {
  const [status, setStatus] = useState<SdkStatus>('idle');
  const [statusMessage, setStatusMessage] = useState('');
  const [deviceId, setDeviceId] = useState<string | null>(null);
  const [isPaused, setIsPaused] = useState(true);
  const [volume, setVolumeState] = useState(0.8);
  const playerRef = useRef<SpotifyWebPlayerInstance | null>(null);
  const deviceIdRef = useRef<string | null>(null);
  const readyPromiseRef = useRef<Promise<string | null> | null>(null);

  const loadSdkScript = useCallback((): Promise<void> => {
    if (window.Spotify?.Player) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const existing = document.querySelector<HTMLScriptElement>(
        'script[src="https://sdk.scdn.co/spotify-player.js"]'
      );
      window.onSpotifyWebPlaybackSDKReady = () => resolve();
      if (!existing) {
        const script = document.createElement('script');
        script.src = 'https://sdk.scdn.co/spotify-player.js';
        script.async = true;
        script.onerror = () => reject(new Error('Failed to load Spotify Web Playback SDK.'));
        document.body.appendChild(script);
      }
    });
  }, []);

  const activate = useCallback(async (): Promise<string | null> => {
    if (deviceIdRef.current && playerRef.current) {
      return deviceIdRef.current;
    }
    if (readyPromiseRef.current) {
      return readyPromiseRef.current;
    }

    const promise = (async (): Promise<string | null> => {
      setStatus('connecting');
      setStatusMessage('Connecting Spotify Web Playback SDK...');
      try {
        // Verify host has a live Spotify session first
        await api.getSpotifyToken();
        await loadSdkScript();
        if (!window.Spotify?.Player) {
          throw new Error('Spotify SDK unavailable in this browser.');
        }

        playerRef.current?.disconnect();
        deviceIdRef.current = null;
        setDeviceId(null);

        const player = new window.Spotify.Player({
          name: 'WrappedButVibed Big Screen',
          getOAuthToken: (cb) => {
            api
              .getSpotifyToken()
              .then((res) => cb(res.access_token))
              .catch(() => cb(''));
          },
          volume,
        });

        // Must be invoked inside explicit host click gesture to unlock browser audio
        if (player.activateElement) {
          await player.activateElement();
        }

        let resolveReady!: (id: string | null) => void;
        let settled = false;
        const finishReady = (id: string | null) => {
          if (settled) return;
          settled = true;
          resolveReady(id);
        };
        const readyPromise = new Promise<string | null>((resolve) => {
          resolveReady = resolve;
        });
        const timeoutId = window.setTimeout(() => {
          if (!settled) {
            setStatus('error');
            setStatusMessage('Timed out connecting Spotify Web Player.');
            finishReady(null);
          }
        }, 15000);

        player.addListener('ready', (payload) => {
          const id = String(payload.device_id ?? '');
          deviceIdRef.current = id || null;
          setDeviceId(id || null);
          setStatus('ready');
          setStatusMessage('Spotify Web Player ready.');
          finishReady(id || null);
        });

        player.addListener('not_ready', () => {
          deviceIdRef.current = null;
          setDeviceId(null);
          setStatus('error');
          setStatusMessage('Spotify device went offline.');
          finishReady(null);
        });

        player.addListener('account_error', () => {
          // 2026 rule: detect non-Premium via SDK account_error, not GET /me.product
          deviceIdRef.current = null;
          setDeviceId(null);
          setStatus('non_premium');
          setStatusMessage(
            'In-browser Spotify playback requires Spotify Premium. Use the Open in Spotify fallback.'
          );
          finishReady(null);
        });

        player.addListener('authentication_error', (payload) => {
          deviceIdRef.current = null;
          setDeviceId(null);
          setStatus('error');
          setStatusMessage(String(payload.message ?? 'Spotify authentication error.'));
          finishReady(null);
        });

        player.addListener('initialization_error', (payload) => {
          deviceIdRef.current = null;
          setDeviceId(null);
          setStatus('error');
          setStatusMessage(String(payload.message ?? 'Spotify player initialization error.'));
          finishReady(null);
        });

        player.addListener('playback_error', (payload) => {
          setStatusMessage(String(payload.message ?? 'Playback error.'));
        });

        player.addListener('player_state_changed', (state) => {
          if (state && typeof state.paused === 'boolean') {
            setIsPaused(state.paused);
          }
        });

        playerRef.current = player;
        const ok = await player.connect();
        if (!ok) {
          setStatus('error');
          setStatusMessage('Could not connect to Spotify Web Player.');
          finishReady(null);
        }

        const resolvedId = await readyPromise;
        window.clearTimeout(timeoutId);
        return resolvedId;
      } catch (err) {
        setStatus('error');
        setStatusMessage(err instanceof Error ? err.message : 'Spotify player error.');
        return null;
      } finally {
        readyPromiseRef.current = null;
      }
    })();

    readyPromiseRef.current = promise;
    return promise;
  }, [loadSdkScript, volume]);

  const playTrack = useCallback(
    async (uri: string, startMs = 0, overrideDeviceId?: string): Promise<boolean> => {
      const targetDeviceId = overrideDeviceId ?? deviceIdRef.current ?? deviceId;
      if (!targetDeviceId) return false;
      try {
        const { access_token } = await api.getSpotifyToken();
        const res = await fetch(
          `https://api.spotify.com/v1/me/player/play?device_id=${encodeURIComponent(targetDeviceId)}`,
          {
            method: 'PUT',
            headers: {
              Authorization: `Bearer ${access_token}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({ uris: [uri], position_ms: Math.max(0, startMs) }),
          }
        );
        if (!res.ok) {
          setStatusMessage('Could not start track — try Open in Spotify fallback.');
          return false;
        }
        setIsPaused(false);
        return true;
      } catch {
        setStatusMessage('Could not start track — try Open in Spotify fallback.');
        return false;
      }
    },
    [deviceId]
  );

  const togglePlay = useCallback(async () => {
    await playerRef.current?.togglePlay();
  }, []);

  const pause = useCallback(async () => {
    await playerRef.current?.pause();
    setIsPaused(true);
  }, []);

  const skipBy = useCallback(async (deltaMs: number): Promise<boolean> => {
    const player = playerRef.current;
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
  }, []);

  const setVolume = useCallback(async (val: number) => {
    setVolumeState(val);
    await playerRef.current?.setVolume(val);
  }, []);

  useEffect(() => {
    return () => {
      deviceIdRef.current = null;
      playerRef.current?.disconnect();
    };
  }, []);

  return {
    status,
    statusMessage,
    deviceId,
    isPaused,
    volume,
    activate,
    playTrack,
    togglePlay,
    pause,
    skipBy,
    setVolume,
  };
}
