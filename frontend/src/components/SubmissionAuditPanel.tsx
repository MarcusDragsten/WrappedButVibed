import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Music,
  Pencil,
  RefreshCw,
  Sparkles,
  X,
} from 'lucide-react';
import type {
  FuzzyCluster,
  SpotifyCheckItem,
  SubmissionAuditReport,
} from '../types/models';
import type { SpotifyAuditProgress } from '../utils/submissionAudit';

const FIELD_LABELS: Record<string, string> = {
  top_artists: 'Top Artists',
  top_songs: 'Top Songs',
  top_genres: 'Top Genres',
  top_album: 'Top Album',
  listening_place: 'Listening Place',
  audio_twin_location: 'Audio Twin Location',
  sound_status: 'Sound Status',
  top_podcast: 'Top Podcast',
  year_as_book: 'Your Year as a Book',
  intro_track: 'Intro Song',
  audio_twin_gift_song: 'Gift Song',
};

const SPOTIFY_FIELD_LABELS: Record<string, string> = {
  top_songs: '#1 Song',
  intro_track: 'Intro Song',
  top_album: 'Top Album',
  top_artists: '#1 Artist',
  audio_twin_gift_song: 'Gift Song',
};

type SpotifyFilter = 'all' | 'attention' | 'spelling_diff' | 'unmatched' | 'matched';

interface Props {
  report: SubmissionAuditReport | null;
  runId: number;
  loading: boolean;
  spotifyProgress: SpotifyAuditProgress | null;
  spotifyError: string | null;
  busyKey: string | null;
  spotifyConfigured: boolean;
  onRerun: () => void;
  onClose: () => void;
  onUnifyCluster: (cluster: FuzzyCluster, toValue: string) => Promise<void>;
  onApplySpotifySpelling: (item: SpotifyCheckItem) => Promise<void>;
  onEditSubmission: (submissionId: string) => void;
}

function clusterKey(cluster: FuzzyCluster): string {
  return `${cluster.field}:${cluster.variants.map((v) => v.value).join('|')}`;
}

function spotifyItemKey(item: SpotifyCheckItem): string {
  return `${item.submission_id}:${item.field}:${item.item_index ?? 'scalar'}`;
}

export function SubmissionAuditPanel({
  report,
  runId,
  loading,
  spotifyProgress,
  spotifyError,
  busyKey,
  spotifyConfigured,
  onRerun,
  onClose,
  onUnifyCluster,
  onApplySpotifySpelling,
  onEditSubmission,
}: Props) {
  const [canonicalInputs, setCanonicalInputs] = useState<Record<string, string>>({});
  const [filter, setFilter] = useState<SpotifyFilter>('attention');

  useEffect(() => {
    if (!report) return;
    const defaults: Record<string, string> = {};
    for (const c of report.fuzzy_clusters) {
      defaults[clusterKey(c)] = c.suggested_canonical;
    }
    setCanonicalInputs(defaults);
    setFilter(
      report.spotify_connected ||
        report.spelling_diff_count + report.unmatched_count > 0
        ? 'attention'
        : 'all'
    );
    // Reset defaults only on a fresh audit run so single-item fixes preserve user filter/edits.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runId]);

  const attentionCount = report
    ? report.spelling_diff_count + report.unmatched_count
    : 0;

  const filteredChecks = (report?.spotify_checks ?? []).filter((item) => {
    if (filter === 'all') return true;
    if (filter === 'attention') return item.status !== 'matched';
    return item.status === filter;
  });

  // Only show format hints that aren't already covered by an active Spotify check row.
  const coveredHintKeys = new Set(
    (report?.spotify_checks ?? []).map(
      (c) => `${c.submission_id}:${c.field}:${c.item_index ?? 'scalar'}`
    )
  );
  const extraFormatHints = (report?.format_hints ?? []).filter(
    (h) => !coveredHintKeys.has(`${h.submission_id}:${h.field}:${h.item_index ?? 'scalar'}`)
  );

  return (
    <div
      className="rounded-xl border border-[#2A3137] bg-[#0B0D0E] p-5 space-y-6"
      aria-label="Submission data quality check"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#2A3137] pb-4">
        <div>
          <h3 className="text-lg font-bold text-[#F5F7F5]">
            Data Check &amp; Spotify Verify
          </h3>
          <p className="text-xs text-[#B3BDB8]">
            Catch typos, cross-language variants, and unmatched music entries before generating questions.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onRerun}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#3D474F] bg-[#14171A] px-3 py-1.5 text-xs font-semibold text-[#F5F7F5] hover:border-[#1ED760] disabled:opacity-40"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            {loading ? 'Checking...' : 'Re-run Check'}
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close data check panel"
            className="rounded-lg border border-[#3D474F] bg-[#14171A] p-1.5 text-[#8B9690] hover:text-[#F5F7F5]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {loading && !report ? (
        <p className="py-4 text-sm text-[#B3BDB8]">
          Scanning submissions for typos and verifying Spotify matches...
        </p>
      ) : report ? (
        <>
          {/* Section 1: Possible Typos, Near-Duplicates & Cross-Language Matches */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-sm font-bold uppercase tracking-wide text-[#B3BDB8]">
                Possible Typos &amp; Near-Duplicates ({report.fuzzy_clusters.length})
              </h4>
            </div>

            {report.fuzzy_clusters.length === 0 ? (
              <div className="flex items-center gap-2 rounded-lg border border-[#1ED760]/40 bg-[#14171A] px-4 py-3 text-sm text-[#1ED760]">
                <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>
                  No typos or near-duplicates detected across contestant fields.
                </span>
              </div>
            ) : (
              <div className="space-y-3">
                {report.fuzzy_clusters.map((cluster) => {
                  const key = clusterKey(cluster);
                  const draftValue = canonicalInputs[key] ?? cluster.suggested_canonical;
                  const isBusy = busyKey === key;
                  const isCrossLang = cluster.reason.toLowerCase().includes('cross-language');

                  return (
                    <div
                      key={key}
                      className="rounded-lg border border-[#2A3137] bg-[#14171A] p-4 space-y-3"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded bg-[#1D2226] border border-[#3D474F] px-2 py-0.5 text-xs font-semibold text-[#F5B82E]">
                          {FIELD_LABELS[cluster.field] ?? cluster.field}
                        </span>
                        <span
                          className={
                            isCrossLang
                              ? 'rounded-full border border-[#1ED760]/40 bg-[#1ED760]/10 px-2 py-0.5 text-xs font-semibold text-[#1ED760]'
                              : 'text-xs text-[#8B9690]'
                          }
                        >
                          {cluster.reason}
                        </span>
                      </div>

                      <div className="flex flex-wrap gap-2">
                        {cluster.variants.map((v) => (
                          <button
                            key={v.value}
                            type="button"
                            onClick={() =>
                              setCanonicalInputs((prev) => ({ ...prev, [key]: v.value }))
                            }
                            title={`Use "${v.value}" as the unified spelling`}
                            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs transition ${
                              draftValue === v.value
                                ? 'border-[#1ED760] bg-[#1ED760]/15 text-[#F5F7F5]'
                                : 'border-[#3D474F] bg-[#0B0D0E] text-[#B3BDB8] hover:border-[#8B9690]'
                            }`}
                          >
                            <span className="font-semibold text-[#F5F7F5]">{v.value}</span>
                            <span className="tabular-nums-mono text-[#8B9690]">
                              ({v.count} · {v.nicknames.join(', ')})
                            </span>
                          </button>
                        ))}
                      </div>

                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <label htmlFor={`unify-${key}`} className="sr-only">
                          Unified spelling for {FIELD_LABELS[cluster.field] ?? cluster.field}
                        </label>
                        <input
                          id={`unify-${key}`}
                          type="text"
                          value={draftValue}
                          onChange={(e) =>
                            setCanonicalInputs((prev) => ({ ...prev, [key]: e.target.value }))
                          }
                          className="min-w-56 flex-1 rounded-lg border border-[#3D474F] bg-[#0B0D0E] px-3 py-1.5 text-sm text-[#F5F7F5] focus:border-[#1ED760] focus:outline-none"
                        />
                        <button
                          type="button"
                          disabled={isBusy || !draftValue.trim()}
                          onClick={() => onUnifyCluster(cluster, draftValue.trim())}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-[#1ED760] px-4 py-1.5 text-xs font-bold text-[#071A0D] hover:bg-[#19C255] disabled:opacity-40"
                        >
                          <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                          {isBusy ? 'Unifying...' : 'Unify'}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {extraFormatHints.length > 0 && (
              <div className="rounded-lg border border-[#F5B82E]/40 bg-[#14171A] p-4 space-y-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#F5B82E]">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>
                    Format Hints ({extraFormatHints.length} entry missing &ldquo; - Artist&rdquo;)
                  </span>
                </div>
                <ul className="divide-y divide-[#2A3137] text-xs">
                  {extraFormatHints.map((hint) => (
                    <li
                      key={`${hint.submission_id}:${hint.field}:${hint.item_index ?? 's'}`}
                      className="flex flex-wrap items-center justify-between gap-2 py-2"
                    >
                      <div className="space-x-2">
                        <span className="font-semibold text-[#F5F7F5]">{hint.nickname}</span>
                        <span className="rounded bg-[#0B0D0E] px-1.5 py-0.5 text-[#8B9690]">
                          {SPOTIFY_FIELD_LABELS[hint.field] ?? hint.field}
                        </span>
                        <span className="text-[#B3BDB8]">&ldquo;{hint.raw_value}&rdquo;</span>
                        <span className="text-[#8B9690]">{hint.hint}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => onEditSubmission(hint.submission_id)}
                        className="inline-flex items-center gap-1 rounded border border-[#3D474F] bg-[#0B0D0E] px-2.5 py-1 font-semibold text-[#F5F7F5] hover:border-[#1ED760]"
                      >
                        <Pencil className="h-3 w-3" aria-hidden="true" />
                        Edit
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          {/* Section 2: Spotify Match & Spelling Verification */}
          <div className="space-y-3 border-t border-[#2A3137] pt-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h4 className="text-sm font-bold uppercase tracking-wide text-[#B3BDB8]">
                Spotify Match &amp; Spelling Verification
              </h4>
              {report.spotify_connected && (
                <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
                  <span className="rounded-full border border-[#1ED760]/40 bg-[#1ED760]/10 px-2.5 py-0.5 text-[#1ED760]">
                    {report.matched_count} matched
                  </span>
                  <span className="rounded-full border border-[#F5B82E]/40 bg-[#F5B82E]/10 px-2.5 py-0.5 text-[#F5B82E]">
                    {report.spelling_diff_count} spelling{' '}
                    {report.spelling_diff_count === 1 ? 'fix' : 'fixes'} available
                  </span>
                  <span className="rounded-full border border-[#E84545]/40 bg-[#E84545]/10 px-2.5 py-0.5 text-[#E84545]">
                    {report.unmatched_count} unmatched
                  </span>
                </div>
              )}
            </div>

            {!report.spotify_connected ? (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#3D474F] bg-[#14171A] p-4 text-sm text-[#B3BDB8]">
                <div className="flex items-center gap-2.5">
                  <Music className="h-4 w-4 shrink-0 text-[#1ED760]" aria-hidden="true" />
                  <span>
                    Connect Spotify in the host dashboard to verify #1 Songs, Intro Songs, Top
                    Albums, #1 Artists, and Gift Songs against Spotify before generating questions.
                  </span>
                </div>
                {spotifyConfigured && (
                  <a
                    href="/api/auth/spotify/login"
                    className="rounded-lg bg-[#1ED760] px-3.5 py-1.5 text-xs font-bold text-[#071A0D] hover:bg-[#19C255]"
                  >
                    Connect Spotify
                  </a>
                )}
              </div>
            ) : (
              <>
                {spotifyProgress && (
                  <div
                    role="status"
                    aria-live="polite"
                    className="flex items-center gap-2 rounded-lg border border-[#1ED760]/40 bg-[#14171A] px-4 py-2.5 text-xs text-[#B3BDB8]"
                  >
                    <RefreshCw
                      className="h-3.5 w-3.5 shrink-0 animate-spin text-[#1ED760]"
                      aria-hidden="true"
                    />
                    <span className="tabular-nums-mono">
                      Checking Spotify ({spotifyProgress.checked} / {spotifyProgress.total}{' '}
                      submissions)...
                    </span>
                  </div>
                )}

                {spotifyError && (
                  <div
                    role="alert"
                    className="flex items-center gap-2 rounded-lg border border-[#E84545]/60 bg-[#14171A] px-4 py-2.5 text-xs text-[#F5B82E]"
                  >
                    <AlertTriangle className="h-4 w-4 shrink-0 text-[#E84545]" aria-hidden="true" />
                    <span>
                      Spotify verification stopped early ({spotifyError}). Local typo checks and
                      any Spotify matches already fetched are shown below — click Re-run Check to
                      retry.
                    </span>
                  </div>
                )}

                {report.rate_limited && (
                  <div
                    role="status"
                    className="flex items-center gap-2 rounded-lg border border-[#F5B82E] bg-[#14171A] px-4 py-2.5 text-xs text-[#F5B82E]"
                  >
                    <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>
                      Spotify rate-limited part of this check. Wait a few seconds and click Re-run
                      Check to verify any remaining unmatched items.
                    </span>
                  </div>
                )}

                {report.spotify_checks.length === 0 ? (
                  spotifyProgress || spotifyError ? null : (
                    <p className="text-sm text-[#8B9690]">
                      No song, album, or artist entries found to verify yet.
                    </p>
                  )
                ) : (
                  <>
                    <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter Spotify checks">
                      {(
                        [
                          ['all', `All (${report.spotify_checks.length})`],
                          ['attention', `Needs attention (${attentionCount})`],
                          ['spelling_diff', `Spelling fixes (${report.spelling_diff_count})`],
                          ['unmatched', `Unmatched (${report.unmatched_count})`],
                          ['matched', `Matched (${report.matched_count})`],
                        ] as const
                      ).map(([id, label]) => (
                        <button
                          key={id}
                          type="button"
                          onClick={() => setFilter(id)}
                          aria-pressed={filter === id}
                          className={`rounded-full border px-3 py-1 text-xs font-semibold transition ${
                            filter === id
                              ? 'border-[#1ED760] bg-[#1ED760]/15 text-[#F5F7F5]'
                              : 'border-[#2A3137] bg-[#14171A] text-[#B3BDB8] hover:border-[#3D474F]'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>

                    {filteredChecks.length === 0 ? (
                      <div className="flex items-center gap-2 rounded-lg border border-[#1ED760]/40 bg-[#14171A] px-4 py-3 text-sm text-[#1ED760]">
                        <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>
                          {filter === 'attention'
                            ? 'Everything checked matched Spotify cleanly!'
                            : 'No entries match this filter.'}
                        </span>
                      </div>
                    ) : (
                      <div className="overflow-x-auto rounded-lg border border-[#2A3137] bg-[#14171A]">
                        <table className="w-full text-left text-xs lg:table-fixed">
                          <thead className="border-b border-[#2A3137] text-[#8B9690]">
                            <tr>
                              <th className="px-3 py-2 lg:w-[13%]">Player</th>
                              <th className="px-3 py-2 lg:w-[12%]">Field</th>
                              <th className="px-3 py-2 lg:w-[21%]">Entered</th>
                              <th className="px-3 py-2 lg:w-[32%]">Spotify Match</th>
                              <th className="px-3 py-2 text-right whitespace-nowrap lg:w-[22%]">
                                Action
                              </th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#2A3137]">
                            {filteredChecks.map((item) => {
                              const key = spotifyItemKey(item);
                              const isBusy = busyKey === key;
                              return (
                                <tr key={key} className="hover:bg-[#1D2226]/50">
                                  <td className="px-3 py-2.5 font-semibold text-[#F5F7F5] break-words">
                                    {item.nickname}
                                  </td>
                                  <td className="px-3 py-2.5">
                                    <span className="inline-block whitespace-nowrap rounded bg-[#0B0D0E] border border-[#2A3137] px-2 py-0.5 text-[#B3BDB8]">
                                      {SPOTIFY_FIELD_LABELS[item.field] ?? item.field}
                                    </span>
                                  </td>
                                  <td className="max-w-[14rem] px-3 py-2.5 text-[#F5F7F5] break-words">
                                    {item.raw_value}
                                  </td>
                                  <td className="max-w-[18rem] px-3 py-2.5">
                                    {item.matched_track ? (
                                      <div className="flex min-w-0 items-center gap-2">
                                        {item.matched_track.album_image_url ? (
                                          <img
                                            src={item.matched_track.album_image_url}
                                            alt=""
                                            className="h-7 w-7 shrink-0 rounded object-cover"
                                          />
                                        ) : (
                                          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded bg-[#0B0D0E] text-[#8B9690]">
                                            <Music className="h-3.5 w-3.5" aria-hidden="true" />
                                          </div>
                                        )}
                                        <div className="min-w-0 flex-1">
                                          <p className="break-words font-semibold text-[#F5F7F5]">
                                            {item.field === 'top_album' &&
                                            item.matched_track.album_name
                                              ? item.matched_track.album_name
                                              : item.matched_track.name}{' '}
                                            <span className="font-normal text-[#B3BDB8]">
                                              — {item.matched_track.artist}
                                            </span>
                                          </p>
                                          {item.status === 'matched' && (
                                            <span className="text-[11px] text-[#1ED760]">
                                              Exact match
                                            </span>
                                          )}
                                        </div>
                                      </div>
                                    ) : (
                                      <span className="inline-flex items-center gap-1 rounded bg-[#F5B82E]/15 border border-[#F5B82E]/50 px-2 py-0.5 font-semibold text-[#F5B82E]">
                                        <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                                        Unmatched
                                      </span>
                                    )}
                                  </td>
                                  <td className="px-3 py-2.5 text-right align-middle">
                                    {item.status === 'spelling_diff' && item.suggested_value ? (
                                      <div className="inline-flex max-w-full flex-col items-end gap-1">
                                        <button
                                          type="button"
                                          disabled={isBusy}
                                          onClick={() => onApplySpotifySpelling(item)}
                                          title={`Replace with "${item.suggested_value}"`}
                                          className="inline-flex whitespace-nowrap items-center gap-1.5 rounded-lg bg-[#1ED760] px-2.5 py-1.5 text-xs font-bold text-[#071A0D] hover:bg-[#19C255] disabled:opacity-40"
                                        >
                                          {isBusy ? 'Applying...' : 'Use Spotify spelling'}
                                        </button>
                                        <span
                                          title={item.suggested_value}
                                          className="max-w-44 truncate text-[11px] text-[#8B9690]"
                                        >
                                          &rarr; {item.suggested_value}
                                        </span>
                                      </div>
                                    ) : item.status === 'unmatched' ? (
                                      <button
                                        type="button"
                                        onClick={() => onEditSubmission(item.submission_id)}
                                        className="inline-flex whitespace-nowrap items-center gap-1 rounded-lg border border-[#3D474F] bg-[#0B0D0E] px-2.5 py-1.5 text-xs font-semibold text-[#F5F7F5] hover:border-[#F5B82E]"
                                      >
                                        <Pencil className="h-3 w-3" aria-hidden="true" />
                                        Edit submission
                                      </button>
                                    ) : (
                                      <span className="inline-flex whitespace-nowrap items-center gap-1 text-[#1ED760]">
                                        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                                        OK
                                      </span>
                                    )}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </>
                )}
              </>
            )}
          </div>
        </>
      ) : null}
    </div>
  );
}
