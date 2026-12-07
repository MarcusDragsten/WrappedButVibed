export interface SongRow {
  title: string;
  artist: string;
}

export function formatTopSongs(rows: SongRow[]): string[] {
  return rows
    .map(({ title, artist }) => {
      const t = title.trim();
      const a = artist.trim();
      if (t && a) return `${t} - ${a}`;
      return t || a;
    })
    .filter(Boolean)
    .slice(0, 5);
}

export function formatAlbumEntry(title: string, artist: string): string | null {
  const t = title.trim();
  const a = artist.trim();
  if (t && a) return `${t} - ${a}`;
  return t || a || null;
}

export function formatRankedList(rows: string[]): string[] {
  return rows
    .map((item) => item.trim())
    .filter(Boolean)
    .slice(0, 5);
}

export function splitNewlines(raw: string): string[] {
  return raw
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 5);
}
