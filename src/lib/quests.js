/**
 * Quest tracking: the quests each character holds, the current step and its progress, and any saved how-to note.
 * Notes come from *.json files in the quests folder and each one carries its source.
 */
import fs from 'node:fs';
import path from 'node:path';

const QUEST_BUCKET = 1345459588;
const TRACKED = 2; // ItemState flag

const nameOf = (d) => d?.displayProperties?.name ?? '';
const descOf = (d) => d?.displayProperties?.description ?? '';

/** Keeps only quest items and questlines from the raw item and objective definitions. */
export function compactQuests({ items = {}, objectives = {} }) {
  const quests = {};
  const needed = new Set();
  for (const [hash, d] of Object.entries(items)) {
    const inBucket = d.inventory?.bucketTypeHash === QUEST_BUCKET;
    if (!inBucket && !d.setData?.questLineName) continue;
    const objs = d.objectives?.objectiveHashes ?? [];
    for (const o of objs) needed.add(String(o));
    quests[hash] = {
      name: nameOf(d),
      desc: descOf(d),
      line: d.objectives?.questlineItemHash,
      lineName: d.setData?.questLineName,
      steps: d.setData?.itemList?.map((s) => s.itemHash),
      objectives: objs,
    };
  }
  const labels = {};
  for (const h of needed) if (objectives[h]?.progressDescription) labels[h] = objectives[h].progressDescription;
  return { quests, labels };
}

export function loadQuestNotes(dir) {
  const out = { notes: [], problems: [] };
  if (!fs.existsSync(dir)) return out;
  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort()) {
    try {
      for (const n of JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8')).notes ?? []) {
        if (n.quest && n.note && n.source) out.notes.push(n);
        else out.problems.push(`${file}: a note without quest, note, and source was skipped`);
      }
    } catch (err) {
      out.problems.push(`${file}: not valid JSON (${err.message})`);
    }
  }
  return out;
}

/** The step's definition plus its questline's name and position, when the manifest links them. */
function describe(defs, itemHash) {
  const step = defs.quests[itemHash];
  if (!step) return { quest: `Unknown quest ${itemHash}` };
  const line = defs.quests[step.line];
  const index = line?.steps?.indexOf(Number(itemHash)) ?? -1;
  return {
    quest: line?.lineName || step.lineName || line?.name || step.name,
    stepName: step.name,
    description: step.desc,
    ...(index >= 0 && { step: index + 1, stepCount: line.steps.length }),
  };
}

const objectiveRows = (defs, list = []) =>
  list
    .filter((o) => o.visible !== false)
    .map((o) => ({ task: defs.labels[o.objectiveHash] ?? 'Objective', progress: o.progress ?? 0, goal: o.completionValue, done: Boolean(o.complete) }));

/** characters: { id: 'hunter' }. Notes match the quest or step name; a note with a step number only matches that step. */
export function buildQuests(profile, defs, characters, { notes = [], character, query, allSteps = false, limit = 30 } = {}) {
  const q = query?.toLowerCase();
  const rows = [];
  for (const [id, who] of Object.entries(characters)) {
    if (character && who !== character) continue;
    const uninstanced = profile.characterProgressions?.data?.[id]?.uninstancedItemObjectives ?? {};
    for (const item of profile.characterInventories?.data?.[id]?.items ?? []) {
      if (item.bucketHash !== QUEST_BUCKET) continue;
      const info = describe(defs, item.itemHash);
      if (q && !`${info.quest} ${info.stepName ?? ''}`.toLowerCase().includes(q)) continue;
      const names = [info.quest, info.stepName].filter(Boolean).map((n) => n.toLowerCase());
      const own = notes.filter((n) => names.includes(n.quest.toLowerCase()) && (n.step === undefined || n.step === info.step));
      const line = defs.quests[defs.quests[item.itemHash]?.line];
      rows.push({
        character: who,
        ...info,
        tracked: Boolean(item.state & TRACKED),
        ...(item.expirationDate && { expires: item.expirationDate }),
        objectives: objectiveRows(defs, profile.itemComponents?.objectives?.data?.[item.itemInstanceId]?.objectives ?? uninstanced[item.itemHash]),
        notes: own.map(({ note, source, date }) => ({ note, source, date })),
        ...(allSteps && line?.steps && { allSteps: line.steps.map((h, i) => `${i + 1}. ${defs.quests[h]?.desc || defs.quests[h]?.name || h}`) }),
      });
    }
  }
  rows.sort((a, b) => b.tracked - a.tracked || a.quest.localeCompare(b.quest) || a.character.localeCompare(b.character));
  return { total: rows.length, quests: rows.slice(0, limit) };
}

/** Downloaded once per manifest version and cached as one JSON file. */
export class QuestDefs {
  constructor(apiKey, dir) {
    this.apiKey = apiKey;
    this.dir = dir;
    this.data = null;
  }

  async get() {
    if (this.data) return this.data;
    const getJson = async (url, headers) => {
      const res = await fetch(url, { headers });
      if (!res.ok) throw new Error(`Manifest download failed: ${res.status} (${url})`);
      return res.json();
    };
    const base = 'https://www.bungie.net';
    const manifest = await getJson(`${base}/Platform/Destiny2/Manifest/`, { 'X-API-Key': this.apiKey });
    const file = path.join(this.dir, `quests-v1-${manifest.Response.version.replace(/[^\w.-]/g, '_')}.json`);
    if (fs.existsSync(file)) return (this.data = JSON.parse(fs.readFileSync(file, 'utf8')));
    const paths = manifest.Response.jsonWorldComponentContentPaths.en;
    const [items, objectives] = await Promise.all(
      ['DestinyInventoryItemDefinition', 'DestinyObjectiveDefinition'].map((k) => getJson(`${base}${paths[k]}`))
    );
    this.data = compactQuests({ items, objectives });
    fs.mkdirSync(this.dir, { recursive: true });
    fs.writeFileSync(file, JSON.stringify(this.data));
    return this.data;
  }
}
