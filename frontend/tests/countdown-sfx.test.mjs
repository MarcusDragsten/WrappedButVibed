import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  COUNTDOWN_SFX_MUTED_KEY,
  getActiveTimerCue,
  getIntroCountdownCue,
  playIntroCountdownSfx,
  playTimerTickSfx,
  unlockCountdownAudio,
} from '../src/utils/countdownSfx.ts';

test('getIntroCountdownCue maps 3, 2, 1, 0 and ignores null or out-of-range values', () => {
  assert.equal(getIntroCountdownCue(3), 'count-3');
  assert.equal(getIntroCountdownCue(2), 'count-2');
  assert.equal(getIntroCountdownCue(1), 'count-1');
  assert.equal(getIntroCountdownCue(0), 'go');

  assert.equal(getIntroCountdownCue(null), null);
  assert.equal(getIntroCountdownCue(4), null);
  assert.equal(getIntroCountdownCue(-1), null);
  assert.equal(getIntroCountdownCue(1.5), null);
  assert.equal(getIntroCountdownCue(Number.NaN), null);
});

test('getActiveTimerCue plays ticks on 5..1 with final-3 accent, time-up only from > 0, and deduplicates polling', () => {
  // Above 5s: silent
  assert.equal(getActiveTimerCue(20, null), null);
  assert.equal(getActiveTimerCue(6, 7), null);

  // Final 5 seconds: 5 & 4 soft tick, 3..1 accented tick
  assert.equal(getActiveTimerCue(5, 6), 'tick');
  assert.equal(getActiveTimerCue(5, 5), null); // deduplicated on 200ms poll
  assert.equal(getActiveTimerCue(4, 5), 'tick');
  assert.equal(getActiveTimerCue(4, 4), null);
  assert.equal(getActiveTimerCue(3, 4), 'tick-accent');
  assert.equal(getActiveTimerCue(3, 3), null);
  assert.equal(getActiveTimerCue(2, 3), 'tick-accent');
  assert.equal(getActiveTimerCue(1, 2), 'tick-accent');
  assert.equal(getActiveTimerCue(1, 1), null);

  // Transition to 0 from > 0 triggers time-up once
  assert.equal(getActiveTimerCue(0, 1), 'time-up');
  assert.equal(getActiveTimerCue(0, 0), null);

  // Already loaded at 0 or invalid inputs stay silent
  assert.equal(getActiveTimerCue(0, null), null);
  assert.equal(getActiveTimerCue(null, 1), null);
  assert.equal(getActiveTimerCue(-1, 0), null);
  assert.equal(getActiveTimerCue(2.5, 3), null);
});

test('Web Audio SFX functions safely no-op in Node without window or AudioContext', () => {
  assert.equal(typeof globalThis.window, 'undefined');
  assert.doesNotThrow(() => {
    unlockCountdownAudio();
    playIntroCountdownSfx(3);
    playIntroCountdownSfx(2);
    playIntroCountdownSfx(1);
    playIntroCountdownSfx(0);
    playIntroCountdownSfx(99);
    playTimerTickSfx(5);
    playTimerTickSfx(3);
    playTimerTickSfx(0);
    playTimerTickSfx(10);
  });
});

test('Web Audio synthesis schedules ascending intro pitches, resumes suspended audio, and disconnects nodes onended', () => {
  const createdOscs = [];
  const createdGains = [];
  let resumeCalls = 0;

  class FakeAudioContext {
    state = 'suspended';
    currentTime = 1.0;
    destination = {};
    resume() {
      resumeCalls += 1;
      this.state = 'running';
      return Promise.resolve();
    }
    createOscillator() {
      const osc = {
        type: 'sine',
        startedAt: null,
        stoppedAt: null,
        disconnected: false,
        onended: null,
        freqs: [],
        frequency: {
          setValueAtTime(v) {
            osc.freqs.push(v);
          },
          exponentialRampToValueAtTime() {},
        },
        connect() {},
        disconnect() {
          osc.disconnected = true;
        },
        start(t) {
          osc.startedAt = t;
        },
        stop(t) {
          osc.stoppedAt = t;
        },
      };
      createdOscs.push(osc);
      return osc;
    }
    createGain() {
      const gain = {
        disconnected: false,
        gain: {
          setValueAtTime() {},
          linearRampToValueAtTime() {},
          exponentialRampToValueAtTime() {},
        },
        connect() {},
        disconnect() {
          gain.disconnected = true;
        },
      };
      createdGains.push(gain);
      return gain;
    }
  }

  const prevWindow = globalThis.window;
  globalThis.window = { AudioContext: FakeAudioContext };
  try {
    unlockCountdownAudio();
    assert.equal(resumeCalls, 1);

    playIntroCountdownSfx(3);
    const freq3 = createdOscs[1].freqs[0];
    playIntroCountdownSfx(2);
    const freq2 = createdOscs[4].freqs[0];
    playIntroCountdownSfx(1);
    const freq1 = createdOscs[7].freqs[0];
    playIntroCountdownSfx(0);
    playTimerTickSfx(5);
    playTimerTickSfx(3);
    playTimerTickSfx(0);

    assert.ok(freq3 < freq2 && freq2 < freq1, 'intro pitches should ascend 3 -> 2 -> 1');
    assert.ok(createdOscs.length >= 15);
    assert.equal(createdOscs.length, createdGains.length);

    for (const osc of createdOscs) {
      assert.equal(typeof osc.startedAt, 'number');
      assert.ok(osc.stoppedAt > osc.startedAt);
      osc.onended?.();
      assert.equal(osc.disconnected, true);
    }
    for (const gain of createdGains) {
      assert.equal(gain.disconnected, true);
    }
  } finally {
    globalThis.window = prevWindow;
  }
});

test('HostGamePage unlocks audio on gesture, persists SFX mute state, and blurs toggle button', () => {
  const src = readFileSync(new URL('../src/pages/HostGamePage.tsx', import.meta.url), 'utf8');

  assert.equal(COUNTDOWN_SFX_MUTED_KEY, 'wbv_countdown_sfx_muted');
  assert.match(src, /unlockCountdownAudio\(\)/);
  assert.match(src, /playIntroCountdownSfx\(startCountdown\)/);
  assert.match(src, /getActiveTimerCue\(secondsLeft, prevSecond\)/);
  assert.match(src, /playTimerTickSfx\(secondsLeft\)/);
  assert.match(src, /COUNTDOWN_SFX_MUTED_KEY/);
  assert.match(src, /e\.currentTarget\.blur\(\)/);
});
