import { FormEvent, useState } from 'react';
import { Music, Search, X } from 'lucide-react';
import { api } from '../api/client';
import type { TrackRef } from '../types/models';
import { clampCueSeconds, CUE_OFFSET_PRESETS_SEC, safeSpotifyImageUrl } from '../utils/spotifyPlayback';

interface SpotifyTrackPickerProps {
  spotifyConnected: boolean;
  spotifyCatalogAvailable?: boolean;
  initialTrack?: TrackRef | null;
  initialQuery?: string;
  onSelect: (track: TrackRef) => void;
  onClose: () => void;
}

export function SpotifyTrackPicker({
  spotifyConnected,
  spotifyCatalogAvailable,
  initialTrack,
  initialQuery = '',
  onSelect,
  onClose,
}: SpotifyTrackPickerProps) {
  const canSearchCatalog = spotifyCatalogAvailable ?? spotifyConnected;
  const [tab, setTab] = useState<'search' | 'manual'>(
    canSearchCatalog ? 'search' : 'manual'
  );
  const [query, setQuery] = useState(initialQuery);
  const [results, setResults] = useState<TrackRef[]>([]);
  const [startSec, setStartSec] = useState(
    initialTrack ? Math.floor(initialTrack.start_ms / 1000) : 0
  );
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  // Manual fallback entry when Spotify isn't connected
  const [manualUri, setManualUri] = useState(initialTrack?.uri ?? '');
  const [manualName, setManualName] = useState(initialTrack?.name ?? '');
  const [manualArtist, setManualArtist] = useState(initialTrack?.artist ?? '');
  const [manualUrl, setManualUrl] = useState(initialTrack?.external_url ?? '');

  async function handleSearch(e: FormEvent) {
    e.preventDefault();
    if (!query.trim()) return;
    setError('');
    setBusy(true);
    try {
      const tracks = await api.searchTracks(query.trim());
      setResults(tracks);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Search failed.');
    } finally {
      setBusy(false);
    }
  }

  function pickTrack(t: TrackRef) {
    onSelect({ ...t, start_ms: Math.max(0, startSec) * 1000 });
  }

  function handleManualSubmit(e: FormEvent) {
    e.preventDefault();
    if (!manualName.trim() || !manualUri.trim()) return;
    onSelect({
      uri: manualUri.trim(),
      name: manualName.trim(),
      artist: manualArtist.trim() || 'Unknown Artist',
      start_ms: Math.max(0, startSec) * 1000,
      external_url: manualUrl.trim() || null,
    });
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B0D0E]/80 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Attach Spotify Track"
    >
      <div className="flex max-h-[85vh] w-full max-w-2xl flex-col rounded-2xl border border-[#3D474F] bg-[#14171A] p-6 space-y-5">
        <div className="flex items-center justify-between border-b border-[#2A3137] pb-4">
          <div className="flex items-center gap-2">
            <Music className="h-5 w-5 text-[#1ED760]" aria-hidden="true" />
            <h2 className="text-xl font-bold">Attach Spotify Track</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close track picker"
            className="rounded-lg p-2 text-[#B3BDB8] hover:bg-[#1D2226] hover:text-[#F5F7F5]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex gap-2">
            {canSearchCatalog && (
              <button
                type="button"
                onClick={() => setTab('search')}
                className={`rounded-lg px-4 py-2 text-sm font-semibold ${
                  tab === 'search'
                    ? 'bg-[#1ED760] text-[#071A0D]'
                    : 'bg-[#1D2226] text-[#B3BDB8] hover:text-[#F5F7F5]'
                }`}
              >
                Search Spotify
              </button>
            )}
            <button
              type="button"
              onClick={() => setTab('manual')}
              className={`rounded-lg px-4 py-2 text-sm font-semibold ${
                tab === 'manual'
                  ? 'bg-[#1ED760] text-[#071A0D]'
                  : 'bg-[#1D2226] text-[#B3BDB8] hover:text-[#F5F7F5]'
              }`}
            >
              Manual URI / Link
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-sm">
            <label htmlFor="start-sec" className="text-[#B3BDB8]">
              Start (sec):
            </label>
            <input
              id="start-sec"
              type="number"
              min={0}
              max={600}
              value={startSec}
              onChange={(e) => setStartSec(clampCueSeconds(Number(e.target.value)))}
              className="tabular-nums-mono w-20 rounded-lg border border-[#3D474F] bg-[#0B0D0E] px-3 py-1.5 text-sm text-[#F5F7F5]"
            />
            <div className="flex items-center gap-1">
              {CUE_OFFSET_PRESETS_SEC.map((sec) => (
                <button
                  key={sec}
                  type="button"
                  onClick={() => setStartSec(sec)}
                  className={`tabular-nums-mono rounded-md border px-2 py-1 text-xs font-semibold ${
                    startSec === sec
                      ? 'border-[#1ED760] bg-[#1ED760]/15 text-[#1ED760]'
                      : 'border-[#3D474F] bg-[#0B0D0E] text-[#B3BDB8] hover:border-[#1ED760] hover:text-[#F5F7F5]'
                  }`}
                >
                  {sec}s
                </button>
              ))}
            </div>
          </div>
        </div>

        {error && (
          <div className="rounded-lg border border-[#E84545] p-3 text-sm text-[#E84545]">{error}</div>
        )}

        <div className="min-h-0 flex-1 overflow-y-auto space-y-3">
          {tab === 'search' && (
            <>
              <form onSubmit={handleSearch} className="flex gap-2">
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search song or artist (max 10 results)..."
                  className="flex-1 rounded-lg border border-[#3D474F] bg-[#0B0D0E] px-4 py-2.5 text-sm text-[#F5F7F5] focus:border-[#1ED760] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#1ED760] px-4 py-2.5 text-sm font-bold text-[#071A0D] hover:bg-[#19C255]"
                >
                  <Search className="h-4 w-4" aria-hidden="true" />
                  Search
                </button>
              </form>
              <div className="divide-y divide-[#2A3137]">
                {results.map((t) => {
                  const thumbUrl = safeSpotifyImageUrl(t.album_image_url);
                  return (
                  <button
                    key={t.uri}
                    type="button"
                    onClick={() => pickTrack(t)}
                    className="flex w-full items-center gap-3 py-3 text-left hover:bg-[#1D2226] px-2 rounded-lg"
                  >
                    {thumbUrl ? (
                      <img src={thumbUrl} alt="" className="h-10 w-10 rounded object-cover" />
                    ) : (
                      <div className="flex h-10 w-10 items-center justify-center rounded bg-[#1D2226]">
                        <Music className="h-4 w-4 text-[#8B9690]" />
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-semibold text-[#F5F7F5]">{t.name}</div>
                      <div className="truncate text-sm text-[#B3BDB8]">{t.artist}</div>
                    </div>
                    <span className="text-sm font-semibold text-[#1ED760]">Attach</span>
                  </button>
                  );
                })}
              </div>
            </>
          )}

          {tab === 'manual' && (
            <form onSubmit={handleManualSubmit} className="space-y-4">
              <p className="text-sm text-[#B3BDB8]">
                Paste a Spotify track URI (e.g. <code>spotify:track:6rqhFgbbKwnb9MLmUQDhG6</code>)
                or open link for manual playback fallback.
              </p>
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="m-uri" className="block text-sm text-[#B3BDB8] mb-1">
                    Spotify URI
                  </label>
                  <input
                    id="m-uri"
                    required
                    value={manualUri}
                    onChange={(e) => setManualUri(e.target.value)}
                    placeholder="spotify:track:..."
                    className="w-full rounded-lg border border-[#3D474F] bg-[#0B0D0E] px-3 py-2 text-sm text-[#F5F7F5]"
                  />
                </div>
                <div>
                  <label htmlFor="m-url" className="block text-sm text-[#B3BDB8] mb-1">
                    Open in Spotify URL (optional)
                  </label>
                  <input
                    id="m-url"
                    value={manualUrl}
                    onChange={(e) => setManualUrl(e.target.value)}
                    placeholder="https://open.spotify.com/track/..."
                    className="w-full rounded-lg border border-[#3D474F] bg-[#0B0D0E] px-3 py-2 text-sm text-[#F5F7F5]"
                  />
                </div>
                <div>
                  <label htmlFor="m-name" className="block text-sm text-[#B3BDB8] mb-1">
                    Song Title
                  </label>
                  <input
                    id="m-name"
                    required
                    value={manualName}
                    onChange={(e) => setManualName(e.target.value)}
                    placeholder="Midnight City"
                    className="w-full rounded-lg border border-[#3D474F] bg-[#0B0D0E] px-3 py-2 text-sm text-[#F5F7F5]"
                  />
                </div>
                <div>
                  <label htmlFor="m-artist" className="block text-sm text-[#B3BDB8] mb-1">
                    Artist
                  </label>
                  <input
                    id="m-artist"
                    value={manualArtist}
                    onChange={(e) => setManualArtist(e.target.value)}
                    placeholder="M83"
                    className="w-full rounded-lg border border-[#3D474F] bg-[#0B0D0E] px-3 py-2 text-sm text-[#F5F7F5]"
                  />
                </div>
              </div>
              <button
                type="submit"
                className="rounded-lg bg-[#1ED760] px-5 py-2.5 text-sm font-bold text-[#071A0D] hover:bg-[#19C255]"
              >
                Save Track
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
