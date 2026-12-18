import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  clampCueSeconds,
  clampSeekPosition,
  CUE_OFFSET_PRESETS_SEC,
  formatSpotifyPlaybackError,
  getDeckAlertMessage,
  isBenignSpotifySdkError,
  playTrackWithAutoReconnect,
  playTrackWithTransferRetry,
  safePreviewAudioUrl,
  safeSpotifyImageUrl,
  SPOTIFY_PLAYER_NAME,
  spotifyOpenLink,
  toggleOrPlayTrackAction,
  waitForSpotifyDevice,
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

test('isBenignSpotifySdkError ignores no-list-was-loaded noise and preserves real errors', () => {
  assert.equal(isBenignSpotifySdkError('Cannot perform operation; no list was loaded.'), true);
  assert.equal(isBenignSpotifySdkError('NO LIST WAS LOADED'), true);
  assert.equal(isBenignSpotifySdkError('Failed to load track'), false);
  assert.equal(isBenignSpotifySdkError('Authentication failed'), false);
  assert.equal(isBenignSpotifySdkError(''), false);
  assert.equal(isBenignSpotifySdkError(null), false);
  assert.equal(isBenignSpotifySdkError(undefined), false);
});

test('waitForSpotifyDevice handles immediate match, delayed propagation, name fallback, missing device, and errors', async () => {
  // Immediate exact ID match -> zero waits
  const immediateWaits = [];
  const immediate = await waitForSpotifyDevice({
    accessToken: 'tok',
    deviceId: 'dev-1',
    backoffMs: [0, 350, 700],
    waitMs: async (ms) => {
      immediateWaits.push(ms);
    },
    fetchImpl: async () =>
      new Response(
        JSON.stringify({
          devices: [{ id: 'dev-1', name: SPOTIFY_PLAYER_NAME, is_active: false, is_restricted: false }],
        }),
        { status: 200 }
      ),
  });
  assert.equal(immediate.found, true);
  assert.equal(immediate.device?.id, 'dev-1');
  assert.deepEqual(immediateWaits, []);

  // Delayed propagation match -> stops as soon as device appears
  const delayedWaits = [];
  let pollCount = 0;
  const delayed = await waitForSpotifyDevice({
    accessToken: 'tok',
    deviceId: 'dev-slow',
    backoffMs: [0, 350, 700, 1200],
    waitMs: async (ms) => {
      delayedWaits.push(ms);
    },
    fetchImpl: async () => {
      pollCount += 1;
      const devices =
        pollCount < 3
          ? []
          : [{ id: 'dev-slow', name: SPOTIFY_PLAYER_NAME, is_active: false, is_restricted: false }];
      return new Response(JSON.stringify({ devices }), { status: 200 });
    },
  });
  assert.equal(delayed.found, true);
  assert.equal(delayed.device?.id, 'dev-slow');
  assert.equal(pollCount, 3);
  assert.deepEqual(delayedWaits, [350, 700]);

  // Name fallback skips restricted devices and resolves remapped browser device ID
  const byName = await waitForSpotifyDevice({
    accessToken: 'tok',
    deviceId: 'dev-old-id',
    backoffMs: [0],
    fetchImpl: async () =>
      new Response(
        JSON.stringify({
          devices: [
            { id: 'dev-restricted', name: SPOTIFY_PLAYER_NAME, is_active: false, is_restricted: true },
            { id: 'dev-remapped', name: SPOTIFY_PLAYER_NAME, is_active: true, is_restricted: false },
          ],
        }),
        { status: 200 }
      ),
  });
  assert.equal(byName.found, true);
  assert.equal(byName.device?.id, 'dev-remapped');
  assert.equal(byName.device?.is_active, true);

  // Missing device after full backoff schedule
  const missingWaits = [];
  const missing = await waitForSpotifyDevice({
    accessToken: 'tok',
    deviceId: 'dev-ghost',
    backoffMs: [0, 100, 200],
    waitMs: async (ms) => {
      missingWaits.push(ms);
    },
    fetchImpl: async () =>
      new Response(
        JSON.stringify({
          devices: [{ id: 'phone-1', name: 'My Phone', is_active: true, is_restricted: false }],
        }),
        { status: 200 }
      ),
  });
  assert.equal(missing.found, false);
  assert.equal(missing.lookupFailed, false);
  assert.deepEqual(missingWaits, [100, 200]);

  // Graceful fallback on 403 and network errors
  const forbidden = await waitForSpotifyDevice({
    accessToken: 'tok',
    deviceId: 'dev-1',
    backoffMs: [0, 100],
    fetchImpl: async () => new Response('Forbidden', { status: 403 }),
  });
  assert.equal(forbidden.found, false);
  assert.equal(forbidden.lookupFailed, true);
  assert.equal(forbidden.status, 403);

  const networkErr = await waitForSpotifyDevice({
    accessToken: 'tok',
    deviceId: 'dev-1',
    backoffMs: [0, 100],
    fetchImpl: async () => {
      throw new Error('offline');
    },
  });
  assert.equal(networkErr.found, false);
  assert.equal(networkErr.lookupFailed, true);
});

test('playTrackWithTransferRetry polls devices, transfers if inactive, and retries on 404/502/503', async () => {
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
      devicePollBackoffMs: [0, 250],
      waitMs: async (ms) => {
        waited.push(ms);
      },
      fetchImpl: async (url, init) => {
        calls.push({ url: String(url), method: init?.method, body: init?.body });
        if (String(url).includes('/me/player/devices')) {
          return new Response(
            JSON.stringify({
              devices: [{ id: 'dev-xyz', name: SPOTIFY_PLAYER_NAME, is_active: false }],
            }),
            { status: 200 }
          );
        }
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
    assert.equal(res.resolvedDeviceId, 'dev-xyz');
    assert.deepEqual(waited, [400]);
    assert.equal(calls.length, 4);
    assert.equal(calls[1].url, 'https://api.spotify.com/v1/me/player/devices');
    assert.equal(calls[2].url, 'https://api.spotify.com/v1/me/player');
    assert.deepEqual(JSON.parse(calls[2].body), { device_ids: ['dev-xyz'], play: false });
    assert.equal(calls[3].url, 'https://api.spotify.com/v1/me/player/play?device_id=dev-xyz');
  }
});

test('playTrackWithTransferRetry skips transfer when active, falls back when /devices fails, and flags missing devices', async () => {
  // Active device with remapped ID -> skips transfer and does extra retry on transient 503
  const activeCalls = [];
  let playTries = 0;
  const activeOk = await playTrackWithTransferRetry({
    accessToken: 'tok',
    deviceId: 'dev-initial',
    uri: 'spotify:track:t1',
    startMs: 0,
    retryDelayMs: 200,
    devicePollBackoffMs: [0],
    waitMs: async () => {},
    fetchImpl: async (url, init) => {
      activeCalls.push({ url: String(url), method: init?.method });
      if (String(url).includes('/me/player/devices')) {
        return new Response(
          JSON.stringify({
            devices: [{ id: 'dev-remapped', name: SPOTIFY_PLAYER_NAME, is_active: true }],
          }),
          { status: 200 }
        );
      }
      playTries += 1;
      if (playTries === 1) return new Response(null, { status: 404 });
      if (playTries === 2) return new Response(null, { status: 503 });
      return new Response(null, { status: 204 });
    },
  });
  assert.equal(activeOk.ok, true);
  assert.equal(activeOk.transferred, false);
  assert.equal(activeOk.resolvedDeviceId, 'dev-remapped');
  assert.equal(
    activeCalls.some((c) => c.url === 'https://api.spotify.com/v1/me/player'),
    false
  );

  // /devices returns 403 -> gracefully falls back to transfer + retry
  let fallbackPlayCount = 0;
  const fallbackOk = await playTrackWithTransferRetry({
    accessToken: 'tok',
    deviceId: 'dev-fb',
    uri: 'spotify:track:t1',
    startMs: 0,
    retryDelayMs: 100,
    waitMs: async () => {},
    fetchImpl: async (url) => {
      if (String(url).includes('/me/player/devices')) {
        return new Response('Forbidden', { status: 403 });
      }
      if (String(url).includes('/me/player/play')) {
        fallbackPlayCount += 1;
        return fallbackPlayCount === 1
          ? new Response(JSON.stringify({ error: { message: 'Device not found' } }), { status: 404 })
          : new Response(null, { status: 204 });
      }
      return new Response(null, { status: 204 });
    },
  });
  assert.equal(fallbackOk.ok, true);
  assert.equal(fallbackOk.transferred, true);

  // Device missing from /devices -> reports deviceMissing: true without attempting transfer
  const missingCalls = [];
  const missingRes = await playTrackWithTransferRetry({
    accessToken: 'tok-3',
    deviceId: 'dev-dead',
    uri: 'spotify:track:t2',
    startMs: 0,
    devicePollBackoffMs: [0, 50],
    waitMs: async () => {},
    fetchImpl: async (url) => {
      missingCalls.push(String(url));
      if (String(url).includes('/me/player/devices')) {
        return new Response(JSON.stringify({ devices: [] }), { status: 200 });
      }
      return new Response(
        JSON.stringify({
          error: {
            status: 404,
            message: 'Player command failed: No active device found',
            reason: 'NO_ACTIVE_DEVICE',
          },
        }),
        { status: 404 }
      );
    },
  });
  assert.equal(missingRes.ok, false);
  assert.equal(missingRes.status, 404);
  assert.equal(missingRes.deviceMissing, true);
  assert.match(missingRes.errorMessage ?? '', /404/);
  assert.match(missingRes.errorMessage ?? '', /No active device found/);
  assert.match(missingRes.errorMessage ?? '', /NO_ACTIVE_DEVICE/);
  assert.equal(
    missingCalls.some((u) => u === 'https://api.spotify.com/v1/me/player'),
    false
  );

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

test('playTrackWithAutoReconnect avoids premature teardown when slow device appears in /devices', async () => {
  let deviceChecks = 0;
  let playAttempts = 0;
  let reconnectCount = 0;

  const res = await playTrackWithAutoReconnect({
    deviceId: 'dev-healthy',
    uri: 'spotify:track:round1',
    startMs: 15000,
    devicePollBackoffMs: [0, 350, 700],
    getAccessToken: async () => 'tok-1',
    reconnectDevice: async () => {
      reconnectCount += 1;
      return 'dev-should-not-create';
    },
    waitMs: async () => {},
    fetchImpl: async (url) => {
      const target = String(url);
      if (target.includes('/me/player/devices')) {
        deviceChecks += 1;
        const devices =
          deviceChecks >= 2
            ? [{ id: 'dev-healthy', name: SPOTIFY_PLAYER_NAME, is_active: false }]
            : [];
        return new Response(JSON.stringify({ devices }), { status: 200 });
      }
      if (target.includes('/me/player/play')) {
        playAttempts += 1;
        return playAttempts === 1
          ? new Response(JSON.stringify({ error: { status: 404, message: 'Device not found' } }), {
              status: 404,
            })
          : new Response(null, { status: 204 });
      }
      return new Response(null, { status: 204 });
    },
  });

  assert.equal(res.ok, true);
  assert.equal(res.reconnected, undefined);
  assert.equal(reconnectCount, 0);
  assert.equal(deviceChecks, 2);
});

test('playTrackWithAutoReconnect reconnects once and polls /devices before playing when stale device is missing', async () => {
  const playDevices = [];
  const waited = [];
  let tokenCount = 0;
  let reconnectCount = 0;
  let freshDevicePolls = 0;

  const res = await playTrackWithAutoReconnect({
    deviceId: 'dev-stale',
    uri: 'spotify:track:round1',
    startMs: 15000,
    devicePollBackoffMs: [0, 200],
    reconnectPollBackoffMs: [300, 500],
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
      if (target.includes('/me/player/devices')) {
        if (reconnectCount === 0) {
          return new Response(JSON.stringify({ devices: [] }), { status: 200 });
        }
        freshDevicePolls += 1;
        const devices =
          freshDevicePolls === 1
            ? []
            : [{ id: 'dev-fresh', name: SPOTIFY_PLAYER_NAME, is_active: false }];
        return new Response(JSON.stringify({ devices }), { status: 200 });
      }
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
      return new Response(null, { status: 204 });
    },
  });

  assert.equal(res.ok, true);
  assert.equal(res.reconnected, true);
  assert.equal(reconnectCount, 1);
  assert.equal(tokenCount, 2);
  assert.equal(freshDevicePolls, 2);
  assert.deepEqual(playDevices, ['dev-stale', 'dev-fresh']);
  assert.deepEqual(waited, [200, 300, 500]);
});

test('playTrackWithAutoReconnect gives actionable shields/adblocker message when device never registers, respects shouldAbort, and never reconnects on 401/403', async () => {
  let reconnectCalls = 0;
  const persistentMissing = await playTrackWithAutoReconnect({
    deviceId: 'dev-1',
    uri: 'spotify:track:t4',
    startMs: 0,
    devicePollBackoffMs: [0],
    reconnectPollBackoffMs: [0, 50],
    getAccessToken: async () => 'tok',
    reconnectDevice: async () => {
      reconnectCalls += 1;
      return `dev-reconnected-${reconnectCalls}`;
    },
    waitMs: async () => {},
    fetchImpl: async (url) => {
      if (String(url).includes('/me/player/devices')) {
        return new Response(JSON.stringify({ devices: [] }), { status: 200 });
      }
      return new Response(JSON.stringify({ error: { status: 404, message: 'Device not found' } }), {
        status: 404,
      });
    },
  });
  assert.equal(persistentMissing.ok, false);
  assert.equal(persistentMissing.status, 404);
  assert.equal(persistentMissing.reconnected, true);
  assert.equal(persistentMissing.deviceMissing, true);
  assert.equal(reconnectCalls, 1);
  assert.match(persistentMissing.errorMessage ?? '', /shields|adblocker/i);
  assert.match(persistentMissing.errorMessage ?? '', /Reconnect/i);
  assert.match(persistentMissing.errorMessage ?? '', /Open in Spotify/i);
  assert.doesNotMatch(persistentMissing.errorMessage ?? '', /spotify:track:t4/);

  // Superseded play attempt must never trigger reconnectDevice
  let aborted = false;
  let abortedReconnects = 0;
  const abortedRes = await playTrackWithAutoReconnect({
    deviceId: 'dev-old',
    uri: 'spotify:track:superseded',
    startMs: 0,
    devicePollBackoffMs: [0],
    shouldAbort: () => aborted,
    getAccessToken: async () => 'tok',
    reconnectDevice: async () => {
      abortedReconnects += 1;
      return 'dev-new';
    },
    waitMs: async () => {},
    fetchImpl: async () => {
      aborted = true;
      return new Response(JSON.stringify({ error: { status: 404, message: 'Device not found' } }), {
        status: 404,
      });
    },
  });
  assert.equal(abortedRes.ok, false);
  assert.equal(abortedReconnects, 0);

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

test('toggleOrPlayTrackAction plays track when state is null, unloaded (missing uri or zero duration), URI mismatches, or togglePlay rejects', async () => {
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

  // Unloaded state with missing current_track.uri -> calls playTrack
  playCalls.length = 0;
  const okMissingUri = await toggleOrPlayTrackAction(
    {
      getCurrentState: async () => ({
        paused: true,
        duration: 180000,
        track_window: { current_track: { uri: null } },
      }),
      togglePlay: async () => {
        toggled += 1;
      },
    },
    'spotify:track:round1',
    10000,
    playTrack
  );
  assert.equal(okMissingUri, true);
  assert.equal(toggled, 0);
  assert.deepEqual(playCalls, [{ uri: 'spotify:track:round1', startMs: 10000 }]);

  // Unloaded state with duration === 0 -> calls playTrack instead of togglePlay
  playCalls.length = 0;
  const okZeroDuration = await toggleOrPlayTrackAction(
    {
      getCurrentState: async () => ({
        paused: true,
        duration: 0,
        track_window: { current_track: { uri: 'spotify:track:round1' } },
      }),
      togglePlay: async () => {
        toggled += 1;
      },
    },
    'spotify:track:round1',
    12000,
    playTrack
  );
  assert.equal(okZeroDuration, true);
  assert.equal(toggled, 0);
  assert.deepEqual(playCalls, [{ uri: 'spotify:track:round1', startMs: 12000 }]);

  // Different track loaded (e.g. Edit Question preview track) -> calls playTrack
  playCalls.length = 0;
  const okMismatch = await toggleOrPlayTrackAction(
    {
      getCurrentState: async () => ({
        paused: true,
        duration: 180000,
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
        duration: 180000,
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
        duration: 180000,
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

test('shared Spotify player serializes play requests, guards pause, handles autoplay_failed, and avoids HostGamePage auto-cue reconnect races', () => {
  const hookSrc = readFileSync(new URL('../src/hooks/useSpotifyPlayer.ts', import.meta.url), 'utf8');
  assert.match(hookSrc, /useSyncExternalStore/);
  assert.match(hookSrc, /beforeunload/);
  assert.match(hookSrc, /BroadcastChannel/);
  assert.match(hookSrc, /UNMOUNT_DISCONNECT_GRACE_MS/);
  assert.match(hookSrc, /playTrackWithAutoReconnect/);
  assert.match(hookSrc, /let playGeneration = 0/);
  assert.match(hookSrc, /let inFlightPlay:/);
  assert.match(hookSrc, /shouldAbort:\s*isSuperseded/);
  assert.match(hookSrc, /isBenignSpotifySdkError\(msg\)/);
  assert.match(hookSrc, /addListener\('autoplay_failed'/);
  assert.match(
    hookSrc,
    /async function pause\(\)[\s\S]*?player\.getCurrentState\(\)[\s\S]*?state && !state\.paused && state\.track_window\?\.current_track\?\.uri[\s\S]*?player\.pause\(\)/
  );
  assert.match(hookSrc, /\breconnect,/);
  assert.match(hookSrc, /\bunlockAudio,/);
  assert.match(hookSrc, /\btoggleOrPlayTrack,/);
  assert.match(hookSrc, /\bisPlayPending:/);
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
  assert.match(hostSrc, /onReconnect=\{handleReconnectSpotify\}/);
  assert.match(hostSrc, /playbackError=\{spotify\.playbackError\}/);
  assert.match(hostSrc, /spotifyIsPlayPending/);
  assert.match(hostSrc, /const key = `\$\{q\.id\}:\$\{q\.track\.uri\}`;/);
  assert.doesNotMatch(hostSrc, /\$\{q\.id\}:\$\{q\.track\.uri\}:\$\{spotifyDeviceId\}/);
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

