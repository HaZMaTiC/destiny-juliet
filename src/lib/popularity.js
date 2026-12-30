/** Popularity sampling: count the weapon perks used by players found in random recent raid and dungeon reports. */
import { createHash, randomInt } from 'node:crypto';

const ACTIVITY = { 4: 'raid', 82: 'dungeon' };
export const newState = (newestId, target, window) => ({ newestId: String(newestId), window, target, reports: 0, matched: 0, players: 0, hidden: 0, errors: 0, seen: [], weapons: {} });
export const playerKey = (id) => createHash('sha256').update(String(id)).digest('hex').slice(0, 16);
export const activityOf = (pgcr) => (pgcr.activityDetails?.modes ?? []).map((m) => ACTIVITY[m]).find(Boolean) ?? null;

export function addWeapons(state, activity, weapons) {
  for (const w of weapons) {
    const e = ((state.weapons[w.weapon] ??= {})[activity] ??= { users: 0, perks: {}, combos: {} });
    e.users++;
    for (const p of new Set(w.perks)) e.perks[p] = (e.perks[p] ?? 0) + 1;
    if (w.traits.length >= 2) {
      const combo = w.traits.slice(0, 2).join(' + ');
      e.combos[combo] = (e.combos[combo] ?? 0) + 1;
    }
  }
}

/** Runs until the player target, a stop request, or too many failures in a row. */
export async function runSample({ state, getReport, getWeapons, save, shouldStop, concurrency = 6, pick = () => randomInt(state.window), pause = 0,
  record = (key, activity, weapons) => addWeapons(state, activity, weapons), onHidden = () => {}, keepSeen = true,
  onReport = () => {}, maxAge = 0, refresh = null }) {
  const flush = () => { if (keepSeen) state.seen = [...seen]; save(state); };
  const seen = new Set(state.seen);
  const tried = new Set();
  let failures = 0;
  let sinceSave = 0;
  let refreshedAt = 0;
  // Walks forward to newer reports once the ones being read are too old, so gear lookups stay close to the run.
  const reanchor = async (report) => {
    const started = Date.parse(report.period) / 1000;
    if (!refresh || !started || Date.now() / 1000 - started <= maxAge || Date.now() - refreshedAt < 600000) return;
    refreshedAt = Date.now();
    const newest = await refresh(state.newestId);
    if (BigInt(newest) > BigInt(state.newestId)) {
      state.newestId = String(newest);
      state.cursor = null;
    }
  };
  const done = () => state.players >= state.target || shouldStop() || failures >= 50;
  async function worker() {
    while (!done()) {
      const id = (BigInt(state.newestId) - BigInt(pick())).toString();
      if (tried.has(id)) continue;
      tried.add(id);
      try {
        const report = await getReport(id);
        state.reports++;
        failures = 0;
        await reanchor(report);
        const activity = activityOf(report);
        if (!activity) continue;
        state.matched++;
        onReport(id, activity, report);
        for (const [position, entry] of (report.entries ?? []).entries()) {
          const u = entry.player?.destinyUserInfo;
          if (!u?.membershipId || done()) continue;
          const key = playerKey(u.membershipId);
          if (seen.has(key)) continue;
          seen.add(key);
          const weapons = await getWeapons(u.membershipType, u.membershipId, entry.characterId);
          if (!weapons.length) { state.hidden++; onHidden(key, activity); continue; }
          // Ties these perks to this player's kills in this run.
          record(key, activity, weapons, { report: id, position, reportTime: endTime(report), lookedAt: Math.floor(Date.now() / 1000) });
          state.players++;
          if (++sinceSave >= 25) { sinceSave = 0; flush(); }
        }
      } catch {
        state.errors++;
        failures++;
        await new Promise((r) => setTimeout(r, Math.min(failures * 500, 5000)));
      }
      if (pause) await new Promise((r) => setTimeout(r, pause));
    }
  }
  await Promise.all(Array.from({ length: concurrency }, worker));
  flush();
  return failures >= 50 ? 'too many errors' : state.players >= state.target ? 'target reached' : 'stopped';
}

/** When the run ended, in seconds, or null if the report does not say. */
export function endTime(report) {
  const started = Date.parse(report.period) / 1000;
  return started ? Math.floor(started + (report.entries?.[0]?.values?.activityDurationSeconds?.basic?.value ?? 0)) : null;
}

/**
 * Finds an activity id that started at about targetTime (seconds), searching upward from an older id.
 * Ids follow start order, but some have no report, so each probe tries a few in a row.
 */
export async function findAnchor(getReport, from, targetTime) {
  const olderThanTarget = async (id) => {
    for (let i = 0n; i < 10n; i++) {
      try {
        return Date.parse((await getReport((id + i).toString())).period) / 1000 < targetTime;
      } catch {
        // no report at this id
      }
    }
    return false;
  };
  let low = BigInt(from);
  let step = 1000n;
  for (let n = 0; n < 40 && (await olderThanTarget(low + step)); n++) {
    low += step;
    step *= 2n;
  }
  let high = low + step;
  while (high - low > 1000n) {
    const mid = (low + high) / 2n;
    if (await olderThanTarget(mid)) low = mid;
    else high = mid;
  }
  return low.toString();
}

export function weaponReport(state, query, top = 5) {
  const q = query.toLowerCase();
  const rank = (obj, users) => Object.entries(obj).sort((a, b) => b[1] - a[1]).slice(0, top).map(([name, n]) => `${name}: ${n} (${Math.round((100 * n) / users)}%)`);
  return Object.entries(state.weapons)
    .filter(([name]) => name.toLowerCase().includes(q))
    .slice(0, 5)
    .map(([weapon, acts]) => ({ weapon, ...Object.fromEntries(Object.entries(acts).map(([a, e]) => [a, { users: e.users, traitCombos: rank(e.combos, e.users), perks: rank(e.perks, e.users) }])) }));
}

/** Weapon kill rows from one activity report. No player ids: an entry is just its position in the report. */
export function killRows(report, nameOf) {
  return (report.entries ?? []).flatMap((entry, position) =>
    (entry.extended?.weapons ?? []).map((w) => ({
      position,
      itemHash: w.referenceId,
      weapon: nameOf(w.referenceId),
      kills: w.values?.uniqueWeaponKills?.basic?.value ?? 0,
      precision: w.values?.uniqueWeaponPrecisionKills?.basic?.value ?? 0,
      completed: entry.values?.completed?.basic?.value ? 1 : 0,
      seconds: entry.values?.timePlayedSeconds?.basic?.value ?? null,
    })));
}

/** Weapons ranked by kills in each activity type, from a published summary. */
export function killRanking(summary, query = '', limit = 25) {
  const q = query.toLowerCase();
  return Object.fromEntries(Object.entries(summary.kills ?? {}).map(([activity, rows]) => {
    const total = rows.reduce((sum, r) => sum + r.kills, 0);
    const ranked = [...rows].sort((a, b) => b.kills - a.kills)
      .filter((r) => r.weapon.toLowerCase().includes(q))
      .slice(0, limit)
      .map((r) => ({ ...r, shareOfKills: total ? `${((100 * r.kills) / total).toFixed(1)}%` : '0%' }));
    return [activity, ranked];
  }));
}

/** Most-used weapons per activity from a state or summary. */
export function mostUsed(state, limit = 25) {
  return Object.entries(state.weapons)
    .flatMap(([weapon, acts]) => Object.entries(acts).map(([activity, e]) => ({ activity, weapon, users: e.users })))
    .sort((a, b) => b.users - a.users)
    .slice(0, limit);
}
