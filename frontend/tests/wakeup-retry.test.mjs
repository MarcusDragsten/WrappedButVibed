import assert from 'node:assert/strict';
import test from 'node:test';
import { requestWithWakeupRetry } from '../src/api/client.ts';

function mockResponse(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

test('retries transient 502/503/504 and network TypeError until success', async () => {
  const realFetch = globalThis.fetch;
  let calls = 0;
  let retries = 0;
  globalThis.fetch = async () => {
    calls += 1;
    if (calls === 1) return mockResponse(502, { detail: 'Bad Gateway' });
    if (calls === 2) throw new TypeError('Failed to fetch');
    if (calls === 3) return mockResponse(503, { detail: 'Service Unavailable' });
    return mockResponse(200, { ok: true });
  };
  try {
    const res = await requestWithWakeupRetry('/api/intake/tok', undefined, {
      delaysMs: [1, 1, 1],
      onWakeupRetry: () => {
        retries += 1;
      },
    });
    assert.deepEqual(res, { ok: true });
    assert.equal(calls, 4);
    assert.equal(retries, 3);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('does not retry 4xx errors', async () => {
  const realFetch = globalThis.fetch;
  let calls = 0;
  let retries = 0;
  globalThis.fetch = async () => {
    calls += 1;
    return mockResponse(403, { detail: 'Submissions are currently closed for this quiz.' });
  };
  try {
    await assert.rejects(
      requestWithWakeupRetry('/api/intake/tok', { method: 'POST' }, {
        delaysMs: [1, 1],
        onWakeupRetry: () => {
          retries += 1;
        },
      }),
      /Submissions are currently closed/
    );
    assert.equal(calls, 1);
    assert.equal(retries, 0);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('gives a friendly message when wake-up retries are exhausted', async () => {
  const realFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    return mockResponse(504, { detail: 'Gateway Timeout' });
  };
  try {
    await assert.rejects(
      requestWithWakeupRetry('/api/intake/tok', undefined, { delaysMs: [1, 1] }),
      /still waking up/i
    );
    assert.equal(calls, 3);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('aborts immediately without retrying when signal aborts during backoff', async () => {
  const realFetch = globalThis.fetch;
  const controller = new AbortController();
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    return mockResponse(503, { detail: 'Starting' });
  };
  try {
    const promise = requestWithWakeupRetry('/api/intake/tok', undefined, {
      signal: controller.signal,
      delaysMs: [5000],
      onWakeupRetry: () => controller.abort(),
    });
    await assert.rejects(promise, (err) => err?.name === 'AbortError');
    assert.equal(calls, 1);
  } finally {
    globalThis.fetch = realFetch;
  }
});
