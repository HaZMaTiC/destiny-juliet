/**
 * DIM Sync API client (https://github.com/DestinyItemManager/dim-api): your DIM tags, notes, loadouts, and tracked data.
 *
 * Flow, all server-side so no secret ever appears in chat:
 *  1. Register a DIM API key once (POST /new_app) using your own Bungie API key and a localhost origin. Cached in ~/.destiny-juliet/dim.json.
 *  2. Trade your Bungie access token for a DIM token (POST /auth/token), cached in ~/.destiny-juliet/dim-token.json (mode 600).
 *  3. Read with GET /profile. Writes use POST /profile with ProfileUpdate items; set_dim uses postUpdates() after a preview.
 */
import { createHash } from 'node:crypto';
import { URLSearchParams } from 'node:url';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const DIM_BASE = 'https://api.destinyitemmanager.com';
// Must be a localhost-style origin, which is the only kind DIM issues personal keys for.
const DIM_ORIGIN = 'https://localhost:7777';
// DIM responses are small; 30 seconds covers a slow connection.
const TIMEOUT_MS = 30_000;
// DIM tokens last 30 days; renewing a day early avoids using one at the edge of expiry.
const TOKEN_RENEW_MARGIN_MS = 24 * 60 * 60 * 1000;
function detail(data) {
    if (typeof data === 'string')
        return data.slice(0, 200);
    const d = data;
    return d?.message ?? d?.error ?? 'no detail';
}
export class DimService {
    oauth;
    bungieApiKey;
    inventory;
    dir;
    key = null;
    token = null;
    constructor(oauth, bungieApiKey, inventory, dir) {
        this.oauth = oauth;
        this.bungieApiKey = bungieApiKey;
        this.inventory = inventory;
        this.dir = dir || path.join(os.homedir(), '.destiny-juliet');
    }
    async http(method, url, headers, body) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
        try {
            const res = await fetch(url, {
                method,
                headers: { ...headers, ...(body ? { 'Content-Type': 'application/json' } : {}) },
                body: body ? JSON.stringify(body) : undefined,
                signal: controller.signal,
            });
            const text = await res.text();
            let data = text;
            try {
                data = text ? JSON.parse(text) : {};
            }
            catch {
                /* keep text */
            }
            return { status: res.status, data: data };
        }
        finally {
            clearTimeout(timer);
        }
    }
    async readJson(file) {
        try {
            return JSON.parse(await fs.readFile(path.join(this.dir, file), 'utf8'));
        }
        catch {
            return null;
        }
    }
    async writeJson(file, value) {
        await fs.mkdir(this.dir, { recursive: true });
        await fs.writeFile(path.join(this.dir, file), JSON.stringify(value, null, 2), { mode: 0o600 });
    }
    /** Register (or recover) the personal DIM API key. The app id is derived from a hash so repeat calls recover the same key. */
    async ensureKey() {
        if (this.key)
            return this.key;
        const saved = await this.readJson('dim.json');
        if (saved?.dimApiKey) {
            this.key = saved;
            return saved;
        }
        const appId = `juliet-${createHash('sha256').update(this.bungieApiKey).digest('hex').slice(0, 10)}`;
        const { status, data } = await this.http('POST', `${DIM_BASE}/new_app`, {}, { id: appId, bungieApiKey: this.bungieApiKey, origin: DIM_ORIGIN });
        if (status !== 200 || !data.app?.dimApiKey) {
            throw new Error(`DIM key registration failed (HTTP ${status}): ${detail(data)}`);
        }
        this.key = { appId: data.app.id, dimApiKey: data.app.dimApiKey, origin: data.app.origin };
        await this.writeJson('dim.json', this.key);
        return this.key;
    }
    async ensureToken(force = false) {
        if (!force && this.token && Date.now() < this.token.expiresAt - TOKEN_RENEW_MARGIN_MS)
            return this.token;
        const bungie = await this.oauth.load();
        if (!bungie)
            throw new Error('Not signed in to Bungie. Run node src/cli.js auth first.');
        if (!force) {
            const saved = await this.readJson('dim-token.json');
            if (saved &&
                saved.bungieMembershipId === bungie.membership_id &&
                Date.now() < saved.expiresAt - TOKEN_RENEW_MARGIN_MS) {
                this.token = saved;
                return saved;
            }
        }
        const key = await this.ensureKey();
        const bungieAccessToken = await this.oauth.getAccessToken();
        const { status, data } = await this.http('POST', `${DIM_BASE}/auth/token`, { 'X-API-Key': key.dimApiKey }, { bungieAccessToken, membershipId: bungie.membership_id });
        if (status !== 200 || !data.accessToken) {
            throw new Error(`DIM sign-in failed (HTTP ${status}): ${detail(data)}`);
        }
        this.token = {
            accessToken: data.accessToken,
            expiresAt: Date.now() + (data.expiresInSeconds ?? 30 * 24 * 3600) * 1000,
            bungieMembershipId: bungie.membership_id,
        };
        await this.writeJson('dim-token.json', this.token);
        return this.token;
    }
    /** Authenticated call to the DIM API; re-signs in once if the token was rejected. */
    async request(method, pathAndQuery, body) {
        for (let attempt = 0; attempt < 2; attempt++) {
            const key = await this.ensureKey();
            const token = await this.ensureToken(attempt > 0);
            const { status, data } = await this.http(method, `${DIM_BASE}${pathAndQuery}`, { 'X-API-Key': key.dimApiKey, Authorization: `Bearer ${token.accessToken}` }, body);
            if (status === 401 && attempt === 0)
                continue;
            if (status < 200 || status >= 300) {
                throw new Error(`DIM request failed (HTTP ${status}): ${detail(data)}`);
            }
            return data;
        }
        throw new Error('DIM request failed after re-signing in');
    }
    /** Read tags, loadouts, and hash tags for the cross-save primary Destiny profile. */
    async getProfile(components) {
        const m = await this.inventory.getMembership();
        const q = new URLSearchParams({
            platformMembershipId: m.membershipId,
            destinyVersion: '2',
            components: components.join(','),
        });
        const raw = await this.request('GET', `/profile?${q.toString()}`);
        return raw;
    }
    /** Used only by set_dim, and only after a preview and an explicit dryRun false. */
    async postUpdates(updates) {
        const m = await this.inventory.getMembership();
        return this.request('POST', '/profile', {
            platformMembershipId: m.membershipId,
            destinyVersion: 2,
            updates,
        });
    }
    /** Saves the previous values of annotations about to change, so a change can be undone. Returns the file path. */
    async saveBackup(data) {
        const dir = path.join(this.dir, 'dim-backups');
        await fs.mkdir(dir, { recursive: true, mode: 0o700 });
        const file = path.join(dir, `${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
        await fs.writeFile(file, JSON.stringify(data, null, 2), { mode: 0o600 });
        return file;
    }
    status() {
        return {
            keyRegistered: Boolean(this.key),
            tokenValidUntil: this.token ? new Date(this.token.expiresAt).toISOString() : null,
        };
    }
}
