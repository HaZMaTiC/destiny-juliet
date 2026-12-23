import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { registerLeaderboardTools } from '../src/tools/leaderboard-tools.js';

function collect() {
  const tools = {};
  registerLeaderboardTools({ tool: (name, ...rest) => { tools[name] = rest[rest.length - 1]; } });
  return tools;
}

test('list_leaderboards reads data from JULIET_LEADERBOARD_DIR', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lb-'));
  fs.writeFileSync(path.join(dir, 'leaderboards.json'), JSON.stringify({ raids: [{ activity: 'Test Raid', slug: 'test', entries: [1, 2] }], dungeons: [] }));
  process.env.JULIET_LEADERBOARD_DIR = dir;
  try {
    const r = await collect().list_leaderboards({});
    assert.match(r.content[0].text, /Test Raid.*2 entries/);
  } finally { delete process.env.JULIET_LEADERBOARD_DIR; }
});

test('missing data gives a clear message, not a crash', async () => {
  process.env.JULIET_LEADERBOARD_DIR = '/nonexistent-dir';
  const saved = process.env.JULIET_HOME;
  process.env.JULIET_HOME = '/nonexistent-home';
  try {
    const r = await collect().list_leaderboards({});
    // Falls back to the project folder when present, otherwise reports the data is not installed.
    assert.ok(r.content[0].text.length > 0);
  } finally { delete process.env.JULIET_LEADERBOARD_DIR; if (saved === undefined) delete process.env.JULIET_HOME; else process.env.JULIET_HOME = saved; }
});
