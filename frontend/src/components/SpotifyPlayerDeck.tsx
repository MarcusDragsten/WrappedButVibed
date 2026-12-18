import {
  AlertCircle,
  Disc3,
  ExternalLink,
  FastForward,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Shield,
  Volume2,
} from 'lucide-react';
import type { SdkStatus } from '../hooks/useSpotifyPlayer';
import type { LiveTrackPayload } from '../types/models';
import {
  getDeckAlertMessage,
  safeSpotifyImageUrl,
  spotifyOpenLink,
} from '../utils/spotifyPlayback';

interface SpotifyPlayerDeckProps {
  track: LiveTrackPayload | null;
  playbackMode?: 'spotify' | 'preview';
  sdkStatus: SdkStatus;
  sdkMessage: string;
  playbackError?: string;
  isPaused: boolean;
  volume: number;
  previewLoading?: boolean;
  onActivate: () => void;
  onReconnect?: () => void;
  onPlayTrack: (uri: string, startMs: number) => void;
  onTogglePlay: () => void;
  onSkipBy?: (deltaMs: number) => void;
  onVolumeChange: (v: number) => void;
}

export function SpotifyPlayerDeck({
  track,
  playbackMode = 'spotify',
  sdkStatus,
  sdkMessage,
  playbackError = '',
  isPaused,
  volume,
  previewLoading = false,
  onActivate,
  onReconnect,
  onPlayTrack,
  onTogglePlay,
  onSkipBy,
  onVolumeChange,
}: SpotifyPlayerDeckProps) {
  const isPreviewMode = playbackMode === 'preview';
  const masked = Boolean(track?.masked);
  const coverUrl = safeSpotifyImageUrl(track?.album_image_url);
  const alert = getDeckAlertMessage({ sdkStatus, sdkMessage, playbackError, playbackMode });
  const showAlertBanner = Boolean(alert && (track || alert.tone !== 'info'));

  return (
    <footer className="border-t border-[#2A3137] bg-[#14171A] px-6 py-4">
      <div className="mx-auto max-w-7xl space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex min-w-0 items-center gap-4">
            {track && !masked && coverUrl ? (
              <img
                src={coverUrl}
                alt={`${track.name ?? 'Track'} cover`}
                className="h-14 w-14 rounded-lg object-cover"
              />
            ) : (
              <div className="flex h-14 w-14 items-center justify-center rounded-lg bg-[#1D2226] border border-[#3D474F]">
                {masked ? (
                  <Shield className="h-6 w-6 text-[#F5B82E]" aria-hidden="true" />
                ) : (
                  <Disc3 className="h-6 w-6 text-[#1ED760]" aria-hidden="true" />
                )}
              </div>
            )}

            <div className="min-w-0">
              {!track ? (
                <>
                  <p className="font-semibold text-[#F5F7F5]">No track linked to this round</p>
                  <p className="text-sm text-[#8B9690]">
                    {isPreviewMode
                      ? '30s Preview player standing by — attach tracks in Quiz Studio to spin audio live'
                      : sdkStatus === 'ready'
                        ? 'Spotify Web Player standing by'
                        : sdkMessage || 'Attach tracks in Quiz Studio to spin audio live'}
                  </p>
                </>
              ) : masked ? (
                <>
                  <p className="flex items-center gap-2 font-bold text-[#F5B82E]">
                    <Shield className="h-4 w-4" aria-hidden="true" />
                    Spoiler Shield Active — Mystery Track Playing
                  </p>
                  <p className="text-sm text-[#B3BDB8]">
                    Song title, artist, and album cover reveal once answers lock.
                  </p>
                </>
              ) : (
                <>
                  <p className="truncate text-base font-bold text-[#F5F7F5]">
                    {track.name ?? 'Linked Track'}
                  </p>
                  <p className="truncate text-sm text-[#B3BDB8]">{track.artist ?? ''}</p>
                </>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {isPreviewMode && (
              <span className="rounded-full border border-[#1ED760]/35 bg-[#1ED760]/10 px-2.5 py-1 text-xs font-semibold text-[#1ED760]">
                {previewLoading ? 'Loading 30s Preview...' : '30s Preview'}
              </span>
            )}

            {isPreviewMode && track && (
              <>
                <button
                  type="button"
                  onClick={onTogglePlay}
                  disabled={previewLoading}
                  aria-label={isPaused ? 'Play 30s preview' : 'Pause 30s preview'}
                  className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-[#1ED760] text-[#071A0D] hover:bg-[#19C255] disabled:opacity-50"
                >
                  {isPaused ? <Play className="h-5 w-5" /> : <Pause className="h-5 w-5" />}
                </button>
                <button
                  type="button"
                  onClick={() => onPlayTrack(track.uri, 0)}
                  disabled={previewLoading}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#3D474F] bg-[#1D2226] px-3 py-2 text-sm font-semibold text-[#F5F7F5] hover:border-[#1ED760] disabled:opacity-50"
                >
                  <RotateCcw className="h-4 w-4" aria-hidden="true" />
                  Replay
                </button>
                <div className="hidden items-center gap-2 sm:flex">
                  <Volume2 className="h-4 w-4 text-[#B3BDB8]" aria-hidden="true" />
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={volume}
                    onChange={(e) => onVolumeChange(Number(e.target.value))}
                    aria-label="Preview audio volume"
                    className="w-24 accent-[#1ED760]"
                  />
                </div>
              </>
            )}

            {!isPreviewMode && sdkStatus === 'ready' && track && (
              <>
                <button
                  type="button"
                  onClick={onTogglePlay}
                  aria-label={isPaused ? 'Play track' : 'Pause track'}
                  className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-[#1ED760] text-[#071A0D] hover:bg-[#19C255]"
                >
                  {isPaused ? <Play className="h-5 w-5" /> : <Pause className="h-5 w-5" />}
                </button>
                <button
                  type="button"
                  onClick={() => onPlayTrack(track.uri, track.start_ms)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#3D474F] bg-[#1D2226] px-3 py-2 text-sm font-semibold text-[#F5F7F5] hover:border-[#1ED760]"
                >
                  <RotateCcw className="h-4 w-4" aria-hidden="true" />
                  Cue {Math.floor(track.start_ms / 1000)}s
                </button>
                {onSkipBy && (
                  <button
                    type="button"
                    onClick={() => onSkipBy(15000)}
                    aria-label="Skip forward 15 seconds"
                    title="Skip forward 15 seconds"
                    className="inline-flex items-center gap-1 rounded-lg border border-[#3D474F] bg-[#1D2226] px-3 py-2 text-sm font-semibold text-[#F5F7F5] hover:border-[#1ED760]"
                  >
                    <FastForward className="h-4 w-4" aria-hidden="true" />
                    +15s
                  </button>
                )}
                <div className="hidden items-center gap-2 sm:flex">
                  <Volume2 className="h-4 w-4 text-[#B3BDB8]" aria-hidden="true" />
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={volume}
                    onChange={(e) => onVolumeChange(Number(e.target.value))}
                    aria-label="Spotify playback volume"
                    className="w-24 accent-[#1ED760]"
                  />
                </div>
              </>
            )}

            {!isPreviewMode && sdkStatus !== 'ready' && (
              <button
                type="button"
                onClick={onActivate}
                disabled={sdkStatus === 'connecting'}
                className="rounded-lg border border-[#1ED760] bg-[#1D2226] px-4 py-2 text-sm font-semibold text-[#1ED760] hover:bg-[#1ED760] hover:text-[#071A0D] disabled:opacity-50"
              >
                {sdkStatus === 'connecting' ? 'Connecting Spotify...' : 'Activate Spotify Web Player'}
              </button>
            )}

            {track && (
              <a
                href={spotifyOpenLink(track)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#3D474F] px-3 py-2 text-sm font-medium text-[#B3BDB8] hover:border-[#F5F7F5] hover:text-[#F5F7F5]"
              >
                Open in Spotify
                <ExternalLink className="h-4 w-4" aria-hidden="true" />
              </a>
            )}
          </div>
        </div>

        {showAlertBanner && alert && (
          <div
            role={alert.tone === 'error' ? 'alert' : 'status'}
            className={`flex flex-wrap items-center justify-between gap-3 rounded-lg border px-3.5 py-2 text-xs font-medium ${
              alert.tone === 'error'
                ? 'border-[#E84545]/45 bg-[#E84545]/10 text-[#FFB4B4]'
                : alert.tone === 'warning'
                  ? 'border-[#F5B82E]/45 bg-[#F5B82E]/10 text-[#F5B82E]'
                  : 'border-[#2A3137] bg-[#1D2226] text-[#B3BDB8]'
            }`}
          >
            <div className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{alert.text}</span>
            </div>
            {alert.showReconnect && onReconnect && (
              <button
                type="button"
                onClick={onReconnect}
                className="inline-flex items-center gap-1.5 rounded-md border border-[#F5F7F5]/30 bg-[#14171A] px-2.5 py-1 text-xs font-semibold text-[#F5F7F5] hover:border-[#1ED760] hover:text-[#1ED760]"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                Reconnect
              </button>
            )}
          </div>
        )}
      </div>
    </footer>
  );
}
