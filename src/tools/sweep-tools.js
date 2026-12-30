/** armor_sweep: runs the Ghost Armorer vendor sweep as a background job inside the server. */
import fs from 'node:fs';
import path from 'node:path';
import { authedGet, authedPost } from '../api/authed.js';
import { mergePlugSets } from '../lib/sockets.js';
import { ARMOR_BUCKETS, CLASS_NAME, CLASS_TYPE, describeError, errorResult, itemName, sleep, text } from '../lib/common.js';
import { CHARACTERS, STATS, isTier5, runSweep, stillCurrent, toCsv } from '../lib/armor-sweep.js';

const GHOST_BUCKET = 4023194814;

export function registerSweepTools(server, oauth, apiKey, inventory, defs, sockets, stateDir, exportDir) {
  const stateFile = path.join(stateDir, 'state.json');
  let running = false;
  let stop = false;
  const load = () => {
    try {
      return JSON.parse(fs.readFileSync(stateFile, 'utf8'));
    } catch {
      return null;
    }
  };

  async function connect() {
    const [d, m, p] = await Promise.all([defs.get(), inventory.getMembership(), inventory.getProfileRaw([200, 205, 305])]);
    const base = `/Destiny2/${m.membershipType}/Profile/${m.membershipId}`;
    const ghosts = {};
    for (const c of CHARACTERS) {
      const cid = Object.entries(p.characters?.data ?? {}).find(([, x]) => x.classType === CLASS_TYPE[c])?.[0];
      if (!cid) continue;
      const ghost = (p.characterEquipment?.data?.[cid]?.items ?? []).find((i) => i.bucketHash === GHOST_BUCKET);
      if (!ghost?.itemInstanceId) continue;
      const r = await authedGet(oauth, apiKey, `${base}/Item/${ghost.itemInstanceId}/?components=305,310`);
      const cands = await sockets.candidates(ghost.itemHash, r.reusablePlugs?.data?.plugs, mergePlugSets(p, cid));
      for (const [index, list] of cands) {
        const mods = new Map();
        for (const h of list) if (/ Armorer$/.test(itemName(d, h))) mods.set(itemName(d, h), h);
        if (!mods.size) continue;
        const current = r.sockets?.data?.sockets?.[index]?.plugHash;
        ghosts[c] = { cid, itemId: ghost.itemInstanceId, index, mods, current, currentName: itemName(d, current) };
      }
    }
    const byName = new Map();
    for (const g of Object.values(ghosts)) for (const [n, h] of g.mods) byName.set(n, h);

    async function setMod(c, name) {
      const g = ghosts[c];
      const hash = name === g.original?.mod ? g.original.hash : g.mods.get(name);
      try {
        await authedPost(oauth, apiKey, '/Destiny2/Actions/Items/InsertSocketPlugFree/', {
          plug: { socketIndex: g.index, socketArrayType: 0, plugItemHash: hash },
          itemId: g.itemId,
          characterId: g.cid,
          membershipType: m.membershipType,
        });
      } catch (err) {
        if (!/1679|DestinySocketAlreadyHasPlug/.test(String(err))) throw new Error(describeError(err));
      }
      await sleep(600);
    }

    async function readStock(c) {
      const url = `${base}/Character/${ghosts[c].cid}/Vendors/`;
      const r = await authedGet(oauth, apiKey, `${url}?components=400,402,304`);
      const out = [];
      for (const [vh, v] of Object.entries(r.vendors?.data ?? {})) {
        if (v.enabled === false) continue;
        const sales = r.sales?.data?.[vh]?.saleItems ?? {};
        const armor = Object.entries(sales).filter(([, s]) => {
          const g = d.gear[String(s.itemHash)];
          return g && ARMOR_BUCKETS[g[3]] && CLASS_NAME[g[2]]?.toLowerCase() === c;
        });
        if (!armor.length) continue;
        let comps = r.itemComponents?.[vh];
        if (!comps) comps = (await authedGet(oauth, apiKey, `${url}${vh}/?components=400,402,304`)).itemComponents;
        for (const [idx, s] of armor) {
          const g = d.gear[String(s.itemHash)];
          const stats = {};
          for (const x of Object.values(comps?.stats?.data?.[idx]?.stats ?? {})) {
            const n = d.stats[String(x.statHash)];
            if (STATS.includes(n)) stats[n] = x.value;
          }
          if (!isTier5(stats)) continue;
          out.push({
            vendor: d.vendors[vh] ?? `Vendor ${vh}`,
            item: itemName(d, s.itemHash),
            rarity: g[4],
            slot: g[1],
            stats,
            cost: (s.costs ?? []).map((x) => `${x.quantity} ${itemName(d, x.itemHash)}`).join(' + '),
          });
        }
      }
      return out;
    }
    return { ghosts, byName, setMod, readStock };
  }

  function report(state) {
    if (!state) return 'No sweep has been run.';
    const total = state.mods.length + 1;
    const live = running && state.segmentStart ? Date.now() - state.segmentStart : 0;
    const mins = Math.round(((state.activeMs ?? 0) + live) / 60000);
    const avg = state.timings?.length ? Math.round(state.timings.reduce((a, b) => a + b, 0) / state.timings.length) : 0;
    const status = state.status === 'running' && !running ? 'interrupted (start again to resume)' : state.status;
    return [
      `Armor sweep: ${status}. ${state.done.length} of ${total} rounds done, ${mins} min of running${avg ? `, ${avg} s per round` : ''}.`,
      ...(running && state.current ? [`Now testing: ${state.current}`] : []),
      ...(state.error ? [`Error: ${state.error}`] : []),
      ...(state.unconfirmed.length ? [`Unconfirmed reads (stock never visibly updated): ${state.unconfirmed.join(', ')}`] : []),
      ...(state.restoreFailed?.length ? [`RESTORE FAILED, fix in game or use action restore: ${state.restoreFailed.join('; ')}`] : []),
      ...(state.file ? [`Results (${state.rows.length} rows): ${state.file}`] : []),
    ].join('\n');
  }

  server.tool('armor_sweep', async ({ action = 'status', dryRun = true, fresh = false, characters }) => {
    try {
      if (action === 'status') return text(report(load()));
      if (action === 'stop') {
        stop = true;
        return text(running ? 'Stopping. Ghost mods will be restored; check status.' : 'No sweep is running.');
      }
      if (running) return text('A sweep is already running. Use action status or stop.', true);
      const old = load();
      const game = await connect();
      if (action === 'restore') {
        if (!old) return text('No saved originals to restore.', true);
        for (const [c, o] of Object.entries(old.originals)) {
          game.ghosts[c].original = o;
          await game.setMod(c, o.mod);
        }
        old.restoreFailed = [];
        fs.writeFileSync(stateFile, JSON.stringify(old));
        return text(`Restored: ${Object.entries(old.originals).map(([c, o]) => `${c} ${o.mod}`).join(', ')}.`);
      }
      const wanted = String(characters ?? '').toLowerCase();
      if (!/hunter|titan|warlock/.test(wanted)) return text('Ask the player which characters to check (hunter, titan, warlock), then pass them as characters.', true);
      const chars = CHARACTERS.filter((c) => wanted.includes(c) && game.ghosts[c]);
      if (!chars.length) return text('No equipped Ghost with Armorer mods was found on those characters.', true);
      // An unfinished run keeps its originals: the Ghosts may still hold a test mod.
      const dirty = Boolean(old && (old.restoreFailed?.length || old.status === 'running'));
      if (dirty && Object.keys(old.originals).some((c) => !chars.includes(c)))
        return text('The last run did not restore every Ghost. Use action restore first.', true);
      const resume = !fresh && old && old.status !== 'complete' && Date.now() - old.started < 6 * 3600_000 && chars.join() === Object.keys(old.originals).join();
      const originals = Object.fromEntries(chars.map((c) => [c, (resume || dirty) && old.originals[c]
        ? old.originals[c]
        : { mod: game.ghosts[c].currentName, hash: game.ghosts[c].current }]));
      for (const c of chars) game.ghosts[c].original = originals[c];
      const mods = [...game.byName.keys()].filter((n) => chars.every((c) => game.ghosts[c].mods.has(n)));
      if (!fresh && !resume && old?.status === 'complete') {
        const stock = Object.fromEntries(await Promise.all(chars.map(async (c) => [c, await game.readStock(c)])));
        if (stillCurrent(old, originals, stock))
          return text([
            `Vendor stock is unchanged since the sweep of ${new Date(old.started).toISOString()}, so there is nothing new to sweep.`,
            ...(old.file ? [`Those results: ${old.file}`] : []),
            'Set fresh to true to sweep anyway.',
          ].join('\n'));
      }
      if (dryRun)
        return text([
          `Dry run: ${resume ? 'would resume' : 'would sweep'} ${mods.length} Armorer mods on ${chars.join(', ')}.`,
          `Restores afterwards: ${chars.map((c) => `${c} ${originals[c].mod}`).join(', ')}.`,
          `Mods: ${mods.join(', ')}`,
        ].join('\n'));
      const state = resume ? old : { started: Date.now(), originals, mods, done: [], rows: [], accepted: {}, unconfirmed: [] };
      delete state.error;
      delete state.ended;
      fs.mkdirSync(stateDir, { recursive: true, mode: 0o700 });
      const deps = {
        setMod: game.setMod,
        readStock: game.readStock,
        sleep,
        now: Date.now,
        save: async (s) => fs.writeFileSync(stateFile, JSON.stringify(s), { mode: 0o600 }),
      };
      running = true;
      stop = false;
      runSweep(deps, state, { stopped: () => stop })
        .then((s) => {
          s.ended = Date.now();
          if (s.rows.length) {
            fs.mkdirSync(exportDir, { recursive: true });
            const stamp = new Date(s.started).toISOString().slice(0, 16).replace(/[:T]/g, '-');
            s.file = path.join(exportDir, `armorer-sweep-${stamp}.csv`);
            fs.writeFileSync(s.file, toCsv(s.rows));
          }
          return deps.save(s);
        })
        .catch((err) => process.stderr.write(`[juliet] armor sweep: ${err?.message ?? err}\n`))
        .finally(() => {
          running = false;
        });
      return text(`Sweep started (${mods.length} mods, ${chars.join(', ')}). Stay in orbit, a social space, or offline. Check with action status.`);
    } catch (err) {
      return errorResult(err);
    }
  });
}
