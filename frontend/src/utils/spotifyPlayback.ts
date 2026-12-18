export const CUE_OFFSET_PRESETS_SEC = [0, 15, 30, 45] as const;
export const SPOTIFY_PLAYER_NAME = 'WrappedButVibed Big Screen';
export const DEVICE_POLL_BACKOFF_MS = [0, 350, 700, 1200] as const;

export function isBenignSpotifySdkError(message?: string | null): boolean {
  if (!message) return false;
  return /no list was loaded/i.test(message);
}

export function clampCueSeconds(seconds: number): number {
  if (!Number.isFinite(seconds)) return 0;
  return Math.min(600, Math.max(0, Math.floor(seconds)));
}

export function clampSeekPosition(
  positionMs: number,
  deltaMs: number,
  durationMs?: number
): number {
  const base = Number.isFinite(positionMs) ? positionMs : 0;
  const delta = Number.isFinite(deltaMs) ? deltaMs : 0;
  const target = Math.max(0, Math.round(base + delta));
  if (typeof durationMs === 'number' && Number.isFinite(durationMs) && durationMs > 0) {
    return Math.min(target, Math.round(durationMs));
  }
  return target;
}

const SPOTIFY_OPEN_TYPES: Readonly<Record<string, string>> = {
  track: 'track',
  album: 'album',
  artist: 'artist',
  playlist: 'playlist',
};

const SPOTIFY_IMAGE_HOSTS: Readonly<Record<string, string>> = {
  'i.scdn.co': 'i.scdn.co',
  'mosaic.scdn.co': 'mosaic.scdn.co',
  'seeded-session-images.scdn.co': 'seeded-session-images.scdn.co',
  'lineup-images.scdn.co': 'lineup-images.scdn.co',
  'wrapped-images.scdn.co': 'wrapped-images.scdn.co',
  'daily-mix-images.scdn.co': 'daily-mix-images.scdn.co',
  'newjams-images.scdn.co': 'newjams-images.scdn.co',
  't.scdn.co': 't.scdn.co',
  'image-cdn-ak.spotifycdn.com': 'image-cdn-ak.spotifycdn.com',
  'image-cdn-fa.spotifycdn.com': 'image-cdn-fa.spotifycdn.com',
};

export function spotifyOpenLink(track: { uri: string; external_url?: string | null }): string {
  if (track.external_url) {
    try {
      const parsed = new URL(track.external_url);
      if (
        parsed.protocol === 'https:' &&
        parsed.hostname === 'open.spotify.com' &&
        !parsed.port &&
        !parsed.username &&
        !parsed.password
      ) {
        const pathMatch = /^\/(track|album|artist|playlist)\/([A-Za-z0-9]+)$/.exec(parsed.pathname);
        if (pathMatch) {
          const kind = SPOTIFY_OPEN_TYPES[pathMatch[1]];
          if (kind) {
            return `https://open.spotify.com/${kind}/${encodeURIComponent(pathMatch[2])}`;
          }
        }
      }
    } catch {
      // Fall through to URI fallback
    }
  }
  const uriMatch = /^spotify:track:([A-Za-z0-9]+)$/.exec(track.uri);
  if (uriMatch) {
    return `https://open.spotify.com/track/${encodeURIComponent(uriMatch[1])}`;
  }
  return 'https://open.spotify.com';
}

export function safeSpotifyImageUrl(url?: string | null): string | null {
  if (!url || url.includes('..')) return null;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' || parsed.port || parsed.username || parsed.password) {
      return null;
    }
    const safeHost = Object.prototype.hasOwnProperty.call(SPOTIFY_IMAGE_HOSTS, parsed.hostname)
      ? SPOTIFY_IMAGE_HOSTS[parsed.hostname]
      : null;
    if (!safeHost) return null;
    if (!/^\/[A-Za-z0-9/_.-]+$/.test(parsed.pathname) || parsed.pathname.includes('..')) {
      return null;
    }
    const segments = parsed.pathname.slice(1).split('/');
    if (
      segments.length === 0 ||
      segments.some((seg) => !seg || seg === '.' || seg === '..' || !/^[A-Za-z0-9_.-]+$/.test(seg))
    ) {
      return null;
    }
    const encodedPath = segments.map((seg) => encodeURIComponent(seg)).join('/');
    return `https://${safeHost}/${encodedPath}`;
  } catch {
    return null;
  }
}

const PREVIEW_AUDIO_HOST_SUFFIXES = ['.mzstatic.com', '.apple.com'] as const;

export function safePreviewAudioUrl(url?: string | null): string | null {
  if (!url || typeof url !== 'string' || /\s/.test(url) || url.includes('..')) {
    return null;
  }
  try {
    const parsed = new URL(url);
    if (
      parsed.protocol !== 'https:' ||
      parsed.port ||
      parsed.username ||
      parsed.password ||
      parsed.search ||
      parsed.hash
    ) {
      return null;
    }
    const host = parsed.hostname.toLowerCase();
    if (!/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(host)) {
      return null;
    }
    const allowedSuffix = PREVIEW_AUDIO_HOST_SUFFIXES.find(
      (suffix) => host.endsWith(suffix) && host.length > suffix.length
    );
    if (!allowedSuffix) {
      return null;
    }
    if (!parsed.pathname.startsWith('/') || parsed.pathname.includes('..')) {
      return null;
    }
    const segments = parsed.pathname.slice(1).split('/');
    if (
      segments.length === 0 ||
      segments.some(
        (seg) => !seg || seg === '.' || seg === '..' || !/^[A-Za-z0-9_.-]+$/.test(seg)
      )
    ) {
      return null;
    }
    const prefix = host.slice(0, host.length - allowedSuffix.length);
    if (!/^[a-z0-9-]+(?:\.[a-z0-9-]+)*$/.test(prefix)) {
      return null;
    }
    const encodedPath = segments.map((seg) => encodeURIComponent(seg)).join('/');
    return `https://${prefix}${allowedSuffix}/${encodedPath}`;
  } catch {
    return null;
  }
}

export function formatSpotifyPlaybackError(status: number, bodyText?: string): string {
  let detail = '';
  let reason = '';
  if (bodyText) {
    try {
      const parsed = JSON.parse(bodyText) as {
        error?: { message?: unknown; reason?: unknown };
      };
      if (typeof parsed?.error?.message === 'string') {
        detail = parsed.error.message.trim();
      }
      if (typeof parsed?.error?.reason === 'string') {
        reason = parsed.error.reason.trim();
      }
    } catch {
      detail = bodyText.trim().slice(0, 140);
    }
  }

  const summary =
    detail && reason && !detail.toUpperCase().includes(reason.toUpperCase())
      ? `${detail} (${reason})`
      : detail || reason || 'Request rejected';

  if (status === 401) {
    return `Spotify playback failed (401): ${summary}. Your Spotify session may have expired — reconnect Spotify in Host Studio.`;
  }
  if (status === 403) {
    if (reason.toUpperCase() === 'PREMIUM_REQUIRED' || /premium/i.test(summary)) {
      return `Spotify playback failed (403): ${summary}. Spotify Premium is required for in-browser playback.`;
    }
    return `Spotify playback failed (403): ${summary}. Your Spotify session or permissions may have expired — reconnect Spotify in Host Studio.`;
  }
  if (status === 404) {
    return `Spotify playback failed (404): ${summary}. Try Reconnect or Open in Spotify.`;
  }
  return `Spotify playback failed (${status}): ${summary}.`;
}

export interface SpotifyConnectDevice {
  id: string | null;
  is_active: boolean;
  is_restricted?: boolean;
  name?: string;
}

export interface WaitForSpotifyDeviceParams {
  accessToken: string;
  deviceId: string;
  playerName?: string;
  fetchImpl?: typeof fetch;
  waitMs?: (ms: number) => Promise<void>;
  backoffMs?: readonly number[];
  shouldAbort?: () => boolean;
}

export interface WaitForSpotifyDeviceResult {
  found: boolean;
  device?: SpotifyConnectDevice & { id: string };
  lookupFailed?: boolean;
  status?: number;
}

export interface PlayTrackRequestParams {
  accessToken: string;
  deviceId: string;
  uri: string;
  startMs: number;
  playerName?: string;
  fetchImpl?: typeof fetch;
  waitMs?: (ms: number) => Promise<void>;
  retryDelayMs?: number;
  devicePollBackoffMs?: readonly number[];
  shouldAbort?: () => boolean;
}

export interface PlayTrackResult {
  ok: boolean;
  status?: number;
  errorMessage?: string;
  transferred?: boolean;
  reconnected?: boolean;
  deviceMissing?: boolean;
  resolvedDeviceId?: string;
}

async function safeReadResponseText(res: Response): Promise<string> {
  try {
    return await res.text();
  } catch {
    return '';
  }
}

const defaultWaitMs = (ms: number) =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });

export async function waitForSpotifyDevice({
  accessToken,
  deviceId,
  playerName = SPOTIFY_PLAYER_NAME,
  fetchImpl = fetch,
  waitMs = defaultWaitMs,
  backoffMs = DEVICE_POLL_BACKOFF_MS,
  shouldAbort,
}: WaitForSpotifyDeviceParams): Promise<WaitForSpotifyDeviceResult> {
  const schedule = backoffMs.length > 0 ? backoffMs : [0];
  const headers = { Authorization: `Bearer ${accessToken}` };

  for (const delay of schedule) {
    if (shouldAbort?.()) {
      return { found: false };
    }
    if (delay > 0) {
      await waitMs(delay);
      if (shouldAbort?.()) {
        return { found: false };
      }
    }

    let res: Response;
    try {
      res = await fetchImpl('https://api.spotify.com/v1/me/player/devices', {
        method: 'GET',
        headers,
      });
    } catch {
      return { found: false, lookupFailed: true };
    }

    if (!res.ok) {
      return { found: false, lookupFailed: true, status: res.status };
    }

    let devices: SpotifyConnectDevice[];
    try {
      const parsed = (await res.json()) as { devices?: unknown };
      if (!Array.isArray(parsed?.devices)) {
        return { found: false, lookupFailed: true };
      }
      devices = parsed.devices as SpotifyConnectDevice[];
    } catch {
      return { found: false, lookupFailed: true };
    }

    const exact = devices.find(
      (d): d is SpotifyConnectDevice & { id: string } =>
        typeof d?.id === 'string' && d.id === deviceId && d.is_restricted !== true
    );
    if (exact) {
      return { found: true, device: exact };
    }

    if (playerName) {
      const byName = devices.find(
        (d): d is SpotifyConnectDevice & { id: string } =>
          typeof d?.id === 'string' &&
          d.id.length > 0 &&
          d.is_restricted !== true &&
          d.name === playerName
      );
      if (byName) {
        return { found: true, device: byName };
      }
    }
  }

  return { found: false, lookupFailed: false };
}

export async function playTrackWithTransferRetry({
  accessToken,
  deviceId,
  uri,
  startMs,
  playerName = SPOTIFY_PLAYER_NAME,
  fetchImpl = fetch,
  waitMs = defaultWaitMs,
  retryDelayMs = 400,
  devicePollBackoffMs = DEVICE_POLL_BACKOFF_MS,
  shouldAbort,
}: PlayTrackRequestParams): Promise<PlayTrackResult> {
  const headers = {
    Authorization: `Bearer ${accessToken}`,
    'Content-Type': 'application/json',
  };
  const playBody = JSON.stringify({ uris: [uri], position_ms: Math.max(0, Math.round(startMs)) });
  const putPlay = (targetDeviceId: string) =>
    fetchImpl(
      `https://api.spotify.com/v1/me/player/play?device_id=${encodeURIComponent(targetDeviceId)}`,
      { method: 'PUT', headers, body: playBody }
    );

  try {
    const res = await putPlay(deviceId);
    if (res.ok) {
      return { ok: true, resolvedDeviceId: deviceId };
    }

    if (res.status === 404 || res.status === 502 || res.status === 503) {
      const initialBodyText = await safeReadResponseText(res);
      if (shouldAbort?.()) {
        return { ok: false, status: res.status };
      }

      const lookup = await waitForSpotifyDevice({
        accessToken,
        deviceId,
        playerName,
        fetchImpl,
        waitMs,
        backoffMs: devicePollBackoffMs,
        shouldAbort,
      });
      if (shouldAbort?.()) {
        return { ok: false, status: res.status };
      }

      if (!lookup.found && !lookup.lookupFailed) {
        return {
          ok: false,
          status: res.status,
          deviceMissing: true,
          errorMessage: formatSpotifyPlaybackError(res.status, initialBodyText),
        };
      }

      const resolvedId = lookup.found && lookup.device ? lookup.device.id : deviceId;
      const needsTransfer = lookup.found && lookup.device ? !lookup.device.is_active : true;
      let transferred = false;

      if (needsTransfer) {
        try {
          await fetchImpl('https://api.spotify.com/v1/me/player', {
            method: 'PUT',
            headers,
            body: JSON.stringify({ device_ids: [resolvedId], play: false }),
          });
        } catch {
          // Ignore transfer network error and still attempt the play retry to report its outcome.
        }
        transferred = true;
        await waitMs(retryDelayMs);
        if (shouldAbort?.()) {
          return { ok: false, status: res.status, transferred, resolvedDeviceId: resolvedId };
        }
      }

      let retryRes = await putPlay(resolvedId);
      if (retryRes.ok) {
        return { ok: true, transferred, resolvedDeviceId: resolvedId };
      }

      if (retryRes.status === 404 || retryRes.status === 502 || retryRes.status === 503) {
        await waitMs(retryDelayMs);
        if (shouldAbort?.()) {
          return { ok: false, status: retryRes.status, transferred, resolvedDeviceId: resolvedId };
        }
        retryRes = await putPlay(resolvedId);
        if (retryRes.ok) {
          return { ok: true, transferred, resolvedDeviceId: resolvedId };
        }
      }

      const retryText = await safeReadResponseText(retryRes);
      return {
        ok: false,
        status: retryRes.status,
        transferred,
        resolvedDeviceId: resolvedId,
        errorMessage: formatSpotifyPlaybackError(retryRes.status, retryText),
      };
    }

    const bodyText = await safeReadResponseText(res);
    return {
      ok: false,
      status: res.status,
      errorMessage: formatSpotifyPlaybackError(res.status, bodyText),
    };
  } catch {
    return {
      ok: false,
      errorMessage: 'Spotify playback failed: network error. Try Reconnect or Open in Spotify.',
    };
  }
}

export interface PlayTrackWithAutoReconnectParams {
  deviceId: string;
  uri: string;
  startMs: number;
  playerName?: string;
  getAccessToken: () => Promise<string>;
  reconnectDevice: () => Promise<string | null>;
  fetchImpl?: typeof fetch;
  waitMs?: (ms: number) => Promise<void>;
  retryDelayMs?: number;
  reconnectDelayMs?: number;
  devicePollBackoffMs?: readonly number[];
  reconnectPollBackoffMs?: readonly number[];
  shouldAbort?: () => boolean;
}

export async function playTrackWithAutoReconnect({
  deviceId,
  uri,
  startMs,
  playerName = SPOTIFY_PLAYER_NAME,
  getAccessToken,
  reconnectDevice,
  fetchImpl = fetch,
  waitMs = defaultWaitMs,
  retryDelayMs = 400,
  reconnectDelayMs = 300,
  devicePollBackoffMs = DEVICE_POLL_BACKOFF_MS,
  reconnectPollBackoffMs,
  shouldAbort,
}: PlayTrackWithAutoReconnectParams): Promise<PlayTrackResult> {
  const accessToken = await getAccessToken();
  if (shouldAbort?.()) {
    return { ok: false };
  }
  const first = await playTrackWithTransferRetry({
    accessToken,
    deviceId,
    uri,
    startMs,
    playerName,
    fetchImpl,
    waitMs,
    retryDelayMs,
    devicePollBackoffMs,
    shouldAbort,
  });
  if (first.ok || first.status !== 404 || shouldAbort?.()) {
    return first;
  }

  const freshDeviceId = await reconnectDevice();
  if (!freshDeviceId || shouldAbort?.()) {
    return first;
  }

  const freshToken = await getAccessToken();
  if (shouldAbort?.()) {
    return first;
  }

  const postReconnectBackoff = reconnectPollBackoffMs ?? [reconnectDelayMs, 500, 900, 1400];
  const freshLookup = await waitForSpotifyDevice({
    accessToken: freshToken,
    deviceId: freshDeviceId,
    playerName,
    fetchImpl,
    waitMs,
    backoffMs: postReconnectBackoff,
    shouldAbort,
  });
  if (shouldAbort?.()) {
    return first;
  }

  if (!freshLookup.found && !freshLookup.lookupFailed) {
    return {
      ok: false,
      status: 404,
      reconnected: true,
      deviceMissing: true,
      errorMessage:
        'Spotify browser player did not register with Spotify Connect (404). Browser tracking/DRM shields or an adblocker may be blocking Spotify Web Playback SDK — try disabling shields for this site, clicking Reconnect, or using Open in Spotify.',
    };
  }

  const targetId = freshLookup.found && freshLookup.device ? freshLookup.device.id : freshDeviceId;
  const retry = await playTrackWithTransferRetry({
    accessToken: freshToken,
    deviceId: targetId,
    uri,
    startMs,
    playerName,
    fetchImpl,
    waitMs,
    retryDelayMs,
    devicePollBackoffMs,
    shouldAbort,
  });
  return { ...retry, reconnected: true };
}

export interface ToggleOrPlayPlayerLike {
  getCurrentState: () => Promise<{
    paused: boolean;
    duration?: number;
    track_window?: { current_track?: { uri?: string | null } | null } | null;
  } | null>;
  togglePlay: () => Promise<void>;
}

export async function toggleOrPlayTrackAction(
  player: ToggleOrPlayPlayerLike | null,
  uri: string,
  startMs: number,
  playTrack: (uri: string, startMs: number) => Promise<boolean>
): Promise<boolean> {
  if (!player) {
    return playTrack(uri, startMs);
  }
  try {
    const state = await player.getCurrentState();
    const loadedUri = state?.track_window?.current_track?.uri ?? null;
    const hasUnloadedDuration = typeof state?.duration === 'number' && state.duration <= 0;
    if (!state || !loadedUri || loadedUri !== uri || hasUnloadedDuration) {
      return playTrack(uri, startMs);
    }
    await player.togglePlay();
    return true;
  } catch {
    return playTrack(uri, startMs);
  }
}

export interface DeckAlert {
  text: string;
  tone: 'error' | 'warning' | 'info';
  showReconnect: boolean;
}

export function getDeckAlertMessage({
  sdkStatus,
  sdkMessage,
  playbackError,
  playbackMode = 'spotify',
}: {
  sdkStatus: string;
  sdkMessage: string;
  playbackError: string;
  playbackMode?: 'spotify' | 'preview';
}): DeckAlert | null {
  if (playbackMode === 'preview') {
    if (playbackError) {
      return {
        text: playbackError,
        tone: 'warning',
        showReconnect: false,
      };
    }
    return null;
  }
  if (playbackError) {
    return {
      text: playbackError,
      tone: 'error',
      showReconnect: sdkStatus === 'ready',
    };
  }
  if (sdkStatus === 'non_premium') {
    return {
      text:
        sdkMessage ||
        'In-browser Spotify playback requires Spotify Premium. Use the Open in Spotify fallback.',
      tone: 'warning',
      showReconnect: false,
    };
  }
  if (sdkStatus === 'error') {
    return {
      text: sdkMessage || 'Spotify Web Player disconnected. Click Activate to reconnect.',
      tone: 'error',
      showReconnect: false,
    };
  }
  if (sdkStatus === 'connecting') {
    return {
      text: sdkMessage || 'Connecting Spotify Web Playback SDK...',
      tone: 'info',
      showReconnect: false,
    };
  }
  return null;
}
