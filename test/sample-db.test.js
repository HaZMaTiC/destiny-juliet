import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openSampleDb } from '../src/lib/sample-db.js';
import { findAnchor, killRanking, killRows, newState, runSample } from '../src/lib/popularity.js';

test('stores sampled weapons and reports them without player ids', async () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'juliet-')), 's.db');
  const db = openSampleDb(file);
  const state = newState('1000', 2, 10);
  let n = 0;
  const entry = (id) => ({ characterId: 'c', player: { destinyUserInfo: { membershipType: 2, membershipId: id } } });
  await runSample({
    state,
    concurrency: 1,
    keepSeen: false,
    pick: () => n++,
    shouldStop: () => false,
    save: db.saveState,
    record: db.record,
    onHidden: db.hidden,
    getReport: async () => ({ activityDetails: { modes: [82] }, entries: [entry('h'), entry('a'), entry('b')] }),
    getWeapons: async (type, id) => (id === 'h' ? [] : [{ slot: 'Kinetic', itemHash: 1, weapon: 'W', perks: ['P', 'Q'], traits: ['P', 'Q'] }]),
  });
  assert.equal(db.loadState().players, 2);
  assert.equal(db.keys().length, 3);
  assert.equal(db.report('w')[0].dungeon.traitCombos[0], 'P + Q: 2 (100%)');
  assert.deepEqual(db.mostUsed(), [{ activity: 'dungeon', name: 'W', players: 2 }]);
  const pgcr = { entries: [{ values: { completed: { basic: { value: 1 } }, timePlayedSeconds: { basic: { value: 600 } } }, extended: { weapons: [{ referenceId: 1, values: { uniqueWeaponKills: { basic: { value: 30 } }, uniqueWeaponPrecisionKills: { basic: { value: 3 } } } }] } }] };
  db.recordKills('r1', 'raid', killRows(pgcr, () => 'W'));
  db.recordKills('r1', 'raid', killRows(pgcr, () => 'W'));
  assert.deepEqual(killRanking({ kills: db.killTotals() }).raid, [{ weapon: 'W', uses: 1, kills: 30, precision: 3, shareOfKills: '100.0%' }]);
  assert.equal(killRows(pgcr, () => 'W')[0].seconds, 600);
  const out = path.join(path.dirname(file), 'summary.json');
  db.publish(out);
  const summary = JSON.parse(fs.readFileSync(out, 'utf8'));
  assert.equal(summary.players, 2);
  assert.equal(summary.weapons.W.dungeon.users, 2);
  assert.ok(!db.keys().some((k) => JSON.stringify(summary).includes(k)));
  const backups = path.join(path.dirname(file), 'backups');
  for (const day of ['2026-01-01', '2026-01-02', '2026-01-03', '2026-01-04']) assert.equal(db.dailyBackup(backups, 3, day), true);
  assert.equal(db.dailyBackup(backups, 3, '2026-01-04'), false);
  assert.deepEqual(fs.readdirSync(backups).sort(), ['samples-2026-01-02.db', 'samples-2026-01-03.db', 'samples-2026-01-04.db']);
  const mirror = path.join(path.dirname(file), 'mirror');
  db.mirrorBackups(backups, mirror);
  db.dailyBackup(backups, 3, '2026-01-05');
  db.mirrorBackups(backups, mirror);
  assert.deepEqual(fs.readdirSync(mirror).sort(), fs.readdirSync(backups).sort());
  db.close();
});

test('links perks to the run and player, and replaces unlinked rows', async () => {
  const db = openSampleDb(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'juliet-')), 's.db'));
  const weapon = { slot: 'Kinetic', itemHash: 1, weapon: 'W', perks: ['P'], traits: ['P'] };
  db.record('k1', 'raid', [weapon]);
  assert.deepEqual(db.keys(), []);
  db.record('k1', 'raid', [weapon], { report: 'r1', position: 0, reportTime: 1000, lookedAt: 8200 });
  assert.deepEqual(db.keys(), ['k1']);
  assert.deepEqual(db.mostUsed(), [{ activity: 'raid', name: 'W', players: 1 }]);
  assert.equal(db.report('w')[0].raid.perks[0], 'P: 1 (100%)');
  const kill = (itemHash, kills) => ({ position: 0, itemHash, weapon: 'x', kills, precision: 0, completed: 1, seconds: 600 });
  db.recordKills('r1', 'raid', [kill(1, 30), kill(2, 10)]);
  assert.deepEqual(db.linkCheck(), [{ hoursAfterRun: 2, players: 1, killsStillEquipped: '75.0%' }]);
  db.close();
});

test('finds an id near the target time and moves on to newer reports', async () => {
  const now = Math.floor(Date.now() / 1000);
  // Activity n started n seconds after `base`; every seventh id has no report.
  const base = now - 100000;
  const getReport = async (id) => {
    if (Number(id) % 7 === 0 || base + Number(id) > now) throw new Error('none');
    return { period: new Date((base + Number(id)) * 1000).toISOString(), activityDetails: { modes: [4] }, entries: [] };
  };
  const anchor = Number(await findAnchor(getReport, '10', now - 10800));
  assert.ok(base + anchor < now - 10800 && base + anchor > now - 10800 - 1100);
  const state = newState('10', 1, 10);
  let reads = 0;
  await runSample({
    state, concurrency: 1, pick: () => (state.cursor = (state.cursor ?? -1) + 1), save: () => {}, shouldStop: () => ++reads > 3,
    getReport, getWeapons: async () => [], maxAge: 14400, refresh: (from) => findAnchor(getReport, from, now - 10800),
  });
  assert.ok(Number(state.newestId) > 80000);
});
