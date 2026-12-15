export const TERMINAL_WS_CLOSE_CODES: ReadonlySet<number> = new Set([4401, 4404]);

export const WS_PING_INTERVAL_MS = 25_000;

const BASE_RECONNECT_DELAY_MS = 500;
const MAX_RECONNECT_DELAY_MS = 5000;
const JITTER_RATIO = 0.2;

export function isTerminalWsCloseCode(code: number): boolean {
  return TERMINAL_WS_CLOSE_CODES.has(code);
}

export function getReconnectDelayMs(attempt: number, randomValue = Math.random()): number {
  const safeAttempt = Math.max(0, Math.floor(Number.isFinite(attempt) ? attempt : 0));
  const clampedRandom = Math.min(1, Math.max(0, Number.isFinite(randomValue) ? randomValue : 0));
  const rawDelay = Math.min(
    MAX_RECONNECT_DELAY_MS,
    BASE_RECONNECT_DELAY_MS * 2 ** Math.min(safeAttempt, 10)
  );
  // Subtract bounded jitter so delays stay <= 5000ms while spreading simultaneous reconnects.
  const jitter = Math.round(rawDelay * JITTER_RATIO * clampedRandom);
  return Math.max(250, Math.min(MAX_RECONNECT_DELAY_MS, rawDelay - jitter));
}
