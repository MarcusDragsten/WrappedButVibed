import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getReconnectDelayMs,
  HOST_KEEPALIVE_INTERVAL_MS,
  isTerminalHttpStatus,
  isTerminalWsCloseCode,
  startHostKeepalive,
  TERMINAL_WS_CLOSE_CODES,
} from '../src/utils/wsReconnect.ts';

test('isTerminalWsCloseCode flags only terminal auth/not-found close codes', () => {
  assert.equal(TERMINAL_WS_CLOSE_CODES.has(4401), true);
  assert.equal(TERMINAL_WS_CLOSE_CODES.has(4404), true);
  assert.equal(isTerminalWsCloseCode(4401), true);
  assert.equal(isTerminalWsCloseCode(4404), true);

  for (const code of [1000, 1001, 1006, 1011, 4000, 4400, 4403]) {
    assert.equal(isTerminalWsCloseCode(code), false, `expected ${code} to be reconnectable`);
  }
});

test('getReconnectDelayMs grows exponentially from ~500ms and caps at 5000ms', () => {
  assert.equal(getReconnectDelayMs(0, 0), 500);
  assert.equal(getReconnectDelayMs(1, 0), 1000);
  assert.equal(getReconnectDelayMs(2, 0), 2000);
  assert.equal(getReconnectDelayMs(3, 0), 4000);
  assert.equal(getReconnectDelayMs(4, 0), 5000);
  assert.equal(getReconnectDelayMs(10, 0), 5000);
  assert.equal(getReconnectDelayMs(100, 0), 5000);
});

test('getReconnectDelayMs applies bounded jitter without exceeding 5000ms cap', () => {
  const expectedBases = [500, 1000, 2000, 4000, 5000, 5000];
  expectedBases.forEach((base, attempt) => {
    const maxDelay = getReconnectDelayMs(attempt, 0);
    const midDelay = getReconnectDelayMs(attempt, 0.5);
    const minDelay = getReconnectDelayMs(attempt, 1);

    assert.equal(maxDelay, base);
    assert.equal(minDelay, Math.round(base * 0.8));
    assert.ok(minDelay < midDelay && midDelay < maxDelay);
    assert.ok(maxDelay <= 5000);
  });

  // Invalid or out-of-range inputs are safely clamped
  assert.equal(getReconnectDelayMs(-3, -5), 500);
  assert.equal(getReconnectDelayMs(Number.NaN, 5), 400);
});

test('isTerminalHttpStatus treats only 4xx responses as terminal and preserves tokens on 502/503/504', () => {
  for (const code of [400, 401, 403, 404]) {
    assert.equal(isTerminalHttpStatus(code), true, `expected ${code} to be terminal`);
  }
  for (const code of [200, 500, 502, 503, 504, undefined, null]) {
    assert.equal(isTerminalHttpStatus(code), false, `expected ${code} to be non-terminal`);
  }
});

test('startHostKeepalive schedules pings, prevents overlap, ignores errors, and cleans up once', async () => {
  assert.equal(HOST_KEEPALIVE_INTERVAL_MS, 240_000);

  let scheduledFn = null;
  let scheduledMs = null;
  let clearedCount = 0;
  const fakeTimerId = /** @type {ReturnType<typeof setInterval>} */ (/** @type {unknown} */ (42));

  const scheduler = {
    setInterval(fn, ms) {
      scheduledFn = fn;
      scheduledMs = ms;
      return fakeTimerId;
    },
    clearInterval(id) {
      assert.equal(id, fakeTimerId);
      clearedCount += 1;
    },
  };

  let calls = 0;
  let releasePending = null;
  const stop = startHostKeepalive(
    () => {
      calls += 1;
      if (calls === 1) {
        return new Promise((resolve) => {
          releasePending = resolve;
        });
      }
      if (calls === 2) {
        return Promise.reject(new TypeError('Failed to fetch'));
      }
      throw new Error('sync network failure');
    },
    180_000,
    scheduler
  );

  assert.equal(scheduledMs, 180_000);
  assert.equal(typeof scheduledFn, 'function');

  // Overlapping tick while ping #1 is still in flight is skipped
  scheduledFn();
  scheduledFn();
  assert.equal(calls, 1);

  releasePending();
  await new Promise((r) => setTimeout(r, 0));

  // Rejected promise and sync error are swallowed without throwing
  scheduledFn();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(calls, 2);

  scheduledFn();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(calls, 3);

  // Stop clears the interval once and prevents any subsequent tick from running
  stop();
  stop();
  assert.equal(clearedCount, 1);
  scheduledFn();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(calls, 3);
});
