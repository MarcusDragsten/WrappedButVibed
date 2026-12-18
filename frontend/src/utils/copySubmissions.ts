import type { CopySubmissionsResponse, Submission } from '../types/models';

export function normalizeNickname(nickname: string): string {
  return nickname.trim().toLowerCase();
}

export function filterCopyableSubmissions(
  submissions: Submission[],
  query: string
): Submission[] {
  const q = query.trim().toLowerCase();
  if (!q) return submissions;
  return submissions.filter((s) => {
    const topSong = s.top_songs[0] ?? '';
    const topArtist = s.top_artists[0] ?? '';
    return (
      s.nickname.toLowerCase().includes(q) ||
      topSong.toLowerCase().includes(q) ||
      topArtist.toLowerCase().includes(q)
    );
  });
}

function pluralize(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? '' : 's'}`;
}

export function formatCopySubmissionsNotice(
  res: CopySubmissionsResponse,
  targetQuizTitle?: string
): string {
  const dest = targetQuizTitle ? ` into "${targetQuizTitle}"` : '';
  const skippedList =
    res.skipped_nicknames.length > 0 ? ` (${res.skipped_nicknames.join(', ')})` : '';

  const parts: string[] = [];
  if (res.copied_count > 0) {
    parts.push(`Copied ${pluralize(res.copied_count, 'submission')}${dest}`);
  }
  if (res.updated_count > 0) {
    parts.push(
      parts.length === 0
        ? `Replaced ${pluralize(res.updated_count, 'existing submission')}${dest}`
        : `replaced ${pluralize(res.updated_count, 'existing submission')}`
    );
  }
  if (res.skipped_count > 0) {
    parts.push(
      parts.length === 0
        ? `Skipped ${pluralize(res.skipped_count, 'existing submission')}${dest}${skippedList}`
        : `skipped ${pluralize(res.skipped_count, 'existing')}${skippedList}`
    );
  }

  if (parts.length === 0) {
    return `No submissions were copied${dest}.`;
  }
  return `${parts.join(', ')}.`;
}
