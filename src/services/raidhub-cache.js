import { writeFile, readFile, mkdir } from 'fs/promises';
import { existsSync } from 'fs';
import { join } from 'path';
import { homedir } from 'os';
let CACHE_DIR = join(homedir(), '.destiny-juliet', 'cache', 'raidhub');
/** JULIET points the cache at its own runtime folder at startup. */
export function setRaidHubCacheDir(dir) {
    CACHE_DIR = dir;
}
export class RaidHubCache {
    cache = new Map();
    async ensureDir() {
        if (!existsSync(CACHE_DIR)) {
            await mkdir(CACHE_DIR, { recursive: true });
        }
    }
    filePathForKey(key) {
        const safe = key.replace(/[^a-z0-9-_.]/gi, '_');
        return join(CACHE_DIR, `${safe}.json`);
    }
    async get(key) {
        if (this.cache.has(key))
            return this.cache.get(key);
        // Try to read from disk
        try {
            const path = this.filePathForKey(key);
            if (!existsSync(path))
                return null;
            const content = await readFile(path, 'utf-8');
            const obj = JSON.parse(content);
            this.cache.set(key, obj);
            return obj;
        }
        catch {
            return null;
        }
    }
    async set(key, payload) {
        const entry = { key, fetchedAt: new Date().toISOString(), payload };
        this.cache.set(key, entry);
        try {
            await this.ensureDir();
            const path = this.filePathForKey(key);
            await writeFile(path, JSON.stringify(entry), 'utf-8');
        }
        catch (e) {
            // Don't fail when disk write fails; keep in-memory cache
            console.error('[RaidHubCache] Failed to persist cache to disk', e);
        }
        return entry;
    }
    // For tests and admin controls
    async clear(key) {
        if (key) {
            this.cache.delete(key);
            try {
                const path = this.filePathForKey(key);
                if (existsSync(path)) {
                    await writeFile(path, '', 'utf-8');
                }
            }
            catch { }
            return;
        }
        // Clear all in-memory cache and attempt to remove cache files
        this.cache.clear();
        try {
            if (existsSync(CACHE_DIR)) {
                const files = await import('fs/promises').then((fs) => fs.readdir(CACHE_DIR));
                for (const f of files) {
                    try {
                        await import('fs/promises').then((fs) => fs.unlink(`${CACHE_DIR}/${f}`));
                    }
                    catch { }
                }
            }
        }
        catch { }
    }
}
export const raidhubCache = new RaidHubCache();
