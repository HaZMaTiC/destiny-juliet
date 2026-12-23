import { z } from '../mcp/zshim.js';
import { NotSignedInError } from '../auth/oauth.js';
function text(t) {
    return { content: [{ type: 'text', text: t }] };
}
function errorResult(err) {
    const msg = err instanceof NotSignedInError
        ? err.message
        : `Error: ${err instanceof Error ? err.message : String(err)}`;
    return { content: [{ type: 'text', text: msg }], isError: true };
}
const TIER_RANK = { top: 3, pve: 2, listed: 1, pvp: 0 };
const TIER_LABEL = {
    top: 'God roll',
    pve: 'Recommended PvE roll',
    listed: 'Recommended roll',
    pvp: 'Recommended PvP roll',
};
function analyse(columns, entries, plugName) {
    const availHashes = new Set();
    const availNames = new Set();
    const selHashes = new Set();
    const selNames = new Set();
    for (const c of columns) {
        for (const o of c.options) {
            availHashes.add(o.hash);
            availNames.add(o.name.toLowerCase());
        }
        selHashes.add(c.selectedHash);
        selNames.add(c.selected.toLowerCase());
    }
    // Names are compared too, so enhanced and base versions of a perk count as the same perk.
    const has = (h, hashes, names) => {
        if (hashes.has(h))
            return true;
        const n = plugName(h);
        return !!n && names.has(n.toLowerCase());
    };
    const seen = new Set();
    const matches = [];
    for (const e of entries) {
        if (!e.perks.length)
            continue;
        if (!e.perks.every((h) => has(h, availHashes, availNames)))
            continue;
        const slottedNow = e.perks.every((h) => has(h, selHashes, selNames));
        const perks = e.perks.map((h) => plugName(h) ?? `#${h}`);
        const key = `${e.tier}|${slottedNow}|${perks.join(',')}`;
        if (seen.has(key))
            continue;
        seen.add(key);
        matches.push({
            tier: e.tier,
            slottedNow,
            perks,
            notes: e.notes.length > 300 ? `${e.notes.slice(0, 300)}...` : e.notes,
            tags: e.tags,
        });
    }
    matches.sort((a, b) => TIER_RANK[b.tier] - TIER_RANK[a.tier] || Number(b.slottedNow) - Number(a.slottedNow));
    return matches;
}
function verdictOf(onList, matches) {
    if (!onList)
        return 'Not on the community wish list';
    if (!matches.length)
        return 'On the wish list, but this copy has no recommended roll available';
    const active = matches.filter((m) => m.slottedNow).sort((a, b) => TIER_RANK[b.tier] - TIER_RANK[a.tier])[0];
    if (active)
        return `${TIER_LABEL[active.tier]} (slotted now)`;
    return `${TIER_LABEL[matches[0].tier]} available, not slotted`;
}
export function registerWishlistTools(server, inventory, defsCache, wishlist) {
    server.tool('check_wishlist', 'Check weapons against the community DIM wish list (Voltron). Pass an item instance id, a weapon name, or equippedOn to check what a character is holding; or an itemHash plus perkHashes to test a specific roll. Returns whether the roll is a recognized God roll or recommended roll (slotted now, or available on the copy) with community notes and tags. Requires sign-in for inventory lookups.', {
        itemId: z.string().optional().describe('Item instance id of one of your weapons'),
        name: z.string().optional().describe('Part of a weapon name; checks every copy you own'),
        equippedOn: z
            .enum(['hunter', 'titan', 'warlock'])
            .optional()
            .describe("Check the weapons currently equipped on this character"),
        itemHash: z.number().int().optional().describe('Weapon item hash (use with perkHashes)'),
        perkHashes: z
            .array(z.number().int())
            .optional()
            .describe('Perk plug hashes to test against the wish list for itemHash'),
        refresh: z.boolean().optional().describe('Re-download the wish list from GitHub'),
    }, async ({ itemId, name, equippedOn, itemHash, perkHashes, refresh }) => {
        try {
            const [wl, defs] = await Promise.all([wishlist.get(refresh), defsCache.get()]);
            const plugName = (h) => defs.plugs[String(h)]?.n;
            const header = {
                source: wl.source,
                title: wl.title.slice(0, 120),
                recommendedRolls: wl.count,
                weaponsCovered: wl.index.size,
            };
            // Mode: test a specific roll by hash, no inventory needed
            if (itemHash !== undefined && perkHashes) {
                const entries = wl.index.get(itemHash) ?? [];
                const columns = perkHashes.map((h, i) => ({
                    socketIndex: i,
                    label: 'Perk',
                    selected: plugName(h) ?? `#${h}`,
                    selectedHash: h,
                    options: [{ name: plugName(h) ?? `#${h}`, hash: h, enhanced: false, canInsert: true }],
                }));
                const matches = analyse(columns, entries, plugName);
                return text(JSON.stringify({
                    wishlist: header,
                    itemHash,
                    onWishlist: entries.length > 0,
                    godRoll: matches.some((m) => m.tier === 'top' && m.slottedNow),
                    verdict: verdictOf(entries.length > 0, matches),
                    matches: matches.slice(0, 5),
                }, null, 2));
            }
            const all = await inventory.getWeapons();
            let rows = [];
            if (itemId)
                rows = all.filter((r) => r.itemId === itemId.replace(/"/g, ''));
            else if (equippedOn)
                rows = all.filter((r) => r.equipped && r.location.toLowerCase() === equippedOn);
            else if (name)
                rows = all.filter((r) => r.name.toLowerCase().includes(name.toLowerCase())).slice(0, 15);
            else
                return errorResult(new Error('Give itemId, name, equippedOn, or itemHash with perkHashes'));
            if (!rows.length)
                return errorResult(new Error('No matching weapons found'));
            // Reissued weapons share a name but not a hash, so look up every hash with the same name
            const hashesByName = new Map();
            for (const r of all) {
                const k = r.name.toLowerCase();
                const set = hashesByName.get(k) ?? new Set();
                set.add(r.itemHash);
                hashesByName.set(k, set);
            }
            const results = rows.map((r) => {
                const hashes = hashesByName.get(r.name.toLowerCase()) ?? new Set([r.itemHash]);
                const entries = [...hashes].flatMap((h) => wl.index.get(h) ?? []);
                const matches = analyse(r.columns, entries, plugName);
                return {
                    itemId: r.itemId,
                    name: r.name,
                    type: r.type,
                    itemHash: r.itemHash,
                    location: r.location,
                    equipped: r.equipped,
                    slottedPerks: r.columns.map((c) => `${c.label}: ${c.selected}`),
                    onWishlist: entries.length > 0,
                    godRollSlotted: matches.some((m) => m.tier === 'top' && m.slottedNow),
                    godRollAvailable: matches.some((m) => m.tier === 'top'),
                    verdict: verdictOf(entries.length > 0, matches),
                    matches: matches.slice(0, 5),
                };
            });
            return text(JSON.stringify({ wishlist: header, results }, null, 2));
        }
        catch (err) {
            return errorResult(err);
        }
    });
}
