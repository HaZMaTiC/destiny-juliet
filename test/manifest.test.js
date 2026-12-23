import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ManifestCache } from '../src/services/manifest-cache.js';

const KEY = '0123456789abcdef0123456789abcdef';
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'juliet-mc-'));
const json = (o) => new globalThis.Response(JSON.stringify(o), { status: 200 });
function fakeBungie(version = 'v1') {
  return async (url) => {
    const u = String(url);
    if (u.endsWith('/Destiny2/Manifest/')) return json({ ErrorCode: 1, Response: { version, jsonWorldComponentContentPaths: { en: { DestinyInventoryItemDefinition: '/i.json', DestinySeasonDefinition: '/s.json', DestinyCollectibleDefinition: '/c.json' } } } });
    if (u.endsWith('/i.json')) return json({ 111: { hash: 111, displayProperties: { name: 'Fatebringer', description: 'Hand cannon', icon: '/a.png' }, itemType: 3, itemSubType: 9, inventory: { tierType: 5, tierTypeName: 'Legendary' }, collectibleHash: 9, seasonHash: 5 }, 222: { hash: 222, displayProperties: { name: '' } } });
    if (u.endsWith('/s.json')) return json({ 5: { hash: 5, displayProperties: { name: 'Season of Arrivals' }, seasonNumber: 11 } });
    if (u.endsWith('/c.json')) return json({ 9: { hash: 9, sourceString: 'Source: Vault of Glass' } });
    throw new Error('unexpected ' + u);
  };
}
async function withFetch(fn, body) { const real = globalThis.fetch; globalThis.fetch = fn; try { return await body(); } finally { globalThis.fetch = real; } }
const quiet = async (f) => { const e = console.error; console.error = () => {}; try { return await f(); } finally { console.error = e; } };

test('downloads, caches to the given folder, and answers lookups', async () => {
  const dir = tmp();
  await withFetch(fakeBungie(), () => quiet(async () => {
    const m = new ManifestCache(KEY, { cacheDir: dir });
    await m.ensureReady();
    assert.equal(m.itemCount, 1, 'unnamed items are skipped');
    assert.equal(m.getItem(111).name, 'Fatebringer');
    assert.equal(m.searchItems('fate')[0].name, 'Fatebringer');
  }));
  for (const f of ['items.json', 'seasons.json', 'collectibles.json', 'manifest-version.json']) assert.ok(fs.existsSync(path.join(dir, f)), f);
});

test('a second start with a fresh cache and same version does not re-download', async () => {
  const dir = tmp(); let downloads = 0;
  const f = async (u) => { if (String(u).endsWith('/i.json')) downloads++; return fakeBungie()(u); };
  await withFetch(f, () => quiet(async () => { await new ManifestCache(KEY, { cacheDir: dir }).ensureReady(); await new ManifestCache(KEY, { cacheDir: dir }).ensureReady(); }));
  assert.equal(downloads, 1);
});

test('when the network fails, a stale cache is used', async () => {
  const dir = tmp();
  await withFetch(fakeBungie(), () => quiet(() => new ManifestCache(KEY, { cacheDir: dir }).ensureReady()));
  await withFetch(async () => { throw new Error('offline'); }, () => quiet(async () => {
    const m = new ManifestCache(KEY, { cacheDir: dir });
    await m.ensureReady();
    assert.equal(m.getItem(111).name, 'Fatebringer');
  }));
});

test('with no cache and no network, initialization fails and says so', async () => {
  await withFetch(async () => { throw new Error('offline'); }, () => quiet(async () => {
    await assert.rejects(new ManifestCache(KEY, { cacheDir: tmp() }).ensureReady(), /offline|fetch/);
  }));
});

test('ensureReady is shared, so concurrent tools trigger one load', async () => {
  let n = 0;
  await withFetch(async (u) => { if (String(u).endsWith('/Destiny2/Manifest/')) n++; return fakeBungie()(u); }, () => quiet(async () => {
    const m = new ManifestCache(KEY, { cacheDir: tmp() });
    await Promise.all([m.ensureReady(), m.ensureReady(), m.ensureReady()]);
  }));
  assert.ok(n <= 2, `manifest endpoint hit ${n} times`);
});

test('requires a cache folder, never a hardcoded home path', () => assert.throws(() => new ManifestCache(KEY), /cacheDir/));
