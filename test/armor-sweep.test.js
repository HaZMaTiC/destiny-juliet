import { stillCurrent } from '../src/lib/armor-sweep.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { runSweep, isTier5, toCsv } from '../src/lib/armor-sweep.js';

const MODS = ['A Armorer', 'B Armorer', 'C Armorer'];
const ROLL = { Original: [30, 25, 20, 0, 0, 0], 'A Armorer': [0, 30, 25, 20, 0, 0], 'B Armorer': [0, 0, 30, 25, 20, 0], 'C Armorer': [0, 0, 0, 30, 25, 20] };
const stats = (v) => Object.fromEntries(['Super', 'Health', 'Grenade', 'Class', 'Weapons', 'Melee'].map((s, i) => [s, v[i]]));

/** Fake game whose vendor stock lags `lag` reads behind a swap. */
function world({ lag = 2, failOn } = {}) {
  let t = 0;
  const mod = { hunter: 'Original' };
  let shown = 'Original';
  let wait = 0;
  const log = [];
  return {
    log,
    mod,
    deps: {
      now: () => t,
      sleep: async (ms) => { t += ms; },
      save: async () => {},
      setMod: async (c, name) => {
        if (name === failOn) throw new Error('boom');
        mod[c] = name;
        wait = lag;
        log.push(name);
      },
      readStock: async (c) => {
        if (wait > 0) wait--;
        else shown = mod[c];
        return [1, 2, 3, 4].map((i) => ({ vendor: 'V', item: `I${i}`, rarity: 'Legendary', slot: 'Helmet', stats: stats(ROLL[shown]), cost: '' }));
      },
    },
  };
}
const fresh = () => ({ originals: { hunter: { mod: 'Original' } }, mods: MODS, done: [], rows: [], accepted: {}, unconfirmed: [] });

test('records each mod only after the stock catches up, then restores', async () => {
  const w = world();
  const s = await runSweep(w.deps, fresh());
  assert.equal(s.status, 'complete');
  assert.equal(s.rows.length, 16);
  for (const r of s.rows) assert.deepEqual(r.slice(6, 12), ROLL[r[0] === 'Baseline' ? 'Original' : r[0]]);
  assert.deepEqual(s.unconfirmed, []);
  assert.equal(w.mod.hunter, 'Original');
});

test('stock that never updates is flagged, not passed off as confirmed', async () => {
  const w = world({ lag: 1000 });
  const s = await runSweep(w.deps, fresh());
  assert.equal(s.unconfirmed.length, 3);
});

test('a failure restores the original mod, and a rerun resumes', async () => {
  const w = world({ failOn: 'B Armorer' });
  const s = await runSweep(w.deps, fresh());
  assert.equal(s.status, 'failed');
  assert.equal(w.mod.hunter, 'Original');
  assert.deepEqual(s.done, ['Baseline', 'A Armorer']);
  const w2 = world();
  await runSweep(w2.deps, s);
  assert.equal(s.status, 'complete');
  assert.deepEqual(w2.log, ['B Armorer', 'C Armorer', 'Original']);
});

test('tier 5 filter and CSV quoting', () => {
  assert.ok(isTier5(stats(ROLL.Original)));
  assert.ok(!isTier5(stats([10, 10, 10, 0, 0, 0])));
  assert.match(toCsv([['A, B']]), /"A, B"/);
});

test('a short network drop is retried, not fatal', async () => {
  const w = world();
  const read = w.deps.readStock;
  let drops = 3;
  w.deps.readStock = async (c) => {
    if (drops-- > 0) throw new Error('fetch failed');
    return read(c);
  };
  const s = await runSweep(w.deps, fresh());
  assert.equal(s.status, 'complete');
});

test('a small vendor that updates late is not recorded stale, and run time is tracked', async () => {
  const w = world();
  const read = w.deps.readStock;
  let swappedAt = null;
  let lastMod = 'Original';
  w.deps.readStock = async (c) => {
    const rows = await read(c);
    if (w.mod[c] !== lastMod) {
      lastMod = w.mod[c];
      swappedAt = w.deps.now();
    }
    const late = swappedAt !== null && w.deps.now() - swappedAt < 25_000;
    return [...rows, { vendor: 'X', item: 'Exotic', rarity: 'Exotic', slot: 'Helmet', stats: stats(late ? ROLL.Original : ROLL[w.mod[c]]), cost: '' }];
  };
  const s = await runSweep(w.deps, fresh());
  for (const r of s.rows.filter((x) => x[2] === 'X')) assert.deepEqual(r.slice(6, 12), ROLL[r[0] === 'Baseline' ? 'Original' : r[0]]);
  assert.equal(s.timings.length, 4);
  assert.ok(s.activeMs > 0);
});

test('a finished sweep stays current until stock or the Ghost mod changes', () => {
  const originals = { hunter: { mod: 'A' } };
  const stats = { Super: 30, Health: 25, Grenade: 20 };
  const last = { status: 'complete', originals, rows: [['Baseline', 'hunter', 'V', 'Helm', 'Legendary', 'Helmet', 30, 25, 20, 0, 0, 0, '']] };
  const stock = { hunter: [{ vendor: 'V', item: 'Helm', stats }] };
  assert.equal(stillCurrent(last, originals, stock), true);
  assert.equal(stillCurrent(last, originals, { hunter: [{ vendor: 'V', item: 'Boots', stats }] }), false);
  assert.equal(stillCurrent(last, { hunter: { mod: 'B' } }, stock), false);
  assert.equal(stillCurrent(last, { titan: { mod: 'A' } }, stock), false);
  assert.equal(stillCurrent({ ...last, status: 'stopped' }, originals, stock), false);
});
