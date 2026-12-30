import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buffMultiplier, loadDamageData, rankDamage, weaponDamage } from '../src/lib/damage.js';

const gun = { name: 'A', damagePerShot: 100, shotsPerMinute: 60, magazine: 2, reloadSeconds: 3, totalAmmo: 4, source: 't' };

test('burst, sustained, and phase damage', () => {
  // Shots at 0, 1, 5, and 6 seconds.
  const r = weaponDamage(gun, 5);
  assert.equal(r.burstDps, 100);
  assert.equal(r.totalDamage, 400);
  assert.equal(r.sustainedDps, Math.round(400 / 7));
  assert.equal(r.phaseDamage, 300);
  assert.equal(r.ammoRunsOut, false);
  assert.equal(weaponDamage(gun, 60).ammoRunsOut, true);
});

test('measured strategies use time to empty, or a flat DPS', () => {
  const r = weaponDamage({ name: 'M', damagePerShot: 100, totalAmmo: 10, emptySeconds: 20, source: 't' }, 10);
  assert.equal(r.phaseDamage, 500);
  assert.equal(r.sustainedDps, 50);
  assert.equal(weaponDamage({ name: 'P', dps: 40, source: 't' }, 10, 2).phaseDamage, 800);
});

test('a strategy never gets a buff it cannot use', () => {
  const data = {
    weapons: [{ name: 'M', dps: 10, skipBuffs: ['surge'], source: 't' }],
    buffs: [{ name: 'surge', multiplier: 2, source: 't' }, { name: 'debuff', multiplier: 3, source: 't' }],
    problems: [],
  };
  assert.equal(rankDamage(data, { seconds: 1, buffs: ['surge', 'debuff'] }).ranked[0].phaseDamage, 30);
});

test('buffs stack across groups, not within one, and bad entries are reported', () => {
  assert.equal(buffMultiplier([{ name: 'x', group: 'g', multiplier: 1.2 }, { name: 'y', group: 'g', multiplier: 1.5 }, { name: 'z', multiplier: 2 }]).multiplier, 3);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dmg-'));
  fs.writeFileSync(path.join(dir, 'a.json'), JSON.stringify({ weapons: [gun, { name: 'B', source: 't' }, { damagePerShot: 1 }], buffs: [{ name: 'z', multiplier: 2, source: 't' }] }));
  const out = rankDamage(loadDamageData(dir), { seconds: 5, buffs: ['Z', 'nope'] });
  assert.equal(out.ranked[0].phaseDamage, 600);
  assert.deepEqual(out.unknownBuffs, ['nope']);
  assert.equal(out.incomplete[0].weapon, 'B');
  assert.equal(out.problems.length, 1);
});
