/**
 * Boss damage from measured numbers. Kept separate from popularity and add clear.
 * No numbers are built in: every weapon and buff comes from data files and carries its source.
 */
import fs from 'node:fs';
import path from 'node:path';

export const WEAPON_FIELDS = ['damagePerShot', 'shotsPerMinute', 'magazine', 'reloadSeconds', 'totalAmmo'];

/** Reads every *.json file in the folder. Entries without a name or source are reported, never used. */
export function loadDamageData(dir) {
  const out = { weapons: [], buffs: [], problems: [] };
  if (!fs.existsSync(dir)) return out;
  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort()) {
    let data;
    try {
      data = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
    } catch (err) {
      out.problems.push(`${file}: not valid JSON (${err.message})`);
      continue;
    }
    for (const kind of ['weapons', 'buffs']) {
      for (const e of data[kind] ?? []) {
        if (e.name && e.source) out[kind].push(e);
        else out.problems.push(`${file}: a ${kind} entry without a name and source was skipped`);
      }
    }
  }
  return out;
}

/** Multiplies across groups. Within one group only the strongest applies. */
export function buffMultiplier(buffs) {
  const best = new Map();
  for (const b of buffs) {
    const group = b.group ?? b.name;
    if (!best.has(group) || b.multiplier > best.get(group).multiplier) best.set(group, b);
  }
  return { multiplier: [...best.values()].reduce((x, b) => x * b.multiplier, 1), applied: [...best.values()].map((b) => b.name) };
}

/** Fires until the phase ends or ammo runs out. Returns damage and time of the last shot. */
function fire({ damagePerShot, shotsPerMinute, magazine, reloadSeconds, totalAmmo }, seconds) {
  const gap = 60 / shotsPerMinute;
  let t = 0;
  let end = 0;
  let shots = 0;
  let inMag = magazine;
  while (shots < totalAmmo && t <= seconds) {
    end = t;
    shots++;
    inMag--;
    if (inMag === 0) {
      t += reloadSeconds;
      inMag = magazine;
    }
    t += gap;
  }
  return { damage: shots * damagePerShot, shots, end };
}

/**
 * For measured strategies: total ammo and the time to empty it (reloads included), or a flat DPS for unlimited ammo.
 * Phase damage is spread evenly over that time, so it is an estimate for short phases.
 */
function measured(w, seconds, multiplier) {
  if (w.dps > 0) {
    const dps = w.dps * multiplier;
    return { phaseDamage: Math.round(dps * seconds), burstDps: null, sustainedDps: Math.round(dps), totalDamage: null, ammoRunsOut: false };
  }
  const total = (w.totalDamage ?? w.damagePerShot * w.totalAmmo) * multiplier;
  return {
    phaseDamage: Math.round(total * Math.min(1, seconds / w.emptySeconds)),
    burstDps: null,
    sustainedDps: Math.round(total / w.emptySeconds),
    totalDamage: Math.round(total),
    ammoRunsOut: seconds >= w.emptySeconds,
  };
}

const isMeasured = (w) => w.dps > 0 || (w.emptySeconds > 0 && (w.totalDamage > 0 || (w.damagePerShot > 0 && w.totalAmmo > 0)));

/** burst: one magazine at full fire rate. sustained: all ammo including reloads. phase: damage within the given time. */
export function weaponDamage(weapon, seconds, multiplier = 1) {
  if (isMeasured(weapon)) return { weapon: weapon.name, ...measured(weapon, seconds, multiplier), notes: weapon.notes, source: weapon.source, date: weapon.date };
  const w = { ...weapon, damagePerShot: weapon.damagePerShot * multiplier };
  const all = fire(w, Infinity);
  const phase = fire(w, seconds);
  return {
    weapon: w.name,
    phaseDamage: Math.round(phase.damage),
    burstDps: Math.round((w.damagePerShot * w.shotsPerMinute) / 60),
    sustainedDps: Math.round(all.damage / (all.end + 60 / w.shotsPerMinute)),
    totalDamage: Math.round(all.damage),
    ammoRunsOut: phase.shots >= w.totalAmmo,
    source: w.source,
    date: w.date,
  };
}

export function rankDamage(data, { seconds = 30, weapons = [], buffs = [], limit = 15 } = {}) {
  const wanted = weapons.map((n) => n.toLowerCase());
  const named = buffs.map((n) => n.toLowerCase());
  const chosen = data.buffs.filter((b) => named.includes(b.name.toLowerCase()) && b.multiplier > 0);
  const unknownBuffs = buffs.filter((n) => !chosen.some((b) => b.name.toLowerCase() === n.toLowerCase()));
  const { multiplier, applied } = buffMultiplier(chosen);
  const incomplete = [];
  const results = [];
  for (const w of data.weapons) {
    if (wanted.length && !wanted.some((q) => w.name.toLowerCase().includes(q))) continue;
    const missing = isMeasured(w) ? [] : WEAPON_FIELDS.filter((f) => !(w[f] > 0) && !(f === 'reloadSeconds' && w[f] === 0));
    if (missing.length) incomplete.push({ weapon: w.name, missing });
    else {
      // Some strategies cannot use a buff (their measurement never had it).
      const skip = (w.skipBuffs ?? []).map((n) => n.toLowerCase());
      const own = skip.length ? buffMultiplier(chosen.filter((b) => !skip.includes(b.name.toLowerCase()))).multiplier : multiplier;
      results.push({ ...weaponDamage(w, seconds, own), ...(skip.length && { skipBuffs: w.skipBuffs }) });
    }
  }
  results.sort((a, b) => b.phaseDamage - a.phaseDamage);
  return { seconds, buffsApplied: applied, unknownBuffs, ranked: results.slice(0, limit), incomplete, problems: data.problems };
}
