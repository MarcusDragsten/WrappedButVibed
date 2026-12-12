export const CUE_OFFSET_PRESETS_SEC = [0, 15, 30, 45] as const;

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

export function spotifyOpenLink(track: { uri: string; external_url?: string | null }): string {
  if (track.external_url) return track.external_url;
  const parts = track.uri.split(':');
  if (parts.length === 3 && parts[1] === 'track') {
    return `https://open.spotify.com/track/${parts[2]}`;
  }
  return 'https://open.spotify.com';
}
