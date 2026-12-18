import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  QUIZ_STUDIO_TOUR_STEPS,
  TOUR_STORAGE_KEY,
  computeCoachmarkPosition,
  computeSpotlightBox,
  createInitialTourState,
  createQuizStudioTourDemo,
  exitTour,
  getCurrentTourStep,
  goToTourStep,
  hasSeenQuizStudioTour,
  markQuizStudioTourSeen,
  nextTourStep,
  prevTourStep,
  shouldAutoStartQuizStudioTour,
  startTour,
} from '../src/utils/quizStudioTour.ts';

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem(key) {
      return map.has(key) ? map.get(key) : null;
    },
    setItem(key, value) {
      map.set(key, String(value));
    },
  };
}

test('QUIZ_STUDIO_TOUR_STEPS maps the 5 workflow steps to the right tabs in order', () => {
  assert.equal(QUIZ_STUDIO_TOUR_STEPS.length, 5);
  assert.deepEqual(
    QUIZ_STUDIO_TOUR_STEPS.map((s) => [s.id, s.tab]),
    [
      ['intake', 'data'],
      ['validate', 'data'],
      ['generate', 'data'],
      ['questions', 'questions'],
      ['scoring', 'scoring'],
    ]
  );
});

test('tour state transitions advance, rewind, jump, complete, and restore pre-tour tab', () => {
  const initial = createInitialTourState();
  assert.equal(initial.active, false);
  assert.equal(getCurrentTourStep(initial), null);

  let state = startTour('scoring');
  assert.equal(state.active, true);
  assert.equal(state.stepIndex, 0);
  assert.equal(state.returnTab, 'scoring');
  assert.equal(getCurrentTourStep(state)?.id, 'intake');

  // Rewinding at step 0 is a no-op.
  assert.deepEqual(prevTourStep(state), state);

  // Advance through steps 1 -> 5.
  for (let i = 1; i < QUIZ_STUDIO_TOUR_STEPS.length; i += 1) {
    const res = nextTourStep(state);
    assert.equal(res.completed, false);
    assert.equal(res.state.active, true);
    assert.equal(res.state.stepIndex, i);
    state = res.state;
  }

  // Final step completes and closes while preserving returnTab.
  const finished = nextTourStep(state);
  assert.equal(finished.completed, true);
  assert.equal(finished.state.active, false);
  assert.equal(finished.state.returnTab, 'scoring');

  // Jump clamps to valid step bounds and exit restores returnTab.
  const jumpedHigh = goToTourStep(startTour('questions'), 99);
  assert.equal(jumpedHigh.stepIndex, QUIZ_STUDIO_TOUR_STEPS.length - 1);
  const jumpedLow = goToTourStep(jumpedHigh, -5);
  assert.equal(jumpedLow.stepIndex, 0);

  const exited = exitTour(jumpedHigh);
  assert.equal(exited.state.active, false);
  assert.equal(exited.restoreTab, 'questions');
});

test('localStorage persistence auto-starts once and falls back safely on missing or throwing storage', () => {
  const store = createMemoryStorage();
  assert.equal(hasSeenQuizStudioTour(store), false);
  assert.equal(shouldAutoStartQuizStudioTour(store), true);

  markQuizStudioTourSeen(store);
  assert.equal(store.getItem(TOUR_STORAGE_KEY), 'done');
  assert.equal(hasSeenQuizStudioTour(store), true);
  assert.equal(shouldAutoStartQuizStudioTour(store), false);

  // Null and throwing storage backends must never crash.
  assert.equal(hasSeenQuizStudioTour(null), false);
  assert.doesNotThrow(() => markQuizStudioTourSeen(null));

  const throwingStorage = {
    getItem() {
      throw new Error('SecurityError');
    },
    setItem() {
      throw new Error('QuotaExceededError');
    },
  };
  assert.equal(hasSeenQuizStudioTour(throwingStorage), false);
  assert.equal(shouldAutoStartQuizStudioTour(throwingStorage), true);
  assert.doesNotThrow(() => markQuizStudioTourSeen(throwingStorage));
});

test('createQuizStudioTourDemo returns isolated, realistic sample data covering all contestants', () => {
  const demoA = createQuizStudioTourDemo('quiz-123');
  const demoB = createQuizStudioTourDemo('quiz-123');

  assert.equal(demoA.submissions.length, 5);
  assert.equal(demoA.questions.length, 5);

  const nicknames = new Set(demoA.submissions.map((s) => s.nickname));
  const featured = new Set(demoA.questions.map((q) => q.subject_nickname));
  assert.deepEqual(featured, nicknames);

  // Includes diverse categories including a 2x Boss Mystery Profile and numeric guess.
  const categories = new Set(demoA.questions.map((q) => q.category));
  assert.ok(categories.has('top_song_mystery'));
  assert.ok(categories.has('top_artist'));
  assert.ok(categories.has('minutes_and_age'));
  assert.ok(categories.has('mystery_profile'));

  // Includes a capitalization variant to demonstrate Step 2 validation context.
  const topArtists = demoA.submissions.map((s) => s.top_artists[0]);
  assert.ok(topArtists.includes('Sabrina Carpenter'));
  assert.ok(topArtists.includes('sabrina carpenter'));

  // Fresh objects per call ensure local mutation cannot bleed across invocations.
  demoA.submissions[0].nickname = 'Mutated';
  demoA.questions[0].prompt = 'Mutated';
  assert.notEqual(demoB.submissions[0].nickname, 'Mutated');
  assert.notEqual(demoB.questions[0].prompt, 'Mutated');
});

test('computeSpotlightBox and computeCoachmarkPosition keep overlay inside viewport bounds', () => {
  const desktop = { width: 1280, height: 800 };
  const card = { width: 392, height: 248 };

  // Spotlight clamps safely near screen edges.
  const edgeSpot = computeSpotlightBox({ top: 0, left: 0, width: 300, height: 100 }, desktop, 8);
  assert.equal(edgeSpot.top, 4);
  assert.equal(edgeSpot.left, 4);

  // Preferred bottom placement when space is available below.
  const bottomPos = computeCoachmarkPosition(
    { top: 120, left: 100, width: 900, height: 180 },
    card,
    desktop,
    'bottom'
  );
  assert.equal(bottomPos.placement, 'bottom');
  assert.ok(bottomPos.top >= 300);
  assert.ok(bottomPos.left >= 16 && bottomPos.left + bottomPos.width <= desktop.width - 16);

  // Flips from bottom to top when target sits near the bottom of the viewport.
  const flippedPos = computeCoachmarkPosition(
    { top: 640, left: 200, width: 600, height: 100 },
    card,
    desktop,
    'bottom'
  );
  assert.equal(flippedPos.placement, 'top');
  assert.ok(flippedPos.top >= 64);
  assert.ok(flippedPos.top + card.height <= 640);

  // Narrow mobile viewport clamps card width and keeps coordinates on-screen.
  const mobile = { width: 360, height: 640 };
  const mobilePos = computeCoachmarkPosition(
    { top: 90, left: 12, width: 336, height: 480 },
    card,
    mobile,
    'right'
  );
  assert.ok(mobilePos.width <= mobile.width - 32);
  assert.ok(mobilePos.left >= 16 && mobilePos.left + mobilePos.width <= mobile.width - 16);
  assert.ok(mobilePos.top >= 16 && mobilePos.top + card.height <= mobile.height - 16);

  // Null target falls back to centered card.
  const centered = computeCoachmarkPosition(null, card, desktop);
  assert.equal(centered.placement, 'center');
});

test('QuizStudioTour and QuizStudioPage wire all 5 data-tour anchors, replay button, and zero API mutations', () => {
  const tourSrc = readFileSync(
    new URL('../src/components/QuizStudioTour.tsx', import.meta.url),
    'utf8'
  );
  assert.match(tourSrc, /role="dialog"/);
  assert.match(tourSrc, /aria-modal="true"/);
  assert.match(tourSrc, /e\.key === 'Escape'/);
  assert.match(tourSrc, /Previewing sample data — nothing is saved/);
  assert.doesNotMatch(tourSrc, /\bapi\./);

  const utilsSrc = readFileSync(
    new URL('../src/utils/quizStudioTour.ts', import.meta.url),
    'utf8'
  );
  assert.doesNotMatch(utilsSrc, /\bapi\./);
  for (const step of QUIZ_STUDIO_TOUR_STEPS) {
    assert.doesNotMatch(`${step.title} ${step.body} ${step.tip}`, /\b(csv|excel|xlsx|playlist)\b/i);
  }

  const studioSrc = readFileSync(new URL('../src/pages/QuizStudioPage.tsx', import.meta.url), 'utf8');
  assert.match(studioSrc, /<QuizStudioTour/);
  assert.match(studioSrc, /Quick Tour/);
  assert.match(studioSrc, /data-tour="intake"/);
  assert.match(studioSrc, /data-tour="validate"/);
  assert.match(studioSrc, /data-tour="generate"/);
  assert.match(studioSrc, /data-tour="questions"/);
  assert.match(studioSrc, /data-tour="scoring"/);
});
