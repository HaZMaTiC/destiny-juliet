/** get_equipped_perks: read-only look at the weapon perks another player has equipped (public profile data). */
import fs from 'node:fs';
import path from 'node:path';
import { authedGet } from '../api/authed.js';
import { killRanking, mostUsed, newState, runSample, weaponReport } from '../lib/popularity.js';
import { rankEffective } from '../lib/effectiveness.js';
import { cleanId, errorResult, itemName, text } from '../lib/common.js';

const SLOTS = { 1498876634: 'Kinetic', 2465295065: 'Energy', 953998645: 'Power' };
const PERK_TYPE = /trait|barrel|sight|magazine|battery|arrow|string|haft|blade|guard|launcher|scope|bolt|intrinsic|grip|stock|rail|perk/i;

export function equippedWeapons(profile, d) {
  const out = [];
  for (const [characterId, eq] of Object.entries(profile.characterEquipment?.data ?? {})) {
    for (const item of eq.items ?? []) {
      const slot = SLOTS[item.bucketHash];
      if (!slot) continue;
      const sockets = profile.itemComponents?.sockets?.data?.[item.itemInstanceId]?.sockets ?? [];
      const perks = sockets
        .filter((s) => s.plugHash && PERK_TYPE.test(d.plugs[String(s.plugHash)]?.t ?? ''))
        .map((s) => itemName(d, s.plugHash));
      const traits = sockets.filter((s) => /^(enhanced )?trait$/i.test(d.plugs[String(s.plugHash)]?.t ?? '')).map((s) => itemName(d, s.plugHash));
      out.push({ characterId, slot, weapon: itemName(d, item.itemHash), itemHash: item.itemHash, perks, traits });
    }
  }
  return out;
}

export function registerPopularityTools(server, oauth, apiKey, defs, stateDir, exportDir) {
  const published = path.join(exportDir, 'popularity-summary.json');
  const file = path.join(stateDir, 'state.json');
  let running = false;
  let stop = false;
  let live = null;
  let outcome = null;
  const load = () => (fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null);
  const save = (state) => {
    fs.mkdirSync(stateDir, { recursive: true });
    fs.writeFileSync(`${file}.tmp`, JSON.stringify(state));
    fs.renameSync(`${file}.tmp`, file);
  };
  const get = (endpoint) => authedGet(oauth, apiKey, endpoint);

  server.tool('popularity_sample', async ({ action = 'status', players = 2000, newestActivityId, weapon }) => {
    try {
      if (action === 'start') {
        if (running) return text('A sample is already running.');
        const d = await defs.get();
        live = load();
        if (!live) {
          if (!/^\d+$/.test(newestActivityId ?? '')) return text('A first run needs newestActivityId, a recent activity instance id.', true);
          live = newState(newestActivityId, players, 2000000);
        }
        live.target = players;
        running = true;
        stop = false;
        outcome = null;
        runSample({
          state: live,
          save,
          shouldStop: () => stop,
          getReport: (id) => get(`/Destiny2/Stats/PostGameCarnageReport/${id}/`),
          getWeapons: async (type, id, characterId) => {
            try {
              const p = await get(`/Destiny2/${type}/Profile/${id}/?components=205,305`);
              return equippedWeapons(p, d).filter((w) => w.characterId === characterId);
            } catch {
              return [];
            }
          },
          pause: 100,
        }).then((r) => (outcome = r), (e) => (outcome = `failed: ${e.message}`)).finally(() => (running = false));
        return text('Sampling started in the background. Use action "status".');
      }
      if (action === 'stop') {
        stop = true;
        return text('Stopping. Progress is saved.');
      }
      if (action === 'effective') {
        if (!fs.existsSync(published)) return text('No collector summary yet.');
        const summary = JSON.parse(fs.readFileSync(published, 'utf8'));
        const d = await defs.get();
        return text(JSON.stringify({ generatedAt: summary.generatedAt, note: 'Add clear only, not boss damage. Minimum 30 uses.', results: rankEffective(summary.effectiveness ?? [], d.weapons, { query: weapon ?? '', limit: weapon ? 5 : 3 }) }, null, 1));
      }
      // The always-on collector's summary wins over this machine's own sample for reading results.
      if (action === 'report' || action === 'top') {
        const source = fs.existsSync(published) ? JSON.parse(fs.readFileSync(published, 'utf8')) : (live ?? load());
        if (!source) return text('No sample yet.');
        const info = { source: source.generatedAt ? 'collector summary' : 'local sample', generatedAt: source.generatedAt, players: source.players };
        return text(JSON.stringify({ ...info, equipped: action === 'top' ? mostUsed(source) : weaponReport(source, weapon ?? ''), byKills: killRanking(source, action === 'top' ? '' : (weapon ?? ''), action === 'top' ? 25 : 5) }, null, 1));
      }
      const state = live ?? load();
      if (!state) return text('No sample yet.');
      const { reports, matched, players: n, hidden, errors, target } = state;
      return text(JSON.stringify({ running, outcome, players: n, target, reportsRead: reports, raidOrDungeon: matched, hidden, errors, weapons: Object.keys(state.weapons).length }, null, 1));
    } catch (err) {
      return errorResult(err);
    }
  });

  server.tool('get_equipped_perks', async ({ membershipType, membershipId }) => {
    try {
      const [d, p] = await Promise.all([
        defs.get(),
        authedGet(oauth, apiKey, `/Destiny2/${membershipType}/Profile/${cleanId(membershipId)}/?components=200,205,305`),
      ]);
      const list = equippedWeapons(p, d);
      if (!list.length) return text('No equipped weapons returned (the profile may hide them).');
      const noPerks = list.filter((w) => !w.perks.length).length;
      return text(JSON.stringify({ weapons: list.length, withoutPerkData: noPerks, list }, null, 1));
    } catch (err) {
      return errorResult(err);
    }
  });
}
