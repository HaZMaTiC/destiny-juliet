import test from 'node:test';
import assert from 'node:assert/strict';
import { compactProgress } from '../src/lib/progress-defs.js';
import { buildTriumphs, buildChecklists, buildMilestones, nodePath } from '../src/lib/progress.js';

const defs = compactProgress({
  records: {
    1: { displayProperties: { name: 'Slayer', description: 'Defeat 100 foes.' }, parentNodeHashes: [20], objectiveHashes: [5], completionInfo: { ScoreValue: 10 } },
    2: { displayProperties: { name: 'Finisher', description: 'Finish it.' }, parentNodeHashes: [20], completionInfo: { ScoreValue: 5 } },
  },
  nodes: {
    10: { displayProperties: { name: 'Triumphs' }, parentNodeHashes: [] },
    20: { displayProperties: { name: 'Combat' }, parentNodeHashes: [10] },
  },
  checklists: { 7: { displayProperties: { name: 'Region Chests' }, entries: [{ hash: 71, displayProperties: { name: 'Chest A' } }, { hash: 72, displayProperties: { name: 'Chest B' } }] } },
  milestones: { 9: { displayProperties: { name: 'Weekly Bounty', description: 'Do it.' }, quests: { 91: { displayProperties: { name: 'Quest One' } } } } },
  objectives: { 5: { progressDescription: 'Foes' } },
});

const profile = {
  profileRecords: { data: { activeScore: 100, legacyScore: 50, lifetimeScore: 150, records: {
    1: { state: 4, objectives: [{ objectiveHash: 5, progress: 40, completionValue: 100 }] },
    2: { state: 0, objectives: [] },
  } } },
  profileProgression: { data: { checklists: { 7: { 71: true, 72: false } } } },
  characterProgressions: { data: { c1: { checklists: { 7: { 72: false } }, milestones: { 9: { order: 1, availableQuests: [{ questItemHash: 91, status: { started: true, stepObjectives: [{ objectiveHash: 5, progress: 3, completionValue: 10 }] } }] } } } } },
};

test('nodePath walks parents top first', () => {
  assert.deepEqual(nodePath(defs, 20), ['Triumphs', 'Combat']);
});

test('triumphs default to incomplete and show progress and path', () => {
  const t = buildTriumphs(profile, defs);
  assert.match(t, /Triumph score: active 100, legacy 50, lifetime 150/);
  assert.match(t, /1 complete, 1 incomplete/);
  assert.match(t, /Slayer \[incomplete\] \(10 pts\)/);
  assert.match(t, /Triumphs > Combat/);
  assert.match(t, /Progress: Foes 40\/100/);
  assert.doesNotMatch(t, /Finisher/);
  assert.match(buildTriumphs(profile, defs, { status: 'complete' }), /Finisher \[done, unclaimed\]/);
  assert.match(buildTriumphs(profile, defs, { status: 'all', query: 'slay' }), /1 match/);
});

test('checklists merge characters and list missing entries by name', () => {
  assert.match(buildChecklists(profile, defs), /Region Chests: 1\/2/);
  assert.match(buildChecklists(profile, defs, { name: 'region' }), /missing: Chest B/);
  assert.match(buildChecklists(profile, defs, { missingOnly: true }), /missing: Chest B/);
});

test('milestones resolve names and quest progress', () => {
  const m = buildMilestones(profile, defs, 'c1');
  assert.match(m, /Weekly Bounty/);
  assert.match(m, /Quest: Quest One \[in progress\] Foes 3\/10/);
  assert.match(buildMilestones(profile, defs, 'c1', { name: 'zzz' }), /No milestones matched/);
});
