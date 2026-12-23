import { z } from '../mcp/zshim.js';
function fail(err) {
    return {
        content: [
            { type: 'text', text: `Error: ${err instanceof Error ? err.message : String(err)}` },
        ],
        isError: true,
    };
}
// DIM reads lagged a write by 5 to 50 seconds in testing (2026-12-21); poll up to about 60 seconds.
const VERIFY_WAIT_MS = 5_000;
const VERIFY_TRIES = 12;
const CLASS_NAMES = { 0: 'Titan', 1: 'Hunter', 2: 'Warlock', 3: 'Any' };
export function registerDimTools(server, dim) {
    server.tool('get_dim', 'Read your DIM data live from DIM Sync (read-only; use set_dim to change tags or notes): item tags and notes, saved loadouts, and shader or mod tags. Tags are keyed by item instance id, so they join to get_weapons and get_armor ids. Counts come first; use filters for detail. This changes nothing in DIM or in game.', {
        what: z
            .enum(['summary', 'tags', 'loadouts', 'hashtags'])
            .optional()
            .describe('summary (default) gives counts; the others list entries'),
        tag: z
            .enum(['favorite', 'keep', 'infuse', 'junk', 'archive'])
            .optional()
            .describe('Only tags with this value'),
        itemId: z.string().optional().describe('Only the tag for this item instance id'),
        hasNotes: z.boolean().optional().describe('Only entries that have notes'),
        loadoutName: z
            .string()
            .optional()
            .describe('Part of a loadout name; returns those loadouts in full'),
        limit: z.number().int().min(1).max(500).optional().describe('Max entries (default 100)'),
    }, async ({ what, tag, itemId, hasNotes, loadoutName, limit }) => {
        try {
            const mode = what ?? 'summary';
            const comps = mode === 'summary'
                ? ['tags', 'loadouts', 'hashtags']
                : mode === 'tags'
                    ? ['tags']
                    : mode === 'loadouts'
                        ? ['loadouts']
                        : ['hashtags'];
            const p = await dim.getProfile([...comps]);
            const max = limit ?? 100;
            const readTime = new Date().toISOString();
            let body;
            if (mode === 'summary') {
                const byTag = {};
                for (const t of p.tags ?? [])
                    byTag[t.tag ?? 'none (notes only)'] = (byTag[t.tag ?? 'none (notes only)'] ?? 0) + 1;
                body = {
                    readAt: readTime,
                    tagCount: p.tags?.length ?? 0,
                    byTag,
                    withNotes: (p.tags ?? []).filter((t) => t.notes).length,
                    loadoutCount: p.loadouts?.length ?? 0,
                    hashTagCount: p.itemHashTags?.length ?? 0,
                };
            }
            else if (mode === 'tags') {
                const rows = (p.tags ?? []).filter((t) => (!tag || t.tag === tag) &&
                    (!itemId || t.id === itemId) &&
                    (!hasNotes || Boolean(t.notes)));
                body = { readAt: readTime, matches: rows.length, tags: rows.slice(0, max) };
            }
            else if (mode === 'hashtags') {
                const rows = (p.itemHashTags ?? []).filter((t) => (!tag || t.tag === tag) && (!hasNotes || Boolean(t.notes)));
                body = { readAt: readTime, matches: rows.length, hashTags: rows.slice(0, max) };
            }
            else {
                const all = (p.loadouts ?? []).filter((l) => !loadoutName || l.name.toLowerCase().includes(loadoutName.toLowerCase()));
                body = {
                    readAt: readTime,
                    matches: all.length,
                    loadouts: all.slice(0, max).map((l) => loadoutName
                        ? l
                        : {
                            id: l.id,
                            name: l.name,
                            class: CLASS_NAMES[l.classType] ?? l.classType,
                            equipped: l.equipped.length,
                            unequipped: l.unequipped.length,
                            lastUpdated: l.lastUpdatedAt
                                ? new Date(l.lastUpdatedAt).toISOString()
                                : undefined,
                            notes: l.notes,
                        }),
                };
            }
            return { content: [{ type: 'text', text: JSON.stringify(body, null, 2) }] };
        }
        catch (err) {
            return fail(err);
        }
    });
    server.tool('set_dim', 'Change DIM item tags and notes (favorite, keep, infuse, junk, archive). Defaults to a preview (dryRun true) that shows each item before and after and changes nothing. Apply only after the player says yes, with dryRun false. An omitted field is left unchanged, and null clears it. Saves the previous values to a backup file first, then re-reads DIM to verify. Does not touch loadouts, shaders, or anything in game, and never dismantles or locks items.', {
        changes: z
            .array(z.object({
            itemId: z.string().regex(/^\d{1,20}$/).describe('Item instance id (from get_weapons, get_armor, or get_dim)'),
            tag: z
                .enum(['favorite', 'keep', 'infuse', 'junk', 'archive'])
                .nullable()
                .optional()
                .describe('New tag; null removes the tag; omit to leave unchanged'),
            notes: z
                .string()
                .max(1024)
                .nullable()
                .optional()
                .describe('New notes (max 1024 characters); null removes them; omit to leave unchanged'),
        }))
            .min(1)
            .max(50)
            .describe('Up to 50 item changes per call'),
        dryRun: z.boolean().optional().describe('Default true: preview only. Set false only after the player confirms the preview'),
    }, async ({ changes, dryRun }) => {
        try {
            const preview = dryRun !== false;
            const seen = new Set();
            for (const c of changes) {
                if (seen.has(c.itemId))
                    throw new Error(`Duplicate itemId ${c.itemId}; send one change per item`);
                seen.add(c.itemId);
                if (c.tag === undefined && c.notes === undefined)
                    throw new Error(`Change for ${c.itemId} sets neither tag nor notes`);
            }
            const before = await dim.getProfile(['tags']);
            const current = new Map((before.tags ?? []).map((t) => [t.id, t]));
            const resolve = (c) => {
                const cur = current.get(c.itemId);
                const nextTag = c.tag === undefined ? (cur?.tag ?? null) : c.tag;
                const nextNotes = c.notes === undefined ? (cur?.notes ?? null) : c.notes;
                return { cur, nextTag, nextNotes };
            };
            const rows = changes.map((c) => {
                const { cur, nextTag, nextNotes } = resolve(c);
                const same = (cur?.tag ?? null) === nextTag && (cur?.notes ?? null) === nextNotes;
                const warnings = [];
                if (!cur)
                    warnings.push('not currently tagged in DIM (new entry; confirm the id is a real item)');
                if (cur?.tag === 'favorite' && nextTag !== 'favorite')
                    warnings.push('removes a favorite');
                if (nextTag === 'junk')
                    warnings.push('junk tag (DIM only labels it; nothing is dismantled)');
                return {
                    itemId: c.itemId,
                    before: { tag: cur?.tag ?? null, notes: cur?.notes ?? null },
                    after: { tag: nextTag, notes: nextNotes },
                    unchanged: same,
                    warnings,
                };
            });
            const toApply = changes.filter((c, i) => !rows[i].unchanged);
            if (preview || toApply.length === 0) {
                return {
                    content: [
                        {
                            type: 'text',
                            text: JSON.stringify({
                                mode: preview ? 'preview (nothing changed)' : 'nothing to apply',
                                willChange: toApply.length,
                                unchanged: rows.length - toApply.length,
                                changes: rows,
                                next: preview && toApply.length ? 'Ask the player to confirm, then call again with dryRun false.' : undefined,
                            }, null, 2),
                        },
                    ],
                };
            }
            const backupFile = await dim.saveBackup({
                savedAt: new Date().toISOString(),
                previous: toApply.map((c) => {
                    const cur = current.get(c.itemId);
                    return { id: c.itemId, tag: cur?.tag ?? null, notes: cur?.notes ?? null, craftedDate: cur?.craftedDate };
                }),
            });
            const updates = toApply.map((c) => {
                const cur = current.get(c.itemId);
                const payload = { id: c.itemId };
                if (c.tag !== undefined)
                    payload.tag = c.tag;
                if (c.notes !== undefined)
                    payload.notes = c.notes;
                if (cur?.craftedDate)
                    payload.craftedDate = cur.craftedDate;
                return { action: 'tag', payload };
            });
            const res = (await dim.postUpdates(updates));
            const results = res.results ?? [];
            const failed = results
                .map((r, i) => ({ itemId: toApply[i]?.itemId, ...r }))
                .filter((r) => r.status !== 'Success');
            // DIM's read side can lag the write by up to about a minute, so poll instead of checking once.
            const checkAll = async () => {
                const after = await dim.getProfile(['tags']);
                const now = new Map((after.tags ?? []).map((t) => [t.id, t]));
                return toApply.map((c) => {
                    const want = resolve(c);
                    const got = now.get(c.itemId);
                    const ok = (got?.tag ?? null) === want.nextTag && (got?.notes ?? null) === want.nextNotes;
                    return { itemId: c.itemId, verified: ok, now: { tag: got?.tag ?? null, notes: got?.notes ?? null } };
                });
            };
            let verify = await checkAll();
            for (let i = 0; i < VERIFY_TRIES && failed.length === 0 && !verify.every((v) => v.verified); i++) {
                await new Promise((r) => setTimeout(r, VERIFY_WAIT_MS));
                verify = await checkAll();
            }
            return {
                content: [
                    {
                        type: 'text',
                        text: JSON.stringify({
                            mode: 'applied',
                            applied: toApply.length,
                            serverFailures: failed,
                            allVerified: failed.length === 0 && verify.every((v) => v.verified),
                            verify,
                            backupFile,
                            note: verify.every((v) => v.verified)
                                ? 'DIM apps pick up the change on their next sync; refresh DIM if it still shows the old tag.'
                                : 'The server accepted the change but the read side has not caught up yet; re-check with get_dim in a minute before assuming it failed.',
                        }, null, 2),
                    },
                ],
                isError: failed.length > 0,
            };
        }
        catch (err) {
            return fail(err);
        }
    });
}
