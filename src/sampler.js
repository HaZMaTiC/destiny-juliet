#!/usr/bin/env node
// Standalone popularity sampler for a server. Needs only BUNGIE_API_KEY (no sign-in).
//   node src/sampler.js run    [--players N] [--newest ACTIVITY_ID] [--lag HOURS] [--publish FILE] [--mirror DIR]   (--newest only on the first run)
//   node src/sampler.js publish <file>   (counts only; run --publish does this hourly)
//   node src/sampler.js report <weapon name> | top | status | links | backup <file>
// Data folder: --data DIR, else JULIET_DATA, else <JULIET home>/data. The key is read from the environment or DATA/.env.
import fs from 'node:fs';
import path from 'node:path';
import { loadEnvFile } from './env.js';
import { resolveCache, resolveHome } from './config.js';
import { DefsCache } from './lib/defs.js';
import { equippedWeapons } from './tools/popularity-tools.js';
import { itemName } from './lib/common.js';
import { rankEffective } from './lib/effectiveness.js';
import { findAnchor, killRanking, killRows, newState, runSample } from './lib/popularity.js';
import { openSampleDb } from './lib/sample-db.js';

const args = process.argv.slice(2);
const flag = (name) => {
  const i = args.indexOf(name);
  return i < 0 ? undefined : args.splice(i, 2)[1];
};
const dir = flag('--data') ?? process.env.JULIET_DATA ?? path.join(resolveHome(), 'data');
// A chosen data folder keeps its cache beside it; the standard one uses the caches folder.
const cacheDir = dir === path.join(resolveHome(), 'data') && process.platform === 'darwin' ? path.join(path.dirname(resolveCache()), 'collector') : path.join(dir, 'cache');
const players = Number(flag('--players') ?? 1000000);
const newest = flag('--newest');
const publishTo = flag('--publish');
const mirrorTo = flag('--mirror');
// Runs are read from about this long ago: long enough for most raids to have finished, short enough that gear has not changed much.
const lag = Number(flag('--lag') ?? 3) * 3600;
const [command = 'status', ...rest] = args;

// Only the collector creates a database; elsewhere an empty one would look like lost data.
if (command !== 'run' && !fs.existsSync(path.join(dir, 'samples.db'))) {
  console.error(`No database in ${dir}. Run this on the machine that collects.`);
  process.exit(1);
}
fs.mkdirSync(dir, { recursive: true });
const db = openSampleDb(path.join(dir, 'samples.db'));
const print = (x) => console.log(JSON.stringify(x, null, 1));

if (command === 'status') print(db.loadState() ?? 'No sample yet.');
else if (command === 'report') print(db.report(rest.join(' ')));
else if (command === 'links') print(db.linkCheck());
else if (command === 'top') print(db.mostUsed());
else if (command === 'kills') print(killRanking({ kills: db.killTotals() }, rest.join(' ')));
else if (command === 'effective') {
  loadEnvFile(path.join(dir, '.env'));
  const d = await new DefsCache(process.env.BUNGIE_API_KEY, cacheDir).get();
  print(rankEffective(db.effectiveness(), d.weapons, { query: rest.join(' ') }));
} else if (command === 'publish') db.publish(path.resolve(rest[0]));
else if (command === 'backup') db.backup(path.resolve(rest[0]));
else if (command === 'run') await run();
else {
  console.error('Commands: run, status, links, report <weapon>, top, kills [weapon], effective [weapon], publish <file>, backup <file>');
  process.exitCode = 1;
}

async function run() {
  loadEnvFile(path.join(dir, '.env'));
  const apiKey = process.env.BUNGIE_API_KEY;
  if (!apiKey) throw new Error(`BUNGIE_API_KEY is not set (put it in ${path.join(dir, '.env')})`);
  let state = db.loadState();
  if (!state) {
    if (!/^\d+$/.test(newest ?? '')) throw new Error('The first run needs --newest <recent activity instance id>.');
    state = newState(newest, players, 2000000);
  }
  state.target = players;
  state.seen = db.keys();

  const get = async (endpoint) => {
    const res = await fetch(`https://www.bungie.net/Platform${endpoint}`, { headers: { 'X-API-Key': apiKey }, signal: AbortSignal.timeout(30000) });
    const body = await res.json();
    if (body.ErrorCode !== 1) throw new Error(`Bungie API error ${body.ErrorCode} ${body.ErrorStatus}`);
    return body.Response;
  };
  const d = await new DefsCache(apiKey, cacheDir).get();

  let stop = false;
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => (stop = true));
  // A failed publish is logged and never stops the collection.
  const publish = () => {
    if (!publishTo) return;
    try {
      db.publish(path.resolve(publishTo));
    } catch (err) {
      console.error(`Publish failed: ${err.message}`);
    }
  };
  // Checked hourly; a failed backup is logged and never stops the collection.
  const backup = () => {
    try {
      db.dailyBackup(path.join(dir, 'backups'));
      if (mirrorTo) db.mirrorBackups(path.join(dir, 'backups'), path.resolve(mirrorTo));
    } catch (err) {
      console.error(`Backup failed: ${err.message}`);
    }
  };
  const timer = setInterval(() => {
    publish();
    backup();
  }, 3600000);
  setTimeout(backup, 180000).unref();
  setTimeout(publish, 120000).unref();
  const outcome = await runSample({
    state,
    keepSeen: false,
    // Walk back one activity at a time from the first id, so the run never repeats or runs out.
    pick: () => (state.cursor = (state.cursor ?? -1) + 1),
    save: db.saveState,
    record: db.record,
    onReport: (id, activity, report) => db.recordKills(id, activity, killRows(report, (hash) => itemName(d, hash))),
    onHidden: db.hidden,
    shouldStop: () => stop,
    getReport: (id) => get(`/Destiny2/Stats/PostGameCarnageReport/${id}/`),
    // Errors are thrown, not swallowed, so throttling is never counted as a hidden profile.
    getWeapons: async (type, id, characterId) =>
      equippedWeapons(await get(`/Destiny2/${type}/Profile/${id}/?components=205,305`), d).filter((w) => w.characterId === characterId),
    pause: 100,
    maxAge: lag + 3600,
    refresh: (from) => findAnchor((id) => get(`/Destiny2/Stats/PostGameCarnageReport/${id}/`), from, Date.now() / 1000 - lag),
  });
  clearInterval(timer);
  publish();
  console.log(outcome);
  db.close();
  if (outcome === 'too many errors') process.exitCode = 1;
}
