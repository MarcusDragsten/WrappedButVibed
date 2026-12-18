import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  filterCopyableSubmissions,
  formatCopySubmissionsNotice,
  normalizeNickname,
} from '../src/utils/copySubmissions.ts';

test('normalizeNickname trims and lowercases nicknames for duplicate detection', () => {
  assert.equal(normalizeNickname('  Astrid  '), 'astrid');
  assert.equal(normalizeNickname('HENRIK'), 'henrik');
});

test('filterCopyableSubmissions matches nickname, #1 song, or #1 artist', () => {
  const subs = [
    {
      id: '1',
      quiz_id: 'q1',
      submitted_at: '2026-01-01T00:00:00Z',
      nickname: 'Astrid',
      top_songs: ['Midnight City - M83'],
      top_artists: ['M83'],
      top_genres: [],
    },
    {
      id: '2',
      quiz_id: 'q1',
      submitted_at: '2026-01-01T00:00:00Z',
      nickname: 'Henrik',
      top_songs: ['Bohemian Rhapsody - Queen'],
      top_artists: ['Queen'],
      top_genres: [],
    },
  ];

  assert.equal(filterCopyableSubmissions(subs, '').length, 2);
  assert.deepEqual(
    filterCopyableSubmissions(subs, 'astr').map((s) => s.id),
    ['1']
  );
  assert.deepEqual(
    filterCopyableSubmissions(subs, 'bohemian').map((s) => s.id),
    ['2']
  );
  assert.deepEqual(
    filterCopyableSubmissions(subs, 'm83').map((s) => s.id),
    ['1']
  );
  assert.deepEqual(filterCopyableSubmissions(subs, 'nonexistent'), []);
});

test('formatCopySubmissionsNotice summarizes copied, replaced, and skipped counts clearly', () => {
  assert.equal(
    formatCopySubmissionsNotice({
      copied_count: 2,
      updated_count: 0,
      skipped_count: 0,
      skipped_nicknames: [],
      submissions: [],
    }),
    'Copied 2 submissions.'
  );

  assert.equal(
    formatCopySubmissionsNotice({
      copied_count: 1,
      updated_count: 0,
      skipped_count: 1,
      skipped_nicknames: ['Astrid'],
      submissions: [],
    }),
    'Copied 1 submission, skipped 1 existing (Astrid).'
  );

  assert.equal(
    formatCopySubmissionsNotice(
      {
        copied_count: 0,
        updated_count: 1,
        skipped_count: 0,
        skipped_nicknames: [],
        submissions: [],
      },
      'Quiz 2'
    ),
    'Replaced 1 existing submission into "Quiz 2".'
  );

  assert.equal(
    formatCopySubmissionsNotice(
      {
        copied_count: 0,
        updated_count: 0,
        skipped_count: 2,
        skipped_nicknames: ['Astrid', 'Henrik'],
        submissions: [],
      },
      'Quiz 2'
    ),
    'Skipped 2 existing submissions into "Quiz 2" (Astrid, Henrik).'
  );
});

test('CopySubmissionsModal and QuizStudioPage implement accessible copy flows', () => {
  const modalSrc = readFileSync(
    new URL('../src/components/CopySubmissionsModal.tsx', import.meta.url),
    'utf8'
  );
  assert.match(modalSrc, /role="dialog"/);
  assert.match(modalSrc, /aria-modal="true"/);
  assert.match(modalSrc, /e\.key === 'Escape'/);
  assert.match(modalSrc, /Already in this quiz/);
  assert.match(modalSrc, /Skip existing/);
  assert.match(modalSrc, /Replace existing/);

  const studioSrc = readFileSync(
    new URL('../src/pages/QuizStudioPage.tsx', import.meta.url),
    'utf8'
  );
  assert.match(studioSrc, /Copy from Another Quiz/);
  assert.match(studioSrc, /<CopySubmissionsModal/);
  assert.match(studioSrc, /otherQuizzes=\{otherQuizzes\}/);

  const panelSrc = readFileSync(
    new URL('../src/components/SubmissionDetailsPanel.tsx', import.meta.url),
    'utf8'
  );
  assert.match(panelSrc, /Copy to Another Quiz/);
  assert.match(panelSrc, /api\.copySubmissions\(destQuizId/);
});
