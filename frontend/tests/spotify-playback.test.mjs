import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  clampCueSeconds,
  clampSeekPosition,
  CUE_OFFSET_PRESETS_SEC,
  formatSpotifyPlaybackError,
  getDeckAlertMessage,
  playTrackWithAutoReconnect,
  playTrackWithTransferRetry,
  safePreviewAudioUrl,
  safeSpotifyImageUrl,
  spotifyOpenLink,
  toggleOrPlayTrackAction,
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

test('spotifyOpenLink prefers validated open.spotify.com URLs, falls back to URI, and rejects unsafe schemes/hosts', () => {
  assert.equal(
    spotifyOpenLink({
      uri: 'spotify:track:abc',
      external_url: 'https://open.spotify.com/track/custom',
    }),
    'https://open.spotify.com/track/custom'
  );
  assert.equal(
    spotifyOpenLink({
      uri: 'spotify:track:abc',
      external_url: 'https://open.spotify.com/album/4aawyAB9vmqN3uQ7FjRGTy',
    }),
    'https://open.spotify.com/album/4aawyAB9vmqN3uQ7FjRGTy'
  );
  assert.equal(
    spotifyOpenLink({ uri: 'spotify:track:abc', external_url: null }),
    'https://open.spotify.com/track/abc'
  );
  // Reject javascript:, data:, http:, and non-Spotify hosts, falling back to safe URI or root
  assert.equal(
    spotifyOpenLink({ uri: 'spotify:track:abc123', external_url: 'javascript:alert(1)' }),
    'https://open.spotify.com/track/abc123'
  );
  assert.equal(
    spotifyOpenLink({ uri: 'invalid', external_url: 'javascript:alert(1)' }),
    'https://open.spotify.com'
  );
  assert.equal(
    spotifyOpenLink({ uri: 'invalid', external_url: 'data:text/html,<script>alert(1)</script>' }),
    'https://open.spotify.com'
  );
  assert.equal(
    spotifyOpenLink({ uri: 'invalid', external_url: 'http://open.spotify.com/track/abc' }),
    'https://open.spotify.com'
  );
  assert.equal(
    spotifyOpenLink({ uri: 'invalid', external_url: 'https://evil.example/track/abc' }),
    'https://open.spotify.com'
  );
  assert.equal(
    spotifyOpenLink({ uri: 'spotify:track:bad/../../evil' }),
    'https://open.spotify.com'
  );
  assert.equal(spotifyOpenLink({ uri: 'invalid' }), 'https://open.spotify.com');
});

test('safeSpotifyImageUrl allows Spotify CDN HTTPS image URLs and rejects unsafe schemes, hosts, and traversal', () => {
  assert.equal(
    safeSpotifyImageUrl('https://i.scdn.co/image/ab67616d0000b273a1b2c3d4e5f6'),
    'https://i.scdn.co/image/ab67616d0000b273a1b2c3d4e5f6'
  );
  assert.equal(
    safeSpotifyImageUrl('https://mosaic.scdn.co/640/ab67616d00001e02abc'),
    'https://mosaic.scdn.co/640/ab67616d00001e02abc'
  );
  assert.equal(
    safeSpotifyImageUrl('https://image-cdn-ak.spotifycdn.com/image/ab67706c0000da84xyz'),
    'https://image-cdn-ak.spotifycdn.com/image/ab67706c0000da84xyz'
  );
  assert.equal(safeSpotifyImageUrl(null), null);
  assert.equal(safeSpotifyImageUrl(''), null);
  assert.equal(safeSpotifyImageUrl('javascript:alert(1)'), null);
  assert.equal(safeSpotifyImageUrl('data:image/svg+xml,<svg onload=alert(1)>'), null);
  assert.equal(safeSpotifyImageUrl('http://i.scdn.co/image/abc'), null);
  assert.equal(safeSpotifyImageUrl('https://evil.example.com/image/abc'), null);
  assert.equal(safeSpotifyImageUrl('https://i.scdn.co.evil.com/image/abc'), null);
  assert.equal(safeSpotifyImageUrl('https://i.scdn.co/image/../secret'), null);
  assert.equal(safeSpotifyImageUrl('https://i.scdn.co//evil.com/x'), null);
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

test('playTrackWithTransferRetry succeeds directly without transfer when first PUT returns 204', async () => {
  const calls = [];
  const res = await playTrackWithTransferRetry({
    accessToken: 'tok-1',
    deviceId: 'dev-1',
    uri: 'spotify:track:abc',
    startMs: 15000,
    fetchImpl: async (url, init) => {
      calls.push({ url, method: init?.method, body: init?.body });
      return new Response(null, { status: 204 });
    },
    waitMs: async () => {
      throw new Error('should not wait on success');
    },
  });

  assert.equal(res.ok, true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://api.spotify.com/v1/me/player/play?device_id=dev-1');
  assert.deepEqual(JSON.parse(calls[0].body), {
    uris: ['spotify:track:abc'],
    position_ms: 15000,
  });
});

test('playTrackWithTransferRetry transfers playback and retries once on 404 and 502', async () => {
  for (const initialStatus of [404, 502, 503]) {
    const calls = [];
    const waited = [];
    let attempt = 0;

    const res = await playTrackWithTransferRetry({
      accessToken: 'tok-2',
      deviceId: 'dev-xyz',
      uri: 'spotify:track:track1',
      startMs: 30000,
      retryDelayMs: 400,
      waitMs: async (ms) => {
        waited.push(ms);
      },
      fetchImpl: async (url, init) => {
        calls.push({ url, method: init?.method, body: init?.body });
        if (String(url).includes('/me/player/play')) {
          attempt += 1;
          if (attempt === 1) {
            return new Response(
              JSON.stringify({ error: { status: initialStatus, message: 'Device not found' } }),
              { status: initialStatus }
            );
          }
          return new Response(null, { status: 204 });
        }
        return new Response(null, { status: 204 });
      },
    });

    assert.equal(res.ok, true);
    assert.equal(res.transferred, true);
    assert.deepEqual(waited, [400]);
    assert.equal(calls.length, 3);
    assert.equal(calls[1].url, 'https://api.spotify.com/v1/me/player');
    assert.deepEqual(JSON.parse(calls[1].body), { device_ids: ['dev-xyz'], play: false });
    assert.equal(calls[2].url, 'https://api.spotify.com/v1/me/player/play?device_id=dev-xyz');
  }
});

test('playTrackWithTransferRetry surfaces Spotify JSON error when retry still fails and skips retry on 401/403', async () => {
  const retryFail = await playTrackWithTransferRetry({
    accessToken: 'tok-3',
    deviceId: 'dev-dead',
    uri: 'spotify:track:t2',
    startMs: 0,
    waitMs: async () => {},
    fetchImpl: async (url) => {
      if (String(url).includes('/me/player/play')) {
        return new Response(
          JSON.stringify({
            error: { status: 404, message: 'Player command failed: No active device found', reason: 'NO_ACTIVE_DEVICE' },
          }),
          { status: 404 }
        );
      }
      return new Response(null, { status: 404 });
    },
  });
  assert.equal(retryFail.ok, false);
  assert.equal(retryFail.status, 404);
  assert.match(retryFail.errorMessage ?? '', /404/);
  assert.match(retryFail.errorMessage ?? '', /No active device found/);
  assert.match(retryFail.errorMessage ?? '', /NO_ACTIVE_DEVICE/);

  let calls401 = 0;
  const authFail = await playTrackWithTransferRetry({
    accessToken: 'expired',
    deviceId: 'dev-1',
    uri: 'spotify:track:t3',
    startMs: 0,
    waitMs: async () => {
      throw new Error('should not retry 401');
    },
    fetchImpl: async () => {
      calls401 += 1;
      return new Response(
        JSON.stringify({ error: { status: 401, message: 'The access token expired' } }),
        { status: 401 }
      );
    },
  });
  assert.equal(calls401, 1);
  assert.equal(authFail.ok, false);
  assert.equal(authFail.status, 401);
  assert.match(authFail.errorMessage ?? '', /401/);
  assert.match(authFail.errorMessage ?? '', /expired/i);
});

test('playTrackWithAutoReconnect reconnects once and succeeds on stale-device 404', async () => {
  const playDevices = [];
  const waited = [];
  let tokenCount = 0;
  let reconnectCount = 0;

  const res = await playTrackWithAutoReconnect({
    deviceId: 'dev-stale',
    uri: 'spotify:track:round1',
    startMs: 15000,
    getAccessToken: async () => `tok-${++tokenCount}`,
    reconnectDevice: async () => {
      reconnectCount += 1;
      return 'dev-fresh';
    },
    waitMs: async (ms) => {
      waited.push(ms);
    },
    fetchImpl: async (url) => {
      const target = String(url);
      if (target.includes('/me/player/play')) {
        const device = new URL(target).searchParams.get('device_id');
        playDevices.push(device);
        if (device === 'dev-stale') {
          return new Response(
            JSON.stringify({ error: { status: 404, message: 'Device not found' } }),
            { status: 404 }
          );
        }
        return new Response(null, { status: 204 });
      }
      return new Response(null, { status: 404 });
    },
  });

  assert.equal(res.ok, true);
  assert.equal(res.reconnected, true);
  assert.equal(reconnectCount, 1);
  assert.equal(tokenCount, 2);
  assert.deepEqual(playDevices, ['dev-stale', 'dev-stale', 'dev-fresh']);
  assert.deepEqual(waited, [400, 300]);
});

test('playTrackWithAutoReconnect stops after one reconnect if 404 persists and never reconnects on 401/403', async () => {
  let reconnectCalls = 0;
  const persistent404 = await playTrackWithAutoReconnect({
    deviceId: 'dev-1',
    uri: 'spotify:track:t4',
    startMs: 0,
    getAccessToken: async () => 'tok',
    reconnectDevice: async () => {
      reconnectCalls += 1;
      return `dev-reconnected-${reconnectCalls}`;
    },
    waitMs: async () => {},
    fetchImpl: async () =>
      new Response(JSON.stringify({ error: { status: 404, message: 'Device not found' } }), {
        status: 404,
      }),
  });
  assert.equal(persistent404.ok, false);
  assert.equal(persistent404.status, 404);
  assert.equal(persistent404.reconnected, true);
  assert.equal(reconnectCalls, 1);

  for (const status of [401, 403]) {
    let authReconnects = 0;
    const res = await playTrackWithAutoReconnect({
      deviceId: 'dev-1',
      uri: 'spotify:track:t5',
      startMs: 0,
      getAccessToken: async () => 'tok',
      reconnectDevice: async () => {
        authReconnects += 1;
        return 'dev-new';
      },
      waitMs: async () => {},
      fetchImpl: async () =>
        new Response(JSON.stringify({ error: { status, message: 'Forbidden' } }), { status }),
    });
    assert.equal(res.ok, false);
    assert.equal(res.status, status);
    assert.equal(authReconnects, 0);
  }
});

test('toggleOrPlayTrackAction plays track when state is null, URI mismatches, or togglePlay rejects', async () => {
  const playCalls = [];
  const playTrack = async (uri, startMs) => {
    playCalls.push({ uri, startMs });
    return true;
  };

  // Null SDK state (e.g. auto-play after countdown failed) -> calls playTrack
  let toggled = 0;
  const okNull = await toggleOrPlayTrackAction(
    {
      getCurrentState: async () => null,
      togglePlay: async () => {
        toggled += 1;
      },
    },
    'spotify:track:round1',
    15000,
    playTrack
  );
  assert.equal(okNull, true);
  assert.equal(toggled, 0);
  assert.deepEqual(playCalls, [{ uri: 'spotify:track:round1', startMs: 15000 }]);

  // Different track loaded (e.g. Edit Question preview track) -> calls playTrack
  playCalls.length = 0;
  const okMismatch = await toggleOrPlayTrackAction(
    {
      getCurrentState: async () => ({
        paused: true,
        track_window: { current_track: { uri: 'spotify:track:previewTrack' } },
      }),
      togglePlay: async () => {
        toggled += 1;
      },
    },
    'spotify:track:round1',
    20000,
    playTrack
  );
  assert.equal(okMismatch, true);
  assert.equal(toggled, 0);
  assert.deepEqual(playCalls, [{ uri: 'spotify:track:round1', startMs: 20000 }]);

  // Exact same track already loaded -> calls togglePlay without re-cueing
  playCalls.length = 0;
  const okMatch = await toggleOrPlayTrackAction(
    {
      getCurrentState: async () => ({
        paused: false,
        track_window: { current_track: { uri: 'spotify:track:round1' } },
      }),
      togglePlay: async () => {
        toggled += 1;
      },
    },
    'spotify:track:round1',
    20000,
    playTrack
  );
  assert.equal(okMatch, true);
  assert.equal(toggled, 1);
  assert.equal(playCalls.length, 0);

  // togglePlay throws -> falls back to playTrack
  playCalls.length = 0;
  const okFallback = await toggleOrPlayTrackAction(
    {
      getCurrentState: async () => ({
        paused: true,
        track_window: { current_track: { uri: 'spotify:track:round1' } },
      }),
      togglePlay: async () => {
        throw new Error('Cannot toggle unloaded player');
      },
    },
    'spotify:track:round1',
    5000,
    playTrack
  );
  assert.equal(okFallback, true);
  assert.deepEqual(playCalls, [{ uri: 'spotify:track:round1', startMs: 5000 }]);
});

test('formatSpotifyPlaybackError and getDeckAlertMessage produce spoiler-safe actionable alerts', () => {
  const err403 = formatSpotifyPlaybackError(
    403,
    JSON.stringify({ error: { message: 'Restriction violated', reason: 'PREMIUM_REQUIRED' } })
  );
  assert.match(err403, /403/);
  assert.match(err403, /Premium/i);

  assert.deepEqual(
    getDeckAlertMessage({
      sdkStatus: 'ready',
      sdkMessage: 'Spotify Web Player ready.',
      playbackError: 'Spotify playback failed (404): Device not found.',
    }),
    {
      text: 'Spotify playback failed (404): Device not found.',
      tone: 'error',
      showReconnect: true,
    }
  );

  assert.deepEqual(
    getDeckAlertMessage({
      sdkStatus: 'non_premium',
      sdkMessage: 'Requires Spotify Premium.',
      playbackError: '',
    }),
    {
      text: 'Requires Spotify Premium.',
      tone: 'warning',
      showReconnect: false,
    }
  );

  assert.equal(
    getDeckAlertMessage({
      sdkStatus: 'ready',
      sdkMessage: 'Spotify Web Player ready.',
      playbackError: '',
    }),
    null
  );
});

test('shared Spotify player keeps device alive on route unmount and surfaces errors + reconnect on deck', () => {
  const hookSrc = readFileSync(new URL('../src/hooks/useSpotifyPlayer.ts', import.meta.url), 'utf8');
  assert.match(hookSrc, /useSyncExternalStore/);
  assert.match(hookSrc, /beforeunload/);
  assert.match(hookSrc, /BroadcastChannel/);
  assert.match(hookSrc, /UNMOUNT_DISCONNECT_GRACE_MS/);
  assert.match(hookSrc, /playTrackWithAutoReconnect/);
  assert.match(hookSrc, /\breconnect,/);
  assert.match(hookSrc, /\bunlockAudio,/);
  assert.match(hookSrc, /\btoggleOrPlayTrack,/);
  assert.match(hookSrc, /\bplaybackError:/);
  assert.match(hookSrc, /\bcurrentTrackUri:/);

  const deckSrc = readFileSync(
    new URL('../src/components/SpotifyPlayerDeck.tsx', import.meta.url),
    'utf8'
  );
  assert.match(deckSrc, /getDeckAlertMessage/);
  assert.match(deckSrc, /onReconnect\?\:\s*\(\)\s*=>\s*void/);
  assert.match(deckSrc, /Reconnect/);

  const hostSrc = readFileSync(new URL('../src/pages/HostGamePage.tsx', import.meta.url), 'utf8');
  assert.match(hostSrc, /spotifyUnlockAudio\(\)/);
  assert.match(hostSrc, /spotify\.toggleOrPlayTrack/);
  assert.match(hostSrc, /onReconnect=\{spotify\.reconnect\}/);
  assert.match(hostSrc, /playbackError=\{spotify\.playbackError\}/);
});

test('safePreviewAudioUrl allows Apple/mzstatic HTTPS URLs and rejects unsafe schemes, hosts, ports, userinfo, and traversal', () => {
  assert.equal(
    safePreviewAudioUrl(
      'https://audio-ssl.itunes.apple.com/itunes-assets/AudioPreview116/v4/aa/bb/mzaf_123.plus.aac.p.m4a'
    ),
    'https://audio-ssl.itunes.apple.com/itunes-assets/AudioPreview116/v4/aa/bb/mzaf_123.plus.aac.p.m4a'
  );
  assert.equal(
    safePreviewAudioUrl('https://is1-ssl.mzstatic.com/audio/sample_preview.m4a'),
    'https://is1-ssl.mzstatic.com/audio/sample_preview.m4a'
  );

  for (const bad of [
    null,
    '',
    'http://audio-ssl.itunes.apple.com/sample.m4a',
    'javascript:alert(1)',
    'data:audio/mpeg;base64,AAAA',
    'https://evil.example.com/sample.m4a',
    'https://audio-ssl.itunes.apple.com.evil.com/sample.m4a',
    'https://apple.com/sample.m4a',
    'https://mzstatic.com/sample.m4a',
    'https://audio-ssl.itunes.apple.com:8443/sample.m4a',
    'https://user@audio-ssl.itunes.apple.com/sample.m4a',
    'https://audio-ssl.itunes.apple.com/a/../secret.m4a',
    'https://audio-ssl.itunes.apple.com/sample.m4a?foo=bar',
  ]) {
    assert.equal(safePreviewAudioUrl(bad), null, `expected null for ${String(bad)}`);
  }
});

test('getDeckAlertMessage handles preview mode and preview playback is wired across HostGamePage, SpotifyPlayerDeck, and HostDashboardPage', () => {
  // In preview mode, Spotify SDK non_premium/error states are suppressed
  assert.equal(
    getDeckAlertMessage({
      sdkStatus: 'non_premium',
      sdkMessage: 'Requires Spotify Premium.',
      playbackError: '',
      playbackMode: 'preview',
    }),
    null
  );

  // Preview mode surfaces preview playback warnings without Reconnect
  assert.deepEqual(
    getDeckAlertMessage({
      sdkStatus: 'idle',
      sdkMessage: '',
      playbackError: 'No 30s preview found for this track — use Open in Spotify.',
      playbackMode: 'preview',
    }),
    {
      text: 'No 30s preview found for this track — use Open in Spotify.',
      tone: 'warning',
      showReconnect: false,
    }
  );

  const deckSrc = readFileSync(
    new URL('../src/components/SpotifyPlayerDeck.tsx', import.meta.url),
    'utf8'
  );
  assert.match(deckSrc, /playbackMode\?\:\s*'spotify' \| 'preview'/);
  assert.match(deckSrc, /30s Preview/);

  const hostSrc = readFileSync(new URL('../src/pages/HostGamePage.tsx', import.meta.url), 'utf8');
  assert.match(hostSrc, /usePreviewAudioPlayer/);
  assert.match(hostSrc, /getGameQuestionPreview/);
  assert.match(hostSrc, /playbackMode="preview"/);

  const dashSrc = readFileSync(
    new URL('../src/pages/HostDashboardPage.tsx', import.meta.url),
    'utf8'
  );
  assert.match(dashSrc, /api\.registerHost/);
  assert.match(dashSrc, /api\.loginHost/);
});

