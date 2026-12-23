/**
 * Community DIM wish list support.
 *
 * Downloads the public "Voltron" DIM wish list (a text file of recommended rolls in the
 * `dimwishlist:item=HASH&perks=A,B,C#notes:...|tags:...` format), caches it in
 * ~/.destiny-juliet/wishlist-voltron.txt for a week, and indexes it by weapon item hash.
 * If a download fails, a stale cache is used.
 */
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const WISHLIST_URL = 'https://raw.githubusercontent.com/48klocs/dim-wish-list-sources/master/voltron.txt';
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const LINE = /^dimwishlist:item=(-?\d+)(?:&perks=([\d,]*))?(?:#notes:(.*))?$/;
function tierOf(notes, tags) {
    const t = tags.join(' ');
    if (/pve-god/.test(t) || /first-choice/i.test(notes))
        return 'top';
    if (/\bpve\b/.test(t) || /\bpve\b/i.test(notes))
        return 'pve';
    if (/\bpvp\b/.test(t))
        return 'pvp';
    return 'listed';
}
export function parseWishlist(text) {
    const index = new Map();
    let title = '';
    let count = 0;
    for (const raw of text.split('\n')) {
        const line = raw.trim();
        if (!title && line.startsWith('title:')) {
            title = line.slice(6).trim();
            continue;
        }
        const m = LINE.exec(line);
        if (!m)
            continue;
        const item = Number(m[1]);
        if (item < 0)
            continue; // negative item hashes are trash-list entries, not recommended rolls
        const perks = (m[2] ?? '')
            .split(',')
            .filter(Boolean)
            .map((p) => Number(p));
        const rest = m[3] ?? '';
        const sep = rest.indexOf('|tags:');
        const notes = (sep >= 0 ? rest.slice(0, sep) : rest).trim();
        const tags = (sep >= 0 ? rest.slice(sep + 6) : '')
            .toLowerCase()
            .split(/[\s,]+/)
            .filter(Boolean);
        const entry = { perks, notes, tags, tier: tierOf(notes, tags) };
        const list = index.get(item);
        if (list)
            list.push(entry);
        else
            index.set(item, [entry]);
        count++;
    }
    return { index, title, count };
}
export class WishlistService {
    data = null;
    loading = null;
    file;
    constructor(dir) {
        this.file = path.join(dir || path.join(os.homedir(), '.destiny-juliet'), 'wishlist-voltron.txt');
    }
    /** Loads (and caches) the wish list. `refresh` forces a new download. */
    async get(refresh = false) {
        if (!refresh && this.data)
            return this.data;
        if (this.loading)
            return this.loading;
        this.loading = this.load(refresh).finally(() => {
            this.loading = null;
        });
        return this.loading;
    }
    async load(refresh) {
        let text = null;
        let source = 'cache';
        if (!refresh) {
            try {
                const st = await fs.stat(this.file);
                if (Date.now() - st.mtimeMs < MAX_AGE_MS)
                    text = await fs.readFile(this.file, 'utf8');
            }
            catch {
                // no cache yet
            }
        }
        if (text === null) {
            try {
                const res = await fetch(WISHLIST_URL, {
                    headers: { 'User-Agent': 'juliet-personal (DIM wish list reader)' },
                });
                if (!res.ok)
                    throw new Error(`Wish list download failed: ${res.status} ${res.statusText}`);
                text = await res.text();
                await fs.mkdir(path.dirname(this.file), { recursive: true });
                await fs.writeFile(this.file, text, 'utf8');
                source = 'downloaded';
            }
            catch (err) {
                try {
                    text = await fs.readFile(this.file, 'utf8');
                    source = 'stale cache (download failed)';
                }
                catch {
                    throw err;
                }
            }
        }
        const parsed = parseWishlist(text);
        this.data = { ...parsed, loadedAt: Date.now(), source };
        return this.data;
    }
}
