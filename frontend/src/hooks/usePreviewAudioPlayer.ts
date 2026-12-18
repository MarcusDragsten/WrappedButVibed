import { useCallback, useEffect, useRef, useState } from 'react';
import { safePreviewAudioUrl } from '../utils/spotifyPlayback';

export function usePreviewAudioPlayer() {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const volumeRef = useRef<number>(0.8);
  const playSeqRef = useRef<number>(0);

  const [isPaused, setIsPaused] = useState(true);
  const [volume, setVolumeState] = useState(0.8);
  const [currentUrl, setCurrentUrl] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const ensureAudio = useCallback((): HTMLAudioElement | null => {
    if (typeof window === 'undefined' || typeof Audio === 'undefined') {
      return null;
    }
    if (audioRef.current) {
      return audioRef.current;
    }
    const audio = new Audio();
    audio.preload = 'auto';
    audio.volume = volumeRef.current;
    audio.addEventListener('play', () => {
      setIsPaused(false);
      setLoading(false);
      setError('');
    });
    audio.addEventListener('pause', () => {
      setIsPaused(true);
    });
    audio.addEventListener('ended', () => {
      setIsPaused(true);
    });
    audio.addEventListener('error', () => {
      if (!audio.getAttribute('src')) return;
      setIsPaused(true);
      setLoading(false);
      setError('Could not play 30s audio preview — use Open in Spotify.');
    });
    audioRef.current = audio;
    return audio;
  }, []);

  const unlockAudio = useCallback(() => {
    ensureAudio();
  }, [ensureAudio]);

  const playUrl = useCallback(
    async (rawUrl: string): Promise<boolean> => {
      const safeUrl = safePreviewAudioUrl(rawUrl);
      if (!safeUrl) {
        setError('Preview audio unavailable for this track — use Open in Spotify.');
        setIsPaused(true);
        setLoading(false);
        return false;
      }
      const audio = ensureAudio();
      if (!audio) {
        setError('Audio playback is unavailable in this browser.');
        return false;
      }

      const seq = ++playSeqRef.current;
      setError('');
      setLoading(true);
      audio.volume = volumeRef.current;
      if (audio.getAttribute('src') !== safeUrl) {
        audio.setAttribute('src', safeUrl);
      }
      try {
        audio.currentTime = 0;
      } catch {
        // Ignore currentTime errors before metadata is loaded
      }

      try {
        await audio.play();
        if (playSeqRef.current !== seq) {
          audio.pause();
          return false;
        }
        setCurrentUrl(safeUrl);
        setIsPaused(false);
        setLoading(false);
        return true;
      } catch {
        if (playSeqRef.current !== seq) return false;
        setCurrentUrl(safeUrl);
        setIsPaused(true);
        setLoading(false);
        setError('Click Play to start the 30s preview clip, or use Open in Spotify.');
        return false;
      }
    },
    [ensureAudio]
  );

  const togglePlay = useCallback(
    async (fallbackUrl?: string | null): Promise<boolean> => {
      const audio = ensureAudio();
      if (!audio) return false;

      const safeFallback = fallbackUrl ? safePreviewAudioUrl(fallbackUrl) : null;
      const loadedSrc = audio.getAttribute('src');

      if (loadedSrc && (!safeFallback || loadedSrc === safeFallback)) {
        if (!audio.paused) {
          audio.pause();
          setIsPaused(true);
          return true;
        }
        if (audio.ended) {
          try {
            audio.currentTime = 0;
          } catch {
            // Ignore seek failure
          }
        }
        try {
          setError('');
          await audio.play();
          setIsPaused(false);
          return true;
        } catch {
          setIsPaused(true);
          setError('Could not play 30s preview clip — use Open in Spotify.');
          return false;
        }
      }

      if (safeFallback) {
        return playUrl(safeFallback);
      }
      return false;
    },
    [ensureAudio, playUrl]
  );

  const replay = useCallback(
    async (rawUrl?: string | null): Promise<boolean> => {
      if (rawUrl) {
        return playUrl(rawUrl);
      }
      const loaded = audioRef.current?.getAttribute('src');
      if (loaded) {
        return playUrl(loaded);
      }
      return false;
    },
    [playUrl]
  );

  const pause = useCallback(() => {
    playSeqRef.current += 1;
    const audio = audioRef.current;
    if (audio) {
      audio.pause();
    }
    setIsPaused(true);
    setLoading(false);
  }, []);

  const stop = useCallback(() => {
    playSeqRef.current += 1;
    const audio = audioRef.current;
    if (audio) {
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
    }
    setCurrentUrl(null);
    setIsPaused(true);
    setLoading(false);
    setError('');
  }, []);

  const setVolume = useCallback((val: number) => {
    const clamped = Number.isFinite(val) ? Math.min(1, Math.max(0, val)) : 0.8;
    volumeRef.current = clamped;
    setVolumeState(clamped);
    if (audioRef.current) {
      audioRef.current.volume = clamped;
    }
  }, []);

  useEffect(() => {
    return () => {
      playSeqRef.current += 1;
      const audio = audioRef.current;
      if (audio) {
        audio.pause();
        audio.removeAttribute('src');
        audio.load();
        audioRef.current = null;
      }
    };
  }, []);

  return {
    isPaused,
    volume,
    currentUrl,
    error,
    loading,
    unlockAudio,
    playUrl,
    togglePlay,
    replay,
    pause,
    stop,
    setVolume,
    setError,
  };
}
