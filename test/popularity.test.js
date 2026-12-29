import test from 'node:test';
import assert from 'node:assert/strict';
import { newState, runSample, weaponReport } from '../src/lib/popularity.js';

test('samples raid players once and counts trait combos', async () => {
  const state = newState('1000', 2, 10);
  let n = 0;
  const entry = (id) => ({ characterId: 'c', player: { destinyUserInfo: { membershipType: 2, membershipId: id } } });
  const result = await runSample({
    state,
    concurrency: 1,
    pick: () => n++,
    save: () => {},
    shouldStop: () => false,
    getReport: async (id) => (id === '1000' ? { activityDetails: { modes: [7] }, entries: [entry('x')] } : { activityDetails: { modes: [4] }, entries: [entry('a'), entry('a'), entry('b')] }),
    getWeapons: async () => [{ weapon: 'W', perks: ['P', 'Q'], traits: ['P', 'Q'] }],
  });
  assert.equal(result, 'target reached');
  assert.equal(state.players, 2);
  assert.equal(weaponReport(state, 'w')[0].raid.traitCombos[0], 'P + Q: 2 (100%)');
  assert.ok(!JSON.stringify(state.seen).includes('"a"'));
});
