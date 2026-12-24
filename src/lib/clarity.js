/**
 * Clarity community-verified tooltips (https://d2clarity.com).
 * Data: https://github.com/Database-Clarity/Live-Clarity-Database (descriptions/clarity.json, versions.json).
 * Cached in ~/.destiny-juliet/clarity/. External data: always credit Clarity, show it unmodified, and keep "?" values as unknown.
 */
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const BASE = 'https://raw.githubusercontent.com/Database-Clarity/Live-Clarity-Database/live/';
// The data file is about 2 MB; 60 seconds covers a slow connection without hanging a tool call.
const TIMEOUT_MS = 60_000;
export const CLARITY_CREDIT = 'Source: Clarity (https://d2clarity.com), community-verified tooltips. External data from Clarity, not from the J.U.L.I.E.T. maintainers, shown unmodified. Tooltip feedback: https://d2clarity.com/discord. Support Clarity: https://url.d2clarity.com/ko-fi';
export class ClarityService {
    db = null;
    version = null;
    fetchedOn = 'unknown';
    stale = false;
    dir;
    constructor(dir) {
        this.dir = dir || path.join(os.homedir(), '.destiny-juliet', 'clarity');
    }
    async get(file) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
        try {
            const res = await fetch(BASE + file, { signal: controller.signal });
            if (!res.ok)
                throw new Error(`Clarity download failed for ${file}: ${res.status} ${res.statusText}`);
            return await res.text();
        }
        finally {
            clearTimeout(timer);
        }
    }
    async readLocal() {
        try {
            const raw = JSON.parse(await fs.readFile(path.join(this.dir, 'clarity.json'), 'utf8'));
            const v = JSON.parse(await fs.readFile(path.join(this.dir, 'versions.json'), 'utf8'));
            const fetched = (await fs.readFile(path.join(this.dir, 'fetched.txt'), 'utf8').catch(() => 'unknown')).trim();
            return { db: Object.values(raw), version: v.descriptions ?? null, fetched };
        }
        catch {
            return null;
        }
    }
    /** Load the database, refreshing it when Clarity's version changed. Falls back to the cached copy if offline. */
    async load(force = false) {
        if (this.db && !force)
            return;
        const local = await this.readLocal();
        try {
            const vraw = await this.get('versions.json');
            const live = JSON.parse(vraw).descriptions ?? null;
            if (local && !force && local.version === live) {
                this.db = local.db;
                this.version = local.version;
                this.fetchedOn = local.fetched;
                this.stale = false;
                return;
            }
            const draw = await this.get('descriptions/clarity.json');
            const parsed = JSON.parse(draw); // rejects a truncated download before it replaces a good copy
            await fs.mkdir(this.dir, { recursive: true });
            await fs.writeFile(path.join(this.dir, 'clarity.json'), draw, 'utf8');
            await fs.writeFile(path.join(this.dir, 'versions.json'), vraw, 'utf8');
            const today = new Date().toISOString().slice(0, 10);
            await fs.writeFile(path.join(this.dir, 'fetched.txt'), today, 'utf8');
            this.db = Object.values(parsed);
            this.version = live;
            this.fetchedOn = today;
            this.stale = false;
        }
        catch (err) {
            if (!local)
                throw err;
            this.db = local.db;
            this.version = local.version;
            this.fetchedOn = local.fetched;
            this.stale = true;
        }
    }
    info() {
        return {
            version: this.version,
            fetchedOn: this.fetchedOn,
            staleCopy: this.stale,
            entries: this.db?.length ?? 0,
        };
    }
    render(e) {
        const out = [];
        for (const b of e.descriptions?.en ?? []) {
            if (b.linesContent) {
                let line = b.linesContent
                    .map((s) => (s.link ? `${s.text ?? ''} (${s.link})` : (s.text ?? '')))
                    .join('');
                const titles = b.linesContent.map((s) => s.title ?? '').join('');
                if (titles)
                    line = `[${titles}] ${line}`;
                out.push(line);
            }
            else if (b.classNames?.includes('spacer')) {
                out.push('');
            }
        }
        return out.join('\n').trim();
    }
    find(name, opts = {}) {
        if (!this.db)
            throw new Error('Clarity data is not loaded');
        const q = name.toLowerCase();
        const t = opts.type?.toLowerCase();
        const hits = this.db
            .filter((e) => {
            const n = (e.name ?? '').toLowerCase();
            return ((opts.exact ? n === q : n.includes(q)) && (!t || (e.type ?? '').toLowerCase().includes(t)));
        })
            .sort((a, b) => Number((b.name ?? '').toLowerCase() === q) - Number((a.name ?? '').toLowerCase() === q) ||
            (a.name ?? '').localeCompare(b.name ?? ''));
        const matches = hits.slice(0, opts.limit ?? 5).map((e) => ({
            hash: e.hash,
            name: e.name,
            type: e.type ?? '',
            entryUpdated: e.lastUpload ? new Date(e.lastUpload).toISOString().slice(0, 10) : 'unknown',
            text: this.render(e) || '(no description text)',
        }));
        return { matches, total: hits.length };
    }
}
