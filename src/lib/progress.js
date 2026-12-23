/**
 * Pure builders for the progress tools: triumphs, checklists, and milestones.
 * They take a Bungie profile response plus compact definitions (see progress-defs.js) and return text.
 */

// DestinyRecordState flags.
const RECORD_REDEEMED = 1;
const RECORD_OBJECTIVE_NOT_COMPLETED = 4;
const RECORD_OBSCURED = 8;
const RECORD_INVISIBLE = 16;

export const recordFlags = (state = 0) => ({
  redeemed: (state & RECORD_REDEEMED) !== 0,
  complete: (state & RECORD_OBJECTIVE_NOT_COMPLETED) === 0,
  obscured: (state & RECORD_OBSCURED) !== 0,
  invisible: (state & RECORD_INVISIBLE) !== 0,
});

/** Names of a presentation node's ancestors, top first (at most 5 levels, empty names dropped). */
export function nodePath(defs, nodeHash) {
  const names = [];
  let h = nodeHash;
  const seen = new Set();
  for (let i = 0; i < 6 && h !== undefined && !seen.has(h); i++) {
    seen.add(h);
    const n = defs.nodes[String(h)];
    if (!n) break;
    if (n[0]) names.unshift(n[0]);
    h = n[1][0];
  }
  return names;
}

const fmtNum = (n) => Number(n).toLocaleString('en-US');

/** Best known state of each record across the profile and every character. */
export function mergeRecords(profile) {
  const out = new Map();
  const take = (hash, rec) => {
    const prev = out.get(hash);
    if (!prev) return out.set(hash, rec);
    const a = recordFlags(prev.state);
    const b = recordFlags(rec.state);
    if (!a.complete && b.complete) out.set(hash, rec);
  };
  for (const [h, r] of Object.entries(profile.profileRecords?.data?.records ?? {})) take(h, r);
  for (const ch of Object.values(profile.characterRecords?.data ?? {}))
    for (const [h, r] of Object.entries(ch.records ?? {})) take(h, r);
  return out;
}

function progressText(defs, rec) {
  const objs = [...(rec.objectives ?? []), ...(rec.intervalObjectives ?? [])];
  const parts = objs
    .filter((o) => o.completionValue)
    .slice(0, 3)
    .map((o) => {
      const label = defs.objectives?.[String(o.objectiveHash)];
      return `${label ? `${label} ` : ''}${fmtNum(o.progress ?? 0)}/${fmtNum(o.completionValue)}`;
    });
  return parts.join('; ');
}

export function buildTriumphs(profile, defs, { query, status = 'incomplete', section, limit = 25, offset = 0 } = {}) {
  const merged = mergeRecords(profile);
  const pr = profile.profileRecords?.data ?? {};
  const q = query?.toLowerCase();
  const sec = section?.toLowerCase();
  const rows = [];
  let complete = 0;
  let incomplete = 0;
  for (const [hash, rec] of merged) {
    const def = defs.records[hash];
    if (!def) continue;
    const f = recordFlags(rec.state);
    if (f.invisible) continue;
    if (f.complete) complete++;
    else incomplete++;
    if (status === 'incomplete' && f.complete) continue;
    if (status === 'complete' && !f.complete) continue;
    const where = nodePath(defs, def[3][0]);
    if (sec && !where.join(' > ').toLowerCase().includes(sec)) continue;
    if (q && !`${def[0]} ${f.obscured ? '' : def[1]}`.toLowerCase().includes(q)) continue;
    rows.push({ hash, name: def[0], desc: f.obscured ? '(hidden until unlocked)' : def[1], score: def[2], f, where, rec });
  }
  rows.sort((a, b) => a.where.join('>').localeCompare(b.where.join('>')) || a.name.localeCompare(b.name));
  const page = rows.slice(offset, offset + limit);
  const head = [];
  const scoreBits = [
    pr.activeScore !== undefined && `active ${fmtNum(pr.activeScore)}`,
    pr.legacyScore !== undefined && `legacy ${fmtNum(pr.legacyScore)}`,
    pr.lifetimeScore !== undefined && `lifetime ${fmtNum(pr.lifetimeScore)}`,
  ].filter(Boolean);
  if (scoreBits.length) head.push(`Triumph score: ${scoreBits.join(', ')}.`);
  head.push(`${complete} complete, ${incomplete} incomplete (visible triumphs).`);
  head.push(`${rows.length} match${rows.length === 1 ? '' : 'es'}${rows.length > page.length ? `; showing ${page.length} from ${offset}` : ''}.`);
  const lines = page.map((r) => {
    const prog = progressText(defs, r.rec);
    const state = r.f.complete ? (r.f.redeemed ? 'done, claimed' : 'done, unclaimed') : 'incomplete';
    return `- ${r.name} [${state}]${r.score ? ` (${r.score} pts)` : ''}${r.where.length ? `\n    ${r.where.join(' > ')}` : ''}${r.desc ? `\n    ${r.desc}` : ''}${prog ? `\n    Progress: ${prog}` : ''}`;
  });
  return [...head, '', ...lines].join('\n');
}

export function buildChecklists(profile, defs, { name, missingOnly = false } = {}) {
  const merged = new Map(); // checklistHash -> Map(entryHash -> bool)
  const add = (lists) => {
    for (const [ch, entries] of Object.entries(lists ?? {})) {
      const m = merged.get(ch) ?? new Map();
      for (const [eh, done] of Object.entries(entries)) m.set(eh, (m.get(eh) ?? false) || Boolean(done));
      merged.set(ch, m);
    }
  };
  add(profile.profileProgression?.data?.checklists);
  for (const c of Object.values(profile.characterProgressions?.data ?? {})) add(c.checklists);
  const q = name?.toLowerCase();
  const out = [];
  const rows = [];
  for (const [ch, entries] of merged) {
    const def = defs.checklists[ch];
    const title = def?.[0] ?? `Checklist ${ch}`;
    if (q && !title.toLowerCase().includes(q)) continue;
    const total = entries.size;
    const done = [...entries.values()].filter(Boolean).length;
    rows.push({ title, done, total, entries, def });
  }
  rows.sort((a, b) => a.title.localeCompare(b.title));
  for (const r of rows) {
    out.push(`- ${r.title}: ${r.done}/${r.total}${r.done === r.total ? ' (complete)' : ''}`);
    if (q || missingOnly) {
      const names = new Map((r.def?.[1] ?? []).map(([h, n]) => [String(h), n]));
      const missing = [...r.entries].filter(([, d]) => !d).map(([h]) => names.get(h) ?? `Entry ${h}`);
      if (missing.length) out.push(...missing.map((m) => `    missing: ${m}`));
    }
  }
  if (missingOnly && !q) {
    const keep = out.filter((l) => !l.startsWith('- ') || /: (\d+)\/(\d+)$/.test(l) === false);
    // Keep headings only when they have missing entries below them.
    const res = [];
    for (let i = 0; i < out.length; i++) {
      if (out[i].startsWith('- ') && out[i + 1]?.startsWith('    missing:')) res.push(out[i]);
      else if (out[i].startsWith('    missing:')) res.push(out[i]);
    }
    void keep;
    return res.length ? res.join('\n') : 'No missing checklist entries.';
  }
  return out.length ? `${rows.length} checklist(s), merged across characters (an entry counts as done if any character has it):\n${out.join('\n')}` : 'No checklists matched.';
}

export function buildMilestones(profile, defs, characterId, { name } = {}) {
  const ms = profile.characterProgressions?.data?.[characterId]?.milestones ?? {};
  const q = name?.toLowerCase();
  const rows = [];
  for (const [hash, m] of Object.entries(ms)) {
    const def = defs.milestones[hash];
    const title = def?.[0] ?? `Milestone ${hash}`;
    if (q && !title.toLowerCase().includes(q)) continue;
    rows.push({ hash, title, desc: def?.[1] ?? '', m, def });
  }
  rows.sort((a, b) => (a.m.order ?? 0) - (b.m.order ?? 0) || a.title.localeCompare(b.title));
  const lines = rows.map((r) => {
    const bits = [`- ${r.title}${r.m.endDate ? ` (ends ${r.m.endDate})` : ''}`];
    if (r.desc) bits.push(`    ${r.desc}`);
    for (const quest of r.m.availableQuests ?? []) {
      const qn = r.def?.[2]?.[String(quest.questItemHash)] ?? `Quest ${quest.questItemHash}`;
      const st = quest.status ?? {};
      const objs = (st.stepObjectives ?? [])
        .filter((o) => o.completionValue)
        .map((o) => {
          const label = defs.objectives?.[String(o.objectiveHash)];
          return `${label ? `${label} ` : ''}${fmtNum(o.progress ?? 0)}/${fmtNum(o.completionValue)}`;
        });
      bits.push(`    Quest: ${qn}${st.completed ? ' [complete]' : st.started ? ' [in progress]' : ''}${objs.length ? ` ${objs.join('; ')}` : ''}`);
    }
    const acts = r.m.activities?.length;
    if (acts) bits.push(`    ${acts} activit${acts === 1 ? 'y' : 'ies'} available`);
    return bits.join('\n');
  });
  return lines.length ? `${rows.length} milestone(s):\n${lines.join('\n')}` : 'No milestones matched.';
}
