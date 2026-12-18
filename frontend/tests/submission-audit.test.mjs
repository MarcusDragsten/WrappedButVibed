import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  mergeSpotifyAuditBatch,
  runBatchedSubmissionAudit,
} from '../src/utils/submissionAudit.ts';

function makeReport(overrides = {}) {
  return {
    spotify_connected: true,
    rate_limited: false,
    fuzzy_clusters: [],
    format_hints: [],
    spotify_checks: [],
    matched_count: 0,
    spelling_diff_count: 0,
    unmatched_count: 0,
    ...overrides,
  };
}

function makeCheck(submissionId, status = 'matched') {
  return {
    submission_id: submissionId,
    nickname: `Player ${submissionId}`,
    field: 'top_songs',
    item_index: 0,
    raw_value: `Song ${submissionId}`,
    status,
    matched_track:
      status === 'unmatched'
        ? null
        : { uri: `spotify:track:${submissionId}`, name: `Song ${submissionId}`, artist: 'Artist' },
    suggested_value: status === 'spelling_diff' ? `Song ${submissionId} - Artist` : null,
  };
}

test('QuizStudioPage wires Check Data button and SubmissionAuditPanel', () => {
  const src = readFileSync(new URL('../src/pages/QuizStudioPage.tsx', import.meta.url), 'utf8');
  assert.match(src, /SubmissionAuditPanel/);
  assert.match(src, /api\.auditSubmissions/);
  assert.match(src, /api\.unifySubmissions/);
  assert.match(src, /runBatchedSubmissionAudit/);
  assert.match(src, /Check Data & Spotify/);
  assert.match(src, /handleEditSubmissionFromAudit/);
});

test('QuizStudioPage separates submission management header from labeled quiz generation strip', () => {
  const src = readFileSync(new URL('../src/pages/QuizStudioPage.tsx', import.meta.url), 'utf8');
  const purgeIdx = src.indexOf('Purge Data');
  const genStripIdx = src.indexOf('aria-label="Quiz generation controls"');
  const generateIdx = src.indexOf('Generate Quiz');
  assert.ok(purgeIdx > 0 && genStripIdx > purgeIdx && generateIdx > genStripIdx);

  assert.match(src, /htmlFor="gen-question-mix"/);
  assert.match(src, /htmlFor="gen-max-questions"/);
  assert.match(src, /aria-expanded=\{playlistOverrideOpen\}/);
  assert.match(src, /aria-controls="gen-playlist-override"/);
  assert.match(src, /Auto-match via Spotify catalog \(default\)/);
  assert.doesNotMatch(src, /No playlist track matching/);

  assert.match(src, /aria-label="Explain question mix modes"/);
  assert.match(src, /aria-expanded=\{mixInfoOpen\}/);
  assert.match(src, /aria-controls="gen-question-mix-info"/);
  assert.match(src, /id="gen-question-mix-info"/);
  assert.match(src, /QUESTION_MIX_DESCRIPTIONS\[opt\.value\]/);
  assert.match(src, /e\.key === 'Escape'/);
  assert.match(src, /document\.addEventListener\('pointerdown'/);

  const modelsSrc = readFileSync(new URL('../src/types/models.ts', import.meta.url), 'utf8');
  assert.match(modelsSrc, /QUESTION_MIX_DESCRIPTIONS:\s*Record<QuestionMix,\s*string>/);
  assert.match(modelsSrc, /all_music:/);
  assert.match(modelsSrc, /music_heavy:/);
  assert.match(modelsSrc, /balanced:/);
});

test('SubmissionAuditPanel exposes fuzzy unify, Spotify verify filters, progress, and 1-click spelling fix', () => {
  const src = readFileSync(
    new URL('../src/components/SubmissionAuditPanel.tsx', import.meta.url),
    'utf8'
  );
  assert.match(src, /Possible Typos &amp; Near-Duplicates/);
  assert.match(src, /Spotify Match &amp; Spelling Verification/);
  assert.match(src, /Checking Spotify \(/);
  assert.match(src, /Spotify verification stopped early/);
  assert.match(src, /Use Spotify spelling/);
  assert.match(src, /Edit submission/);
  assert.match(src, /No typos or near-duplicates detected/);
  assert.match(src, /top_podcast:\s*'Top Podcast'/);
  assert.match(src, /year_as_book:\s*'Your Year as a Book'/);
  assert.match(src, /lg:table-fixed/);
  assert.match(src, /whitespace-nowrap[^>]*>\s*\{isBusy \? 'Applying\.\.\.' : 'Use Spotify spelling'\}/);
});

test('runBatchedSubmissionAudit runs local check first, then batches Spotify checks and merges counts', async () => {
  const calls = [];
  const progressEvents = [];
  let report = null;

  const submissionIds = Array.from({ length: 12 }, (_, i) => `s${i + 1}`);
  const localCluster = {
    field: 'top_artists',
    suggested_canonical: 'Kendrick Lamar',
    variants: [],
    reason: 'Possible typo / near-duplicate',
  };

  await runBatchedSubmissionAudit({
    submissionIds,
    runAudit: async (req) => {
      calls.push(req);
      if (!req.verifySpotify) {
        return makeReport({ fuzzy_clusters: [localCluster] });
      }
      const checks = (req.submissionIds ?? []).map((id, idx) =>
        makeCheck(id, idx === 0 ? 'spelling_diff' : 'matched')
      );
      return makeReport({
        spotify_checks: checks,
        matched_count: checks.filter((c) => c.status === 'matched').length,
        spelling_diff_count: checks.filter((c) => c.status === 'spelling_diff').length,
      });
    },
    onLocalReport: (local) => {
      report = local;
    },
    onSpotifyBatch: (batch) => {
      report = mergeSpotifyAuditBatch(report, batch);
    },
    onProgress: (p) => progressEvents.push(p),
  });

  assert.equal(calls.length, 4);
  assert.deepEqual(calls[0], { verifySpotify: false });
  assert.deepEqual(calls[1].submissionIds, ['s1', 's2', 's3', 's4', 's5']);
  assert.deepEqual(calls[2].submissionIds, ['s6', 's7', 's8', 's9', 's10']);
  assert.deepEqual(calls[3].submissionIds, ['s11', 's12']);

  assert.deepEqual(progressEvents, [
    { checked: 0, total: 12 },
    { checked: 5, total: 12 },
    { checked: 10, total: 12 },
    { checked: 12, total: 12 },
    null,
  ]);
  assert.equal(report.fuzzy_clusters.length, 1);
  assert.equal(report.spotify_checks.length, 12);
  assert.equal(report.spelling_diff_count, 3);
  assert.equal(report.matched_count, 9);
});

test('runBatchedSubmissionAudit preserves local and prior batch results when a Spotify batch errors', async () => {
  const localCluster = {
    field: 'listening_place',
    suggested_canonical: 'The back of a scooter at 12:51am',
    variants: [],
    reason: 'Cross-language match (Norwegian / English)',
  };
  let report = null;
  let spotifyError = null;
  let batchCount = 0;

  await runBatchedSubmissionAudit({
    submissionIds: ['s1', 's2', 's3', 's4', 's5', 's6', 's7'],
    runAudit: async (req) => {
      if (!req.verifySpotify) {
        return makeReport({ fuzzy_clusters: [localCluster] });
      }
      batchCount += 1;
      if (batchCount === 1) {
        return makeReport({
          spotify_checks: [makeCheck('s1', 'matched'), makeCheck('s2', 'unmatched')],
          matched_count: 1,
          unmatched_count: 1,
        });
      }
      throw new Error('Request failed (502)');
    },
    onLocalReport: (local) => {
      report = local;
    },
    onSpotifyBatch: (batch) => {
      report = mergeSpotifyAuditBatch(report, batch);
    },
    onSpotifyError: (msg) => {
      spotifyError = msg;
    },
  });

  assert.equal(spotifyError, 'Request failed (502)');
  assert.equal(report.fuzzy_clusters.length, 1);
  assert.equal(report.spotify_checks.length, 2);
  assert.equal(report.matched_count, 1);
  assert.equal(report.unmatched_count, 1);
});

test('runBatchedSubmissionAudit stops early on rate_limited and on cancellation', async () => {
  let batchCalls = 0;
  let report = null;

  await runBatchedSubmissionAudit({
    submissionIds: ['s1', 's2', 's3', 's4', 's5', 's6', 's7'],
    runAudit: async (req) => {
      if (!req.verifySpotify) return makeReport();
      batchCalls += 1;
      return makeReport({ rate_limited: true, spotify_checks: [makeCheck('s1', 'unmatched')] });
    },
    onLocalReport: (local) => {
      report = local;
    },
    onSpotifyBatch: (batch) => {
      report = mergeSpotifyAuditBatch(report, batch);
    },
  });
  assert.equal(batchCalls, 1);
  assert.equal(report.rate_limited, true);

  let cancelled = false;
  let appliedBatches = 0;
  await runBatchedSubmissionAudit({
    submissionIds: ['s1', 's2', 's3', 's4', 's5', 's6'],
    isCancelled: () => cancelled,
    runAudit: async (req) => {
      if (!req.verifySpotify) return makeReport();
      cancelled = true;
      return makeReport({ spotify_checks: [makeCheck('s1', 'matched')] });
    },
    onLocalReport: () => {},
    onSpotifyBatch: () => {
      appliedBatches += 1;
    },
  });
  assert.equal(appliedBatches, 0);
});
