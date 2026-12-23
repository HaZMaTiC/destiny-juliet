/**
 * Armor set optimizer. Own implementation: depth-first search over one piece per slot with
 * a per-stat upper bound for pruning. Works on rows from buildArmorRows (live stats, so
 * masterwork and socketed plugs are already counted). Tuning and mod changes are not modeled,
 * except the optional Balanced Tuning rule (+6 to the three lowest stats of a masterworked piece).
 */
export const STATS = ['Weapons', 'Health', 'Class', 'Grenade', 'Super', 'Melee'];
export const SLOTS = ['Helmet', 'Gauntlets', 'Chest', 'Legs', 'Class Item'];
const CAP = 200;
const NODE_LIMIT = 4_000_000;

/** Stats of one piece as an array in STATS order, with Balanced Tuning applied when asked and allowed. */
export function pieceStats(row, { balancedTuning = false } = {}) {
  const v = STATS.map((s) => row.stats[s] ?? 0);
  if (balancedTuning && row.masterworked) {
    [...v.keys()].sort((a, b) => v[a] - v[b] || a - b).slice(0, 3).forEach((i) => (v[i] += 6));
  }
  return v;
}

/** Drops pieces another piece of the same slot beats or ties on every stat (and matches on exotic status). */
export function pruneDominated(pieces) {
  const keep = [];
  const sorted = [...pieces].sort((a, b) => b.v.reduce((x, y) => x + y, 0) - a.v.reduce((x, y) => x + y, 0));
  for (const p of sorted) {
    const beaten = keep.some((k) => k.exotic === p.exotic && k.v.every((x, i) => x >= p.v[i]));
    if (!beaten) keep.push(p);
  }
  return keep;
}

const tiersOf = (stats) => stats.map((x) => Math.min(Math.floor(Math.min(x, CAP) / 10), 20));

export function optimize(rows, opts = {}) {
  const {
    character, targets = {}, adjust = {}, exotic = 'any', balancedTuning = false,
    priority = [], limit = 5, locations,
  } = opts;
  const classOk = (r) => !character || r.classType === character || r.classType === 'Any';
  let pool = rows.filter((r) => classOk(r) && SLOTS.includes(r.slot) && !/Postmaster/.test(r.location));
  if (locations?.length) pool = pool.filter((r) => locations.some((l) => r.location.toLowerCase().startsWith(l)));
  const exoticQ = exotic !== 'any' && exotic !== 'none' ? exotic.toLowerCase() : null;

  const bySlot = {};
  for (const s of SLOTS) {
    let list = pool.filter((r) => r.slot === s).map((r) => ({ row: r, v: pieceStats(r, { balancedTuning }), exotic: r.rarity === 'Exotic' }));
    if (exotic === 'none') list = list.filter((p) => !p.exotic);
    if (exoticQ) list = list.filter((p) => !p.exotic || p.row.name.toLowerCase().includes(exoticQ));
    bySlot[s] = pruneDominated(list);
  }
  const missing = SLOTS.filter((s) => !bySlot[s].length);
  if (missing.length) return { combos: [], searched: 0, truncated: false, missing, counts: counts(bySlot) };

  // Try strong pieces first so good sets are found early and the bound bites sooner.
  for (const s of SLOTS) bySlot[s].sort((a, b) => b.v.reduce((x, y) => x + y, 0) - a.v.reduce((x, y) => x + y, 0));
  const order = [...SLOTS].sort((a, b) => bySlot[a].length - bySlot[b].length);
  const need = STATS.map((s) => (targets[s] ?? 0) - (adjust[s] ?? 0));
  // best[i][k] = max stat k obtainable from slots order[i..]
  const best = order.map((_, i) => STATS.map((_, k) => order.slice(i).reduce((sum, s) => sum + Math.max(...bySlot[s].map((p) => p.v[k])), 0)));
  best.push(STATS.map(() => 0));
  // bestTot[i] = max total (all stats) obtainable from slots order[i..]; a tighter bound than the per-stat one.
  const bestTot = order.map((_, i) => order.slice(i).reduce((sum, s) => sum + Math.max(...bySlot[s].map((p) => p.v.reduce((x, y) => x + y, 0))), 0));
  bestTot.push(0);

  const prio = priority.map((s) => STATS.indexOf(s)).filter((i) => i >= 0);
  const results = [];
  let nodes = 0;
  let truncated = false;
  const cur = [];
  const sum = STATS.map(() => 0);
  const score = (tot) => {
    const t = tiersOf(tot.map((x, k) => x + (adjust[STATS[k]] ?? 0)));
    return [prio.reduce((a, k) => a + t[k], 0), t.reduce((a, b) => a + b, 0), tot.reduce((a, b) => a + b, 0)];
  };
  const better = (a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];

  function dfs(i, exoticUsed) {
    if (truncated) return;
    if (i === order.length) {
      if (exoticQ && !cur.some((p) => p.exotic)) return;
      const sc = score(sum);
      if (results.length < limit || better(sc, results[results.length - 1].sc) > 0) {
        results.push({ sc, pieces: [...cur], total: [...sum] });
        results.sort((x, y) => better(y.sc, x.sc));
        if (results.length > limit) results.pop();
      }
      return;
    }
    for (const p of bySlot[order[i]]) {
      if (++nodes > NODE_LIMIT) { truncated = true; return; }
      if (p.exotic && exoticUsed) continue;
      let ok = true;
      for (let k = 0; k < 6; k++) {
        sum[k] += p.v[k];
      }
      for (let k = 0; k < 6; k++) if (sum[k] + best[i + 1][k] < need[k]) { ok = false; break; }
      if (ok && results.length >= limit) {
        // Branch and bound: skip when even the best case cannot beat the worst kept set.
        const ub = STATS.map((_, k) => sum[k] + best[i + 1][k]);
        const sc = score(ub);
        const totUb = sum.reduce((a, b) => a + b, 0) + bestTot[i + 1];
        const adj = Object.values(adjust).reduce((a, b) => a + Math.max(b, 0), 0);
        sc[1] = Math.min(sc[1], Math.floor((totUb + adj) / 10));
        sc[2] = Math.min(sc[2], totUb);
        if (better(sc, results[results.length - 1].sc) <= 0) ok = false;
      }
      if (ok) {
        cur.push(p);
        dfs(i + 1, exoticUsed || p.exotic);
        cur.pop();
      }
      for (let k = 0; k < 6; k++) sum[k] -= p.v[k];
    }
  }
  dfs(0, false);
  const combos = results.map((r) => ({
    pieces: SLOTS.map((s) => r.pieces[order.indexOf(s)].row),
    totals: r.total.map((x, k) => x + (adjust[STATS[k]] ?? 0)),
    score: r.sc,
  }));
  return { combos, searched: nodes, truncated, missing: [], counts: counts(bySlot) };
}

const counts = (bySlot) => Object.fromEntries(Object.entries(bySlot).map(([s, l]) => [s, l.length]));

export function formatResult(res, opts = {}) {
  const { targets = {}, adjust = {}, balancedTuning = false } = opts;
  if (res.missing.length) return `No candidate pieces for: ${res.missing.join(', ')}. Check the class and exotic filters.`;
  const head = [
    `Candidates after pruning: ${SLOTS.map((s) => `${s} ${res.counts[s]}`).join(', ')}. ${res.combos.length} set(s) found${res.truncated ? ' (search hit its limit, results may miss better sets; add targets to narrow it)' : ''}.`,
    Object.keys(targets).length ? `Targets: ${Object.entries(targets).map(([k, v]) => `${k} ${v}`).join(', ')}.` : '',
    Object.keys(adjust).length ? `Fragment/other adjustment applied: ${Object.entries(adjust).map(([k, v]) => `${k} ${v > 0 ? '+' : ''}${v}`).join(', ')}.` : '',
    balancedTuning ? 'Balanced Tuning assumed on masterworked pieces (+6 to the three lowest stats).' : 'Live stats only (tuning not modeled).',
  ].filter(Boolean);
  if (!res.combos.length) return [...head, 'No set meets the targets.'].join('\n');
  const out = res.combos.map((c, i) => {
    const tiers = tiersOf(c.totals);
    const stats = STATS.map((s, k) => `${s} ${c.totals[k]} (T${tiers[k]})`).join(', ');
    const waste = c.totals.reduce((a, x) => a + (x % 10), 0);
    const pcs = c.pieces.map((p) => `  ${p.slot}: ${p.name}${p.rarity === 'Exotic' ? ' [Exotic]' : ''} (${p.location}${p.locked ? ', locked' : ''}${p.tuned ? `, tuned ${p.tuned}` : ''}) id:${p.itemId}`);
    return [`#${i + 1}  ${stats}; tier sum ${tiers.reduce((a, b) => a + b, 0)}, wasted ${waste}`, ...pcs].join('\n');
  });
  return [...head, '', ...out].join('\n');
}
