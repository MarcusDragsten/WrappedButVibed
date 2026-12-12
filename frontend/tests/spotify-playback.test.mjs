import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  clampCueSeconds,
  clampSeekPosition,
  CUE_OFFSET_PRESETS_SEC,
  spotifyOpenLink,
} from '../src/utils/spotifyPlayback.ts';

test('clampSeekPosition clamps +15s and negative deltas safely within track duration', () => {
  assert.equal(clampSeekPosition(0, 15000, 180000), 15000);
  assert.equal(clampSeekPosition(170000, 15000, 180000), 180000);
  assert.equal(clampSeekPosition(5000, -15000, 180000), 0);
  assert.equal(clampSeekPosition(10000, 15000), 25000);
  assert.equal(clampSeekPosition(Number.NaN, 15000, 60000), 15000);
});

test('clampCueSeconds keeps cue offsets in 0..600s and presets match 0/15/30/45s', () => {
  assert.deepEqual([...CUE_OFFSET_PRESETS_SEC], [0, 15, 30, 45]);
  assert.equal(clampCueSeconds(-10), 0);
  assert.equal(clampCueSeconds(29.9), 29);
  assert.equal(clampCueSeconds(999), 600);
  assert.equal(clampCueSeconds(Number.NaN), 0);
});

test('spotifyOpenLink prefers external_url and falls back to spotify:track URI', () => {
  assert.equal(
    spotifyOpenLink({
      uri: 'spotify:track:abc',
      external_url: 'https://open.spotify.com/track/custom',
    }),
    'https://open.spotify.com/track/custom'
  );
  assert.equal(
    spotifyOpenLink({ uri: 'spotify:track:abc', external_url: null }),
    'https://open.spotify.com/track/abc'
  );
  assert.equal(spotifyOpenLink({ uri: 'invalid' }), 'https://open.spotify.com');
});

test('useSpotifyPlayer exposes skipBy with getCurrentState/seek and HostGamePage wires +15s on SpotifyPlayerDeck', () => {
  const hookSrc = readFileSync(new URL('../src/hooks/useSpotifyPlayer.ts', import.meta.url), 'utf8');
  assert.match(hookSrc, /getCurrentState\(\)/);
  assert.match(hookSrc, /clampSeekPosition\(state\.position, deltaMs, state\.duration\)/);
  assert.match(hookSrc, /player\.seek\(nextPos\)/);
  assert.match(hookSrc, /\bskipBy,/);

  const deckSrc = readFileSync(
    new URL('../src/components/SpotifyPlayerDeck.tsx', import.meta.url),
    'utf8'
  );
  assert.match(deckSrc, /onSkipBy\?\:\s*\(deltaMs:\s*number\)\s*=>\s*void/);
  assert.match(deckSrc, /onClick=\{\(\) => onSkipBy\(15000\)\}/);
  assert.match(deckSrc, /\+15s/);

  const hostSrc = readFileSync(new URL('../src/pages/HostGamePage.tsx', import.meta.url), 'utf8');
  assert.match(hostSrc, /onSkipBy=\{spotify\.skipBy\}/);
});

test('QuizStudioPage wires inline cue presets, Play/Stop Preview, fallback, and auto-pause; SpotifyTrackPicker exposes preset chips', () => {
  const studioSrc = readFileSync(
    new URL('../src/pages/QuizStudioPage.tsx', import.meta.url),
    'utf8'
  );
  assert.match(studioSrc, /useSpotifyPlayer\(\)/);
  assert.match(studioSrc, /id="q-track-start"/);
  assert.match(studioSrc, /CUE_OFFSET_PRESETS_SEC\.map/);
  assert.match(studioSrc, /Play Preview/);
  assert.match(studioSrc, /Stop Preview/);
  assert.match(studioSrc, /Open in Spotify/);
  assert.match(studioSrc, /closeQuestionEditor = useCallback\(\(\) => \{\s*stopTrackPreview\(\)/);
  assert.match(studioSrc, /stopTrackPreview\(\);\s*setDraft\(\{ \.\.\.draft, track: null \}\)/);

  const pickerSrc = readFileSync(
    new URL('../src/components/SpotifyTrackPicker.tsx', import.meta.url),
    'utf8'
  );
  assert.match(pickerSrc, /CUE_OFFSET_PRESETS_SEC\.map/);
});
