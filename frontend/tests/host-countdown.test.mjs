import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  getIntroCountdownButtonLabel,
  getIntroCountdownDisplay,
  INTRO_COUNTDOWN_START,
  isIntroAdvanceBlocked,
  isIntroCountdownActive,
  shouldScheduleIntroCountdownTimer,
  stepIntroCountdown,
} from '../src/utils/hostCountdown.ts';

test('countdown transitions 3 -> 2 -> 1 -> 0 (GO!) and never resets to null before phase change', () => {
  let countdown = INTRO_COUNTDOWN_START;
  assert.equal(countdown, 3);
  assert.equal(getIntroCountdownDisplay(countdown), '3');
  assert.equal(getIntroCountdownButtonLabel(countdown), 'Starting in 3...');
  assert.equal(shouldScheduleIntroCountdownTimer('QUESTION_INTRO', countdown), true);

  const step2 = stepIntroCountdown(countdown);
  assert.deepEqual(step2, { nextCountdown: 2, shouldAdvance: false });
  countdown = step2.nextCountdown;
  assert.equal(getIntroCountdownDisplay(countdown), '2');
  assert.equal(getIntroCountdownButtonLabel(countdown), 'Starting in 2...');
  assert.equal(shouldScheduleIntroCountdownTimer('QUESTION_INTRO', countdown), true);

  const step1 = stepIntroCountdown(countdown);
  assert.deepEqual(step1, { nextCountdown: 1, shouldAdvance: false });
  countdown = step1.nextCountdown;
  assert.equal(getIntroCountdownDisplay(countdown), '1');
  assert.equal(getIntroCountdownButtonLabel(countdown), 'Starting in 1...');
  assert.equal(shouldScheduleIntroCountdownTimer('QUESTION_INTRO', countdown), true);

  const step0 = stepIntroCountdown(countdown);
  assert.deepEqual(step0, { nextCountdown: 0, shouldAdvance: true });
  countdown = step0.nextCountdown;

  // During the WebSocket round-trip while still in QUESTION_INTRO:
  // countdown card stays mounted ("GO!"), button stays disabled ("Opening..."), and no new timer is scheduled.
  assert.equal(isIntroCountdownActive('QUESTION_INTRO', countdown), true);
  assert.equal(getIntroCountdownDisplay(countdown), 'GO!');
  assert.equal(getIntroCountdownButtonLabel(countdown), 'Opening...');
  assert.equal(shouldScheduleIntroCountdownTimer('QUESTION_INTRO', countdown), false);
  assert.deepEqual(stepIntroCountdown(countdown), { nextCountdown: 0, shouldAdvance: false });
});

test('advance inputs stay blocked throughout countdown and waiting state, then clear on phase change', () => {
  assert.equal(isIntroAdvanceBlocked('QUESTION_INTRO', null, false), false);
  assert.equal(isIntroAdvanceBlocked('QUESTION_INTRO', 3, false), true);
  assert.equal(isIntroAdvanceBlocked('QUESTION_INTRO', 1, false), true);
  assert.equal(isIntroAdvanceBlocked('QUESTION_INTRO', 0, true), true);
  assert.equal(isIntroAdvanceBlocked('QUESTION_INTRO', 0, false), true);
  assert.equal(isIntroAdvanceBlocked('QUESTION_INTRO', null, true), true);

  // As soon as the server replies with QUESTION_ACTIVE, countdown UI and intro blocking deactivate.
  assert.equal(isIntroCountdownActive('QUESTION_ACTIVE', 0), false);
  assert.equal(shouldScheduleIntroCountdownTimer('QUESTION_ACTIVE', 1), false);
  assert.equal(isIntroAdvanceBlocked('QUESTION_ACTIVE', 0, true), false);
});

test('HostGamePage wires countdown holding state and WebSocket drop/readyState resets', () => {
  const src = readFileSync(new URL('../src/pages/HostGamePage.tsx', import.meta.url), 'utf8');

  assert.match(src, /stepIntroCountdown\(startCountdown\)/);
  assert.match(src, /shouldScheduleIntroCountdownTimer\(state\.phase, startCountdown\)/);
  assert.match(src, /getIntroCountdownDisplay\(startCountdown\)/);
  assert.match(src, /getIntroCountdownButtonLabel\(startCountdown\)/);
  assert.match(src, /ws\.readyState !== WebSocket\.OPEN/);
  assert.match(src, /ws\.onerror = \(\) => \{\s*resetStartCountdown\(\);/);
  assert.match(src, /ws\.onclose = \(ev\) => \{\s*resetStartCountdown\(\);/);
});
