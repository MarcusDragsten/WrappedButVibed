import type { SpotifyCheckItem, SubmissionAuditReport } from '../types/models';

export const SPOTIFY_AUDIT_BATCH_SIZE = 5;

export interface SpotifyAuditProgress {
  checked: number;
  total: number;
}

export interface AuditSubmissionsRequest {
  verifySpotify?: boolean;
  submissionIds?: string[];
}

function spotifyCheckKey(item: SpotifyCheckItem): string {
  return `${item.submission_id}:${item.field}:${item.item_index ?? 'scalar'}`;
}

export function mergeSpotifyAuditBatch(
  base: SubmissionAuditReport,
  batch: SubmissionAuditReport
): SubmissionAuditReport {
  const byKey = new Map<string, SpotifyCheckItem>();
  for (const item of base.spotify_checks) {
    byKey.set(spotifyCheckKey(item), item);
  }
  for (const item of batch.spotify_checks) {
    byKey.set(spotifyCheckKey(item), item);
  }
  const spotify_checks = Array.from(byKey.values());
  return {
    ...base,
    rate_limited: base.rate_limited || batch.rate_limited,
    spotify_checks,
    matched_count: spotify_checks.filter((c) => c.status === 'matched').length,
    spelling_diff_count: spotify_checks.filter((c) => c.status === 'spelling_diff').length,
    unmatched_count: spotify_checks.filter((c) => c.status === 'unmatched').length,
  };
}

export interface RunBatchedAuditParams {
  runAudit: (req: AuditSubmissionsRequest) => Promise<SubmissionAuditReport>;
  submissionIds: string[];
  batchSize?: number;
  isCancelled?: () => boolean;
  onLocalReport: (report: SubmissionAuditReport) => void;
  onSpotifyBatch: (batchReport: SubmissionAuditReport, progress: SpotifyAuditProgress) => void;
  onProgress?: (progress: SpotifyAuditProgress | null) => void;
  onSpotifyError?: (message: string) => void;
}

export async function runBatchedSubmissionAudit({
  runAudit,
  submissionIds,
  batchSize = SPOTIFY_AUDIT_BATCH_SIZE,
  isCancelled,
  onLocalReport,
  onSpotifyBatch,
  onProgress,
  onSpotifyError,
}: RunBatchedAuditParams): Promise<SubmissionAuditReport | null> {
  const localReport = await runAudit({ verifySpotify: false });
  if (isCancelled?.()) return null;

  let current = localReport;
  onLocalReport(localReport);

  if (!localReport.spotify_connected || submissionIds.length === 0) {
    onProgress?.(null);
    return current;
  }

  const total = submissionIds.length;
  onProgress?.({ checked: 0, total });

  for (let i = 0; i < total; i += batchSize) {
    if (isCancelled?.()) return null;
    const batchIds = submissionIds.slice(i, i + batchSize);
    try {
      const batchReport = await runAudit({
        verifySpotify: true,
        submissionIds: batchIds,
      });
      if (isCancelled?.()) return null;

      current = mergeSpotifyAuditBatch(current, batchReport);
      const progress = { checked: Math.min(total, i + batchIds.length), total };
      onSpotifyBatch(batchReport, progress);
      onProgress?.(progress);

      if (current.rate_limited) break;
    } catch (err) {
      if (isCancelled?.()) return null;
      const msg =
        err instanceof Error && err.message
          ? err.message
          : 'Spotify verification failed for a batch.';
      onSpotifyError?.(msg);
      break;
    }
  }

  if (!isCancelled?.()) {
    onProgress?.(null);
  }
  return current;
}
