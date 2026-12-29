import test from 'node:test';
import assert from 'node:assert/strict';
import { aggregateRuns, rankEffective } from '../src/lib/effectiveness.js';

const row = (report, item_hash, kills, extra = {}) => ({ report, position: 0, activity: 'raid', item_hash, name: `W${item_hash}`, kills, seconds: 600, completed: 1, ...extra });

test('ranks by share of the player\'s own kills within slot and ammo, past a minimum', () => {
  const rows = [row('a', 1, 90), row('a', 2, 10), row('b', 1, 30), row('b', 3, 70), row('c', 1, 500, { seconds: 60 }), row('d', 1, 500, { completed: 0 }), row('e', 1, 5)];
  const agg = aggregateRuns(rows);
  const one = agg.find((r) => r.itemHash === 1);
  assert.equal(one.uses, 2);
  assert.equal(one.shareOfOwnKills, 0.6);
  assert.equal(one.killsPerMinute, 6);
  const defs = { 1: { a: 1, b: 1498876634 }, 2: { a: 1, b: 1498876634 }, 3: { a: 3, b: 953998645 } };
  const ranked = rankEffective(agg, defs, { minUses: 1 });
  assert.deepEqual(ranked['raid: Kinetic Primary'].map((r) => r.weapon), ['W1', 'W2']);
  assert.equal(ranked['raid: Power Heavy'][0].rank, '1 of 1');
  assert.deepEqual(rankEffective(agg, defs, { minUses: 30 }), {});
  const reissue = agg.map((r) => (r.itemHash === 2 ? { ...r, weapon: 'W1' } : r));
  const [only, ...others] = rankEffective(reissue, defs, { minUses: 1 })['raid: Kinetic Primary'];
  assert.equal(others.length, 0);
  assert.equal(only.uses, 3);
});
