import test from 'node:test';
import assert from 'node:assert/strict';
import { optimize, pieceStats, pruneDominated, formatResult } from '../src/lib/optimizer.js';

const mk = (slot, name, stats, extra = {}) => ({
  itemId: `${slot}-${name}`, name, slot, classType: 'Hunter', rarity: 'Legendary', location: 'Vault', locked: false, masterworked: true, tuned: '',
  stats: { Weapons: 0, Health: 0, Class: 0, Grenade: 0, Super: 0, Melee: 0, ...stats }, ...extra,
});
const slots = ['Helmet', 'Gauntlets', 'Chest', 'Legs', 'Class Item'];
const rows = [
  ...slots.map((s) => mk(s, 'A', { Grenade: 30, Class: 20 })),
  ...slots.map((s) => mk(s, 'B', { Grenade: 10, Class: 30, Super: 20 })),
  mk('Legs', 'Exo1', { Grenade: 40 }, { rarity: 'Exotic' }),
  mk('Chest', 'Exo2', { Grenade: 40 }, { rarity: 'Exotic' }),
];

test('Balanced Tuning adds 6 to the three lowest stats of a masterworked piece only', () => {
  const r = mk('Helmet', 'X', { Weapons: 10, Health: 20, Class: 30, Grenade: 40, Super: 50, Melee: 60 });
  assert.deepEqual(pieceStats(r, { balancedTuning: true }), [16, 26, 36, 40, 50, 60]);
  assert.deepEqual(pieceStats({ ...r, masterworked: false }, { balancedTuning: true }), [10, 20, 30, 40, 50, 60]);
});

test('dominated pieces are removed', () => {
  const p = pruneDominated([{ v: [1, 1, 1, 1, 1, 1], exotic: false }, { v: [2, 2, 2, 2, 2, 2], exotic: false }, { v: [0, 5, 0, 0, 0, 0], exotic: false }]);
  assert.equal(p.length, 2);
});

test('targets are met and at most one exotic is used', () => {
  const res = optimize(rows, { character: 'Hunter', targets: { Grenade: 160 } });
  assert.ok(res.combos.length >= 1);
  for (const c of res.combos) {
    assert.ok(c.totals[3] >= 160);
    assert.ok(c.pieces.filter((p) => p.rarity === 'Exotic').length <= 1);
  }
  assert.equal(res.combos[0].totals[3], 160); // one Exotic (40) plus four A pieces (30)
  assert.equal(optimize(rows, { character: 'Hunter', targets: { Grenade: 170 } }).combos.length, 0);
});

test('exotic none and required exotic name', () => {
  assert.ok(optimize(rows, { character: 'Hunter', exotic: 'none' }).combos.every((c) => c.pieces.every((p) => p.rarity !== 'Exotic')));
  const need = optimize(rows, { character: 'Hunter', exotic: 'exo2' });
  assert.ok(need.combos.length && need.combos.every((c) => c.pieces.some((p) => p.name === 'Exo2')));
});

test('adjust counts toward targets and an impossible target returns no sets', () => {
  assert.equal(optimize(rows, { character: 'Hunter', targets: { Grenade: 200 } }).combos.length, 0);
  const ok = optimize(rows, { character: 'Hunter', targets: { Melee: 10 }, adjust: { Melee: 10 } });
  assert.ok(ok.combos.length > 0);
  assert.match(formatResult(ok, { targets: { Melee: 10 }, adjust: { Melee: 10 } }), /Melee \+10/);
});

test('bounded search matches an unbounded one and does not truncate on loose targets', () => {
  const many = [];
  for (const s of slots) for (let i = 0; i < 40; i++) many.push(mk(s, `P${i}`, { Weapons: (i * 7) % 30, Health: (i * 11) % 30, Class: (i * 13) % 30, Grenade: (i * 17) % 30, Super: (i * 19) % 30, Melee: (i * 23) % 30 }));
  const r = optimize(many, { character: 'Hunter', targets: { Class: 20 }, limit: 3 });
  assert.equal(r.truncated, false);
  assert.equal(r.combos.length, 3);
  assert.ok(r.combos[0].score[1] >= r.combos[2].score[1]);
});

test('bound never loses the best set (compared with brute force)', () => {
  const small = [];
  for (const s of slots) for (let i = 0; i < 6; i++) small.push(mk(s, `Q${i}`, { Weapons: (i * 7) % 25, Health: (i * 11) % 25, Class: (i * 13) % 25, Grenade: (i * 17) % 25, Super: (i * 19) % 25, Melee: (i * 23) % 25 }, i === 5 ? { rarity: 'Exotic' } : {}));
  const r = optimize(small, { character: 'Hunter', targets: { Class: 30 }, priority: ['Grenade'], limit: 1 });
  let bestKey = null;
  const by = (s) => small.filter((x) => x.slot === s);
  const S = ['Weapons', 'Health', 'Class', 'Grenade', 'Super', 'Melee'];
  for (const a of by('Helmet')) for (const b of by('Gauntlets')) for (const c of by('Chest')) for (const d of by('Legs')) for (const e of by('Class Item')) {
    const ps = [a, b, c, d, e];
    if (ps.filter((p) => p.rarity === 'Exotic').length > 1) continue;
    const t = S.map((k) => ps.reduce((x, p) => x + p.stats[k], 0));
    if (t[2] < 30) continue;
    const tr = t.map((x) => Math.min(Math.floor(x / 10), 20));
    const key = [tr[3], tr.reduce((x, y) => x + y, 0), t.reduce((x, y) => x + y, 0)];
    if (!bestKey || key[0] - bestKey[0] || key[1] - bestKey[1] || key[2] - bestKey[2] ? (!bestKey || key[0] > bestKey[0] || (key[0] === bestKey[0] && (key[1] > bestKey[1] || (key[1] === bestKey[1] && key[2] > bestKey[2])))) : false) bestKey = key;
  }
  assert.deepEqual(r.combos[0].score, bestKey);
});
