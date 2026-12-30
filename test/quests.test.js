import test from 'node:test';
import assert from 'node:assert/strict';
import { buildQuests, compactQuests } from '../src/lib/quests.js';

const bucket = 1345459588;
const defs = compactQuests({
  items: {
    1: { displayProperties: { name: 'Line' }, setData: { questLineName: 'Big Quest', itemList: [{ itemHash: 2 }, { itemHash: 3 }] } },
    2: { displayProperties: { name: 'Start', description: 'Go there.' }, inventory: { bucketTypeHash: bucket }, objectives: { questlineItemHash: 1 } },
    3: { displayProperties: { name: 'End', description: 'Finish.' }, inventory: { bucketTypeHash: bucket }, objectives: { questlineItemHash: 1, objectiveHashes: [9] } },
    4: { displayProperties: { name: 'Sword' } },
  },
  objectives: { 9: { progressDescription: 'Foes' } },
});

test('shows the current step, its progress, and notes for that step only', () => {
  const profile = {
    characterInventories: { data: { c: { items: [{ itemHash: 3, itemInstanceId: 'i', bucketHash: bucket, state: 2 }] } } },
    itemComponents: { objectives: { data: { i: { objectives: [{ objectiveHash: 9, progress: 4, completionValue: 10 }] } } } },
  };
  const notes = [
    { quest: 'big quest', step: 2, note: 'yes', source: 't' },
    { quest: 'Big Quest', step: 1, note: 'no', source: 't' },
  ];
  const [r] = buildQuests(profile, defs, { c: 'hunter' }, { notes, allSteps: true }).quests;
  assert.equal(r.quest, 'Big Quest');
  assert.deepEqual([r.step, r.stepCount, r.tracked], [2, 2, true]);
  assert.deepEqual(r.objectives, [{ task: 'Foes', progress: 4, goal: 10, done: false }]);
  assert.deepEqual(r.notes.map((n) => n.note), ['yes']);
  assert.equal(r.allSteps.length, 2);
  assert.equal(buildQuests(profile, defs, { c: 'hunter' }, { query: 'nothing' }).total, 0);
});
