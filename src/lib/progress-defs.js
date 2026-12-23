/**
 * Compact manifest definitions for the progress tools: triumphs (records), presentation nodes,
 * checklists, and milestones. Downloaded once per manifest version and cached as one JSON file.
 */
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const BASE = 'https://www.bungie.net';
const VERSION_TAG = 'progress-v1';

const nameOf = (d) => d?.displayProperties?.name ?? '';
const descOf = (d) => d?.displayProperties?.description ?? '';

/** Shrinks the raw definition tables to what the tools read. Exported for tests. */
export function compactProgress(raw) {
  const records = {};
  for (const [hash, d] of Object.entries(raw.records ?? {})) {
    const name = nameOf(d);
    if (!name || d.redacted) continue;
    records[hash] = [
      name,
      descOf(d),
      d.completionInfo?.ScoreValue ?? d.completionInfo?.scoreValue ?? 0,
      d.parentNodeHashes ?? [],
      d.objectiveHashes ?? [],
    ];
  }
  const nodes = {};
  for (const [hash, d] of Object.entries(raw.nodes ?? {})) {
    nodes[hash] = [
      nameOf(d),
      d.parentNodeHashes ?? [],
      (d.children?.records ?? []).map((r) => r.recordHash),
      (d.children?.presentationNodes ?? []).map((r) => r.presentationNodeHash),
    ];
  }
  const checklists = {};
  for (const [hash, d] of Object.entries(raw.checklists ?? {})) {
    const name = nameOf(d);
    if (!name) continue;
    checklists[hash] = [
      name,
      (d.entries ?? []).map((e) => [e.hash, nameOf(e) || `Entry ${e.hash}`]),
    ];
  }
  const milestones = {};
  for (const [hash, d] of Object.entries(raw.milestones ?? {})) {
    const quests = {};
    for (const [qh, q] of Object.entries(d.quests ?? {})) quests[qh] = nameOf(q) || nameOf(d);
    milestones[hash] = [nameOf(d) || `Milestone ${hash}`, descOf(d), quests, d.milestoneType ?? 0];
  }
  const objectives = {};
  for (const [hash, d] of Object.entries(raw.objectives ?? {})) {
    const t = d.progressDescription;
    if (t) objectives[hash] = t;
  }
  return { records, nodes, checklists, milestones, objectives };
}

export class ProgressDefs {
  apiKey;
  dir;
  data = null;
  loading = null;

  constructor(apiKey, dir) {
    this.apiKey = apiKey;
    this.dir = dir || path.join(os.homedir(), '.destiny-juliet', 'cache');
  }

  async getJson(url, withKey = false) {
    const res = await fetch(url, withKey ? { headers: { 'X-API-Key': this.apiKey } } : undefined);
    if (!res.ok) throw new Error(`Manifest download failed: ${res.status} ${res.statusText} (${url})`);
    return res.json();
  }

  get() {
    if (this.data) return Promise.resolve(this.data);
    if (!this.loading) {
      this.loading = this.load().finally(() => {
        this.loading = null;
      });
    }
    return this.loading;
  }

  async load() {
    const manifest = await this.getJson(`${BASE}/Platform/Destiny2/Manifest/`, true);
    const version = manifest.Response.version;
    const file = path.join(this.dir, `${VERSION_TAG}-${version.replace(/[^\w.-]/g, '_')}.json`);
    try {
      this.data = JSON.parse(await fs.readFile(file, 'utf8'));
      return this.data;
    } catch {
      // not cached yet
    }
    const paths = manifest.Response.jsonWorldComponentContentPaths.en;
    console.error('[ProgressDefs] Downloading triumph, checklist, and milestone definitions (first run)...');
    const get = (key) => (paths[key] ? this.getJson(`${BASE}${paths[key]}`) : Promise.resolve({}));
    const [records, nodes, checklists, milestones, objectives] = await Promise.all([
      get('DestinyRecordDefinition'),
      get('DestinyPresentationNodeDefinition'),
      get('DestinyChecklistDefinition'),
      get('DestinyMilestoneDefinition'),
      get('DestinyObjectiveDefinition'),
    ]);
    this.data = compactProgress({ records, nodes, checklists, milestones, objectives });
    await fs.mkdir(this.dir, { recursive: true });
    const tmp = `${file}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(this.data));
    await fs.rename(tmp, file);
    return this.data;
  }
}
