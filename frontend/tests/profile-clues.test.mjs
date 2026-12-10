import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  computeUnlockedClueStage,
  getClueStageLabel,
  getUnlockedClues,
} from '../src/utils/profileClues.ts';

const SAMPLE_CLUES = [
  { label: 'Listening Age', value: '27 yrs', stage: 1 },
  { label: 'Sound Status', value: 'Married', stage: 1 },
  { label: 'Top Genre', value: 'Synthpop', stage: 2 },
  { label: 'Listening Place', value: 'Oslo', stage: 2 },
  { label: 'Year as a Book', value: 'Neon Nights', stage: 3 },
];

test('progressive clue stage advances cleanly at 0%, 33%, and 66% elapsed time', () => {
  const start = 1_000_000;
  const timerSeconds = 30;

  assert.equal(
    computeUnlockedClueStage({
      phase: 'QUESTION_ACTIVE',
      timerEnabled: true,
      timerSeconds,
      startedAtMs: start,
      nowMs: start,
    }),
    1
  );
  assert.equal(
    computeUnlockedClueStage({
      phase: 'QUESTION_ACTIVE',
      timerEnabled: true,
      timerSeconds,
      startedAtMs: start,
      nowMs: start + 9_999,
    }),
    1
  );
  assert.equal(
    computeUnlockedClueStage({
      phase: 'QUESTION_ACTIVE',
      timerEnabled: true,
      timerSeconds,
      startedAtMs: start,
      nowMs: start + 10_000,
    }),
    2
  );
  assert.equal(
    computeUnlockedClueStage({
      phase: 'QUESTION_ACTIVE',
      timerEnabled: true,
      timerSeconds,
      startedAtMs: start,
      nowMs: start + 19_999,
    }),
    2
  );
  assert.equal(
    computeUnlockedClueStage({
      phase: 'QUESTION_ACTIVE',
      timerEnabled: true,
      timerSeconds,
      startedAtMs: start,
      nowMs: start + 20_000,
    }),
    3
  );
  assert.equal(
    computeUnlockedClueStage({
      phase: 'QUESTION_ACTIVE',
      timerEnabled: true,
      timerSeconds,
      startedAtMs: start,
      nowMs: start + 45_000,
    }),
    3
  );
});

test('manual stage controls clue drops when timer is disabled and reveal always unlocks stage 3', () => {
  const start = 1_000_000;

  assert.equal(
    computeUnlockedClueStage({
      phase: 'QUESTION_ACTIVE',
      timerEnabled: false,
      timerSeconds: 30,
      startedAtMs: start,
      nowMs: start + 29_000,
      manualStage: 1,
    }),
    1
  );
  assert.equal(
    computeUnlockedClueStage({
      phase: 'QUESTION_ACTIVE',
      timerEnabled: false,
      timerSeconds: 30,
      startedAtMs: start,
      nowMs: start + 29_000,
      manualStage: 2,
    }),
    2
  );
  assert.equal(
    computeUnlockedClueStage({
      phase: 'QUESTION_ACTIVE',
      timerEnabled: false,
      timerSeconds: 30,
      startedAtMs: start,
      nowMs: start,
      manualStage: 5,
    }),
    3
  );
  assert.equal(
    computeUnlockedClueStage({
      phase: 'QUESTION_REVEAL',
      timerEnabled: false,
      timerSeconds: 30,
      startedAtMs: start,
      nowMs: start,
      manualStage: 1,
    }),
    3
  );
});

test('getUnlockedClues filters progressive clues by stage and labels each stage', () => {
  assert.equal(getUnlockedClues(SAMPLE_CLUES, 1).length, 2);
  assert.equal(getUnlockedClues(SAMPLE_CLUES, 2).length, 4);
  assert.equal(getUnlockedClues(SAMPLE_CLUES, 3).length, 5);
  assert.match(getClueStageLabel(1), /Hard/);
  assert.match(getClueStageLabel(2), /Medium/);
  assert.match(getClueStageLabel(3), /Easy/);
});

test('HostGamePage, PlayerPage, and QuizStudioPage wire Mystery Profile Boss Rounds', () => {
  const hostSrc = readFileSync(new URL('../src/pages/HostGamePage.tsx', import.meta.url), 'utf8');
  const playerSrc = readFileSync(new URL('../src/pages/PlayerPage.tsx', import.meta.url), 'utf8');
  const studioSrc = readFileSync(new URL('../src/pages/QuizStudioPage.tsx', import.meta.url), 'utf8');

  assert.match(hostSrc, /MysteryProfileCard/);
  assert.match(hostSrc, /type: 'reveal_next_clue'/);
  assert.match(hostSrc, /computeUnlockedClueStage/);

  assert.match(playerSrc, /computeUnlockedClueStage/);
  assert.match(playerSrc, /getUnlockedClues/);
  assert.match(playerSrc, /BOSS ROUND/);

  assert.match(studioSrc, /points_multiplier/);
  assert.match(studioSrc, /profile_dossier/);
  assert.match(studioSrc, /2× Boss Round Points/);
});
