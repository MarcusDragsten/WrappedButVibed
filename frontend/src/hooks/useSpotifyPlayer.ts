import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api/client';

interface SpotifyWebPlayerInstance {
  connect: () => Promise<boolean>;
  disconnect: () => void;
  activateElement?: () => Promise<void>;
  togglePlay: () => Promise<void>;
  pause: () => Promise<void>;
  setVolume: (v: number) => Promise<void>;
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

  const activate = useCallback(async () => {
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

      player.addListener('ready', (payload) => {
        setDeviceId(String(payload.device_id ?? ''));
        setStatus('ready');
        setStatusMessage('Spotify Web Player ready.');
      });

      player.addListener('not_ready', () => {
        setStatus('error');
        setStatusMessage('Spotify device went offline.');
      });

      player.addListener('account_error', () => {
        // 2026 rule: detect non-Premium via SDK account_error, not GET /me.product
        setStatus('non_premium');
        setStatusMessage(
          'In-browser Spotify playback requires Spotify Premium. Use the Open in Spotify fallback.'
        );
      });

      player.addListener('authentication_error', (payload) => {
        setStatus('error');
        setStatusMessage(String(payload.message ?? 'Spotify authentication error.'));
      });

      player.addListener('playback_error', (payload) => {
        setStatusMessage(String(payload.message ?? 'Playback error.'));
      });

      player.addListener('player_state_changed', (state) => {
        if (state && typeof state.paused === 'boolean') {
          setIsPaused(state.paused);
        }
      });

      const ok = await player.connect();
      if (!ok) {
        setStatus('error');
        setStatusMessage('Could not connect to Spotify Web Player.');
      }
      playerRef.current = player;
    } catch (err) {
      setStatus('error');
      setStatusMessage(err instanceof Error ? err.message : 'Spotify player error.');
    }
  }, [loadSdkScript, volume]);

  const playTrack = useCallback(
    async (uri: string, startMs = 0) => {
      if (!deviceId || status !== 'ready') return;
      try {
        const { access_token } = await api.getSpotifyToken();
        await fetch(
          `https://api.spotify.com/v1/me/player/play?device_id=${encodeURIComponent(deviceId)}`,
          {
            method: 'PUT',
            headers: {
              Authorization: `Bearer ${access_token}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({ uris: [uri], position_ms: startMs }),
          }
        );
        setIsPaused(false);
      } catch {
        setStatusMessage('Could not start track — try Open in Spotify fallback.');
      }
    },
    [deviceId, status]
  );

  const togglePlay = useCallback(async () => {
    await playerRef.current?.togglePlay();
  }, []);

  const pause = useCallback(async () => {
    await playerRef.current?.pause();
    setIsPaused(true);
  }, []);

  const setVolume = useCallback(async (val: number) => {
    setVolumeState(val);
    await playerRef.current?.setVolume(val);
  }, []);

  useEffect(() => {
    return () => {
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
    setVolume,
  };
}
