import test from 'node:test';
import assert from 'node:assert/strict';
import { BungieApiClient } from '../src/api/bungie-client.js';

const KEY = '0123456789abcdef0123456789abcdef';
const ok = (Response) => new globalThis.Response(JSON.stringify({ ErrorCode: 1, Response }), { status: 200 });
async function withFetch(fn, body) {
  const real = globalThis.fetch; const calls = [];
  globalThis.fetch = async (url, init) => { calls.push({ url: String(url), init }); return fn(calls.length, url, init); };
  try { return await body(calls); } finally { globalThis.fetch = real; }
}
const client = (o = {}) => new BungieApiClient(KEY, { rateLimitMs: 0, maxRetries: 1, timeoutMs: 2000, ...o });

test('sends the API key header and returns Response on success', async () => {
  await withFetch(() => ok({ version: 'v1' }), async (calls) => {
    assert.deepEqual(await client().getManifest(), { version: 'v1' });
    assert.equal(calls[0].init.headers['X-API-Key'], KEY);
    assert.match(calls[0].url, /^https:\/\/www\.bungie\.net\/Platform\/Destiny2\/Manifest\/$/);
  });
});

test('retries a 429 and then succeeds', async () => {
  await withFetch((n) => (n === 1 ? new globalThis.Response('', { status: 429, statusText: 'Too Many Requests' }) : ok({ a: 1 })), async (calls) => {
    assert.deepEqual(await client().getManifest(), { a: 1 });
    assert.equal(calls.length, 2);
  });
});

test('a Bungie ErrorCode other than 1 is reported with its status and message', async () => {
  const body = JSON.stringify({ ErrorCode: 1601, ErrorStatus: 'DestinyAccountNotFound', Message: 'No account.' });
  await withFetch(() => new globalThis.Response(body, { status: 200 }), async (calls) => {
    await assert.rejects(client().getManifest(), /Bungie API error: DestinyAccountNotFound - No account\./);
    assert.equal(calls.length, 1, 'a non-retryable error is not retried');
  });
});

test('a 404 is not retried and keeps its status text', async () => {
  await withFetch(() => new globalThis.Response('', { status: 404, statusText: 'Not Found' }), async (calls) => {
    await assert.rejects(client().getManifest(), /Bungie API error: 404 Not Found/);
    assert.equal(calls.length, 1);
  });
});

test('gives up after maxRetries on repeated 500s', async () => {
  await withFetch(() => new globalThis.Response('', { status: 500, statusText: 'Server Error' }), async (calls) => {
    await assert.rejects(client({ maxRetries: 1 }).getManifest(), /Bungie API error: 500/);
    assert.equal(calls.length, 2);
  });
});

test('the API key is redacted from error text', async () => {
  await withFetch(() => { throw new Error(`network down for ${KEY}`); }, async () => {
    await assert.rejects(client({ maxRetries: 0 }).getManifest(), (e) => !e.message.includes(KEY) && e.message.includes('***'));
  });
});

test('a request that exceeds the timeout fails with "Request timed out"', async () => {
  await withFetch((n, url, init) => new Promise((_, rej) => init.signal.addEventListener('abort', () => rej(Object.assign(new Error('aborted'), { name: 'AbortError' })))), async () => {
    await assert.rejects(client({ maxRetries: 0, timeoutMs: 50 }).getManifest(), /Request timed out/);
  });
});

test('requires an API key', () => assert.throws(() => new BungieApiClient(''), /BUNGIE_API_KEY is required/));
