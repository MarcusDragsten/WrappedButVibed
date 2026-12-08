import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

test('QuizStudioPage wires Check Data button and SubmissionAuditPanel', () => {
  const src = readFileSync(new URL('../src/pages/QuizStudioPage.tsx', import.meta.url), 'utf8');
  assert.match(src, /SubmissionAuditPanel/);
  assert.match(src, /api\.auditSubmissions/);
  assert.match(src, /api\.unifySubmissions/);
  assert.match(src, /Check Data & Spotify/);
  assert.match(src, /handleEditSubmissionFromAudit/);
});

test('SubmissionAuditPanel exposes fuzzy unify, Spotify verify filters, and 1-click spelling fix', () => {
  const src = readFileSync(
    new URL('../src/components/SubmissionAuditPanel.tsx', import.meta.url),
    'utf8'
  );
  assert.match(src, /Possible Typos &amp; Near-Duplicates/);
  assert.match(src, /Spotify Match &amp; Spelling Verification/);
  assert.match(src, /Use Spotify spelling/);
  assert.match(src, /Edit submission/);
  assert.match(src, /No typos or near-duplicates detected/);
  assert.match(src, /top_podcast:\s*'Top Podcast'/);
  assert.match(src, /year_as_book:\s*'Your Year as a Book'/);
});
