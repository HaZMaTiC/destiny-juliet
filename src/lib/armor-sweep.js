// Ghost Armorer sweep: try every Armorer mod on each character's Ghost and record the Tier 5 vendor armor rolls.
// All game access is injected (deps), so the logic can be tested without Bungie.
export const STATS = ['Super', 'Health', 'Grenade', 'Class', 'Weapons', 'Melee'];
export const HEADER = ['mod', 'character', 'vendor', 'item', 'rarity', 'slot', 'super', 'health', 'grenade', 'class', 'weapons', 'melee', 'cost'];
export const CHARACTERS = ['hunter', 'titan', 'warlock'];

/** A Tier 5 roll is exactly 30, 25, and 20 in three stats, and 0 in the rest. */
export function isTier5(stats) {
  const v = STATS.map((s) => stats[s] ?? 0).sort((a, b) => b - a);
  return v.join() === '30,25,20,0,0,0';
}

const rollKey = (r) => `${r.item}:${STATS.map((s) => r.stats[s] ?? 0).join('/')}`;

/** vendor -> sorted roll string */
export function signature(rows) {
  const by = {};
  for (const r of rows) (by[r.vendor] ??= []).push(rollKey(r));
  for (const k of Object.keys(by)) by[k] = by[k].sort().join('|');
  return by;
}

const same = (a, b) => JSON.stringify(Object.entries(a).sort()) === JSON.stringify(Object.entries(b).sort());

/**
 * True when `sig` is not a cached copy of an earlier state: it matches no accepted snapshot, and every vendor
 * with four or more pieces differs from the last accepted one (guards against half-updated reads).
 */
export function isFresh(sig, rows, accepted) {
  if (!accepted.length) return true;
  if (accepted.some((a) => same(a, sig))) return false;
  const last = accepted[accepted.length - 1];
  const counts = {};
  for (const r of rows) counts[r.vendor] = (counts[r.vendor] ?? 0) + 1;
  return Object.keys(sig).every((v) => counts[v] < 4 || sig[v] !== last[v]);
}

/**
 * True when the last finished sweep still describes the shops: it covered every wanted character with the same
 * Ghost mod equipped, and each one's stock now matches that sweep's baseline.
 */
export function stillCurrent(last, originals, stock) {
  if (last?.status !== 'complete') return false;
  return Object.entries(originals).every(([c, o]) => {
    if (last.originals[c]?.mod !== o.mod || !stock[c]?.length) return false;
    const before = last.rows
      .filter((r) => r[0] === 'Baseline' && r[1] === c)
      .map((r) => ({ vendor: r[2], item: r[3], stats: Object.fromEntries(STATS.map((s, i) => [s, r[6 + i]])) }));
    return same(signature(before), signature(stock[c]));
  });
}

/** Retry a game call through short network drops (waits 5, 15, 30, 60, then 120 s). */
export async function retry(deps, fn) {
  for (const wait of [5_000, 15_000, 30_000, 60_000, 120_000]) {
    try {
      return await fn();
    } catch (err) {
      if (!/fetch failed|ECONN|ETIMEDOUT|ENOTFOUND|network|Bungie API 5\d\d|error (5|36|1672) /i.test(String(err?.message ?? err))) throw err;
      await deps.sleep(wait);
    }
  }
  return fn();
}

/**
 * How long matching reads must hold. Vendors with under four pieces (Xûr) can't be checked against the last
 * snapshot, and their reads have come back stale, so they are held longer.
 */
function holdFor(rows, opts) {
  const counts = {};
  for (const r of rows) counts[r.vendor] = (counts[r.vendor] ?? 0) + 1;
  return Object.values(counts).some((n) => n < 4) ? opts.smallHoldMs : opts.pollMs;
}

/** Poll one character's stock until it is fresh and matching reads have held long enough. */
export async function settle(deps, character, accepted, opts) {
  const started = deps.now();
  let prev = null;
  let since = 0;
  let rows = [];
  while (deps.now() - started <= opts.timeoutMs) {
    if (opts.stopped?.()) return null;
    rows = await retry(deps, () => deps.readStock(character));
    const sig = signature(rows);
    if (rows.length && isFresh(sig, rows, accepted)) {
      if (!prev || !same(prev, sig)) {
        prev = sig;
        since = deps.now();
      } else if (deps.now() - since >= holdFor(rows, opts)) return { rows, sig, confirmed: true };
    } else prev = null;
    await deps.sleep(opts.pollMs);
  }
  return { rows, sig: signature(rows), confirmed: false };
}

/**
 * Run (or resume) a sweep. `state` holds originals, the mod list, finished rows, and accepted signatures,
 * and is saved after every step. Original Ghost mods are restored however the run ends.
 */
export async function runSweep(deps, state, opts = {}) {
  const o = { pollMs: 7_000, smallHoldMs: 30_000, timeoutMs: 300_000, baselineMs: 90_000, ...opts };
  let roundStart = deps.now();
  const collect = async (label, results) => {
    CHARACTERS.filter((c) => state.originals[c]).forEach((c, i) => {
      const res = results[i];
      for (const r of res.rows) state.rows.push([label, c, r.vendor, r.item, r.rarity, r.slot, ...STATS.map((s) => r.stats[s] ?? 0), r.cost]);
      if (res.confirmed) (state.accepted[c] ??= []).push(res.sig);
      else state.unconfirmed.push(`${label} (${c})`);
    });
    state.done.push(label);
    (state.timings ??= []).push(Math.round((deps.now() - roundStart) / 1000));
    roundStart = deps.now();
    await deps.save(state);
  };
  const chars = CHARACTERS.filter((c) => state.originals[c]);
  // Time spent actually running; pauses between a failed or stopped run and its resume are not counted.
  state.segmentStart = deps.now();
  try {
    state.status = 'running';
    await deps.save(state);
    if (!state.done.includes('Baseline')) {
      // The first read may still reflect an earlier swap, so wait before trusting it.
      await deps.sleep(o.baselineMs);
      const res = await Promise.all(chars.map((c) => settle(deps, c, [], o)));
      if (res.includes(null)) throw new Error('stopped');
      await collect('Baseline', res);
    }
    for (const mod of state.mods) {
      if (state.done.includes(mod)) continue;
      if (o.stopped?.()) throw new Error('stopped');
      state.current = mod;
      await deps.save(state);
      for (const c of chars) await retry(deps, () => deps.setMod(c, mod));
      // A mod that was already equipped gives the baseline stock again, so the baseline does not count against it.
      const seen = (c) => (state.accepted[c] ?? []).slice(state.originals[c].mod === mod ? 1 : 0);
      const res = await Promise.all(chars.map((c) => settle(deps, c, seen(c), o)));
      if (res.includes(null)) throw new Error('stopped');
      await collect(mod, res);
    }
    state.status = 'complete';
  } catch (err) {
    state.status = err?.message === 'stopped' ? 'stopped' : 'failed';
    if (state.status === 'failed') state.error = String(err?.message ?? err);
  } finally {
    delete state.current;
    state.restoreFailed = [];
    for (const c of chars) {
      try {
        await retry(deps, () => deps.setMod(c, state.originals[c].mod));
      } catch (err) {
        state.restoreFailed.push(`${c}: ${state.originals[c].mod} (${err?.message ?? err})`);
      }
    }
    state.activeMs = (state.activeMs ?? 0) + deps.now() - state.segmentStart;
    delete state.segmentStart;
    await deps.save(state);
  }
  return state;
}

const csvCell = (v) => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
export const toCsv = (rows) => [HEADER, ...rows].map((r) => r.map(csvCell).join(',')).join('\n') + '\n';
