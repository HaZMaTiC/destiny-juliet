import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openSampleDb } from '../src/lib/sample-db.js';
import { killRanking, killRows, newState, runSample } from '../src/lib/popularity.js';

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
