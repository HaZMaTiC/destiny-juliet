/**
 * Add-clear effectiveness from stored kill rows. Kept separate from popularity and from boss damage.
 * For each use: the weapon's share of that player's own weapon kills (so player skill cancels out), and kills per minute of the run.
 */
export const MIN_SECONDS = 300;
export const MIN_RUN_KILLS = 20;
const AMMO = { 1: 'Primary', 2: 'Special', 3: 'Heavy' };
const SLOT = { 1498876634: 'Kinetic', 2465295065: 'Energy', 953998645: 'Power' };

/** Rows must arrive ordered by report and position, one row per weapon used. Short or near-empty runs are skipped. */
export function aggregateRuns(rows) {
  const totals = new Map();
  let run = [];
  let key = null;
  const close = () => {
    const runKills = run.reduce((sum, r) => sum + r.kills, 0);
    if (runKills >= MIN_RUN_KILLS) {
      for (const r of run) {
        const id = `${r.activity}|${r.item_hash}`;
        const e = totals.get(id) ?? { activity: r.activity, itemHash: r.item_hash, weapon: r.name, uses: 0, share: 0, kills: 0, seconds: 0 };
        e.uses++;
        e.share += r.kills / runKills;
        e.kills += r.kills;
        e.seconds += r.seconds;
        totals.set(id, e);
      }
    }
    run = [];
  };
  for (const r of rows) {
    if (!r.completed || !(r.seconds >= MIN_SECONDS)) continue;
    const k = `${r.report}|${r.position}`;
    if (k !== key) { close(); key = k; }
    run.push(r);
  }
  close();
  return [...totals.values()].map(({ share, kills, seconds, ...e }) => ({ ...e, shareOfOwnKills: share / e.uses, killsPerMinute: (60 * kills) / seconds }));
}

/** Ranks weapons only against others with the same activity, slot, and ammo type, and only past a minimum number of uses. */
export function rankEffective(rows, weaponDefs, { query = '', minUses = 30, limit = 10 } = {}) {
  const groups = {};
  for (const r of rows) {
    const def = weaponDefs[String(r.itemHash)];
    if (!def || r.uses < minUses) continue;
    const group = `${r.activity}: ${SLOT[def.b] ?? 'Other'} ${AMMO[def.a] ?? 'Other'}`;
    (groups[group] ??= []).push(r);
  }
  const q = query.toLowerCase();
  const out = {};
  for (const [group, list] of Object.entries(groups).sort()) {
    const hits = list
      .sort((a, b) => b.shareOfOwnKills - a.shareOfOwnKills)
      .map((r, i) => ({
        rank: `${i + 1} of ${list.length}`,
        weapon: r.weapon,
        uses: r.uses,
        shareOfOwnKills: `${(100 * r.shareOfOwnKills).toFixed(1)}%`,
        killsPerMinute: Number(r.killsPerMinute.toFixed(2)),
      }))
      .filter((r) => r.weapon.toLowerCase().includes(q))
      .slice(0, limit);
    if (hits.length) out[group] = hits;
  }
  return out;
}
