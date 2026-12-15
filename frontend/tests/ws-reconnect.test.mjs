import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getReconnectDelayMs,
  isTerminalWsCloseCode,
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
