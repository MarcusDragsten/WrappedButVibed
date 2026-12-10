import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { isConfirmPhraseMatched } from '../src/utils/confirmDialog.ts';

test('isConfirmPhraseMatched requires typed confirmation only when confirmPhrase is set', () => {
  assert.equal(isConfirmPhraseMatched('', undefined), true);
  assert.equal(isConfirmPhraseMatched('anything', ''), true);

  assert.equal(isConfirmPhraseMatched('', 'PURGE'), false);
  assert.equal(isConfirmPhraseMatched('PURG', 'PURGE'), false);
  assert.equal(isConfirmPhraseMatched('DELETE', 'PURGE'), false);
  assert.equal(isConfirmPhraseMatched('PURGE', 'PURGE'), true);
  assert.equal(isConfirmPhraseMatched('  purge  ', 'PURGE'), true);

  assert.equal(isConfirmPhraseMatched('', 'DELETE'), false);
  assert.equal(isConfirmPhraseMatched('delete', 'DELETE'), true);
  assert.equal(isConfirmPhraseMatched(' DELETE ', 'DELETE'), true);
});

test('ConfirmDialog implements accessible modal semantics and typed confirmation gating', () => {
  const src = readFileSync(new URL('../src/components/ConfirmDialog.tsx', import.meta.url), 'utf8');
  assert.match(src, /role="dialog"/);
  assert.match(src, /aria-modal="true"/);
  assert.match(src, /aria-labelledby=\{titleId\}/);
  assert.match(src, /aria-describedby=\{descId\}/);
  assert.match(src, /e\.key === 'Escape'/);
  assert.match(src, /e\.target === e\.currentTarget/);
  assert.match(src, /isConfirmPhraseMatched\(typed, confirmPhrase\)/);
  assert.match(src, /disabled=\{!canConfirm \|\| busy\}/);
});

test('HostDashboardPage gates Delete Quiz behind a typed DELETE confirmation modal', () => {
  const src = readFileSync(
    new URL('../src/pages/HostDashboardPage.tsx', import.meta.url),
    'utf8'
  );
  assert.match(src, /<ConfirmDialog/);
  assert.match(src, /confirmPhrase="DELETE"/);
  assert.match(src, /Delete "\$\{quizToDelete\.title\}\"\?/);
  assert.match(src, /onClick=\{\(\) => setQuizToDelete\(q\)\}/);
});

test('QuizStudioPage gates Purge Data, Delete Submission, and Delete Question behind ConfirmDialog', () => {
  const src = readFileSync(new URL('../src/pages/QuizStudioPage.tsx', import.meta.url), 'utf8');
  assert.match(src, /<ConfirmDialog/);
  assert.match(src, /kind: 'purge'/);
  assert.match(src, /confirmPhrase=\{pendingAction\?\.kind === 'purge' \? 'PURGE' : undefined\}/);
  assert.match(src, /Purge all \$\{submissions\.length\}/);
  assert.match(src, /kind: 'delete_submission'/);
  assert.match(src, /Remove \$\{pendingAction\.submission\.nickname\}'s submission\?/);
  assert.match(src, /kind: 'delete_question'/);
  assert.match(src, /Delete this question\?/);
});
