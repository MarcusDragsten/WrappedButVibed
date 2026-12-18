export const TERMINAL_WS_CLOSE_CODES: ReadonlySet<number> = new Set([4401, 4404]);

export const WS_PING_INTERVAL_MS = 25_000;
export const HOST_KEEPALIVE_INTERVAL_MS = 240_000;

const BASE_RECONNECT_DELAY_MS = 500;
const MAX_RECONNECT_DELAY_MS = 5000;
const JITTER_RATIO = 0.2;

export function isTerminalWsCloseCode(code: number): boolean {
  return TERMINAL_WS_CLOSE_CODES.has(code);
}

export function isTerminalHttpStatus(status: number | null | undefined): boolean {
  return typeof status === 'number' && status >= 400 && status < 500;
}

export interface KeepaliveScheduler {
  setInterval: (fn: () => void, ms: number) => ReturnType<typeof setInterval>;
  clearInterval: (id: ReturnType<typeof setInterval>) => void;
}

export function startHostKeepalive(
  ping: () => Promise<unknown> | void,
  intervalMs = HOST_KEEPALIVE_INTERVAL_MS,
  scheduler: KeepaliveScheduler = {
    setInterval: (fn, ms) => globalThis.setInterval(fn, ms),
    clearInterval: (id) => globalThis.clearInterval(id),
  }
): () => void {
  let stopped = false;
  let inFlight = false;

  const tick = () => {
    if (stopped || inFlight) return;
    inFlight = true;
    try {
      Promise.resolve(ping())
        .catch(() => {
          // Silent on network failures so keepalive never disrupts the live host screen.
        })
        .finally(() => {
          inFlight = false;
        });
    } catch {
      inFlight = false;
    }
  };

  const timerId = scheduler.setInterval(tick, intervalMs);
  return () => {
    if (stopped) return;
    stopped = true;
    scheduler.clearInterval(timerId);
  };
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
