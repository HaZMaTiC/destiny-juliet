import { z } from '../mcp/zshim.js';
import { NotSignedInError } from '../auth/oauth.js';
import { authedPost } from '../api/authed.js';
const CharacterEnum = z.enum(['hunter', 'titan', 'warlock']);
/** Bungie's loadout colours and icons have no names; these follow the order in the
 * game's (and DIM's) picker, as seen 28/09/2026. Index = position - 1. */
const COLOR_NAMES = [
    'black',
    'light grey',
    'dark grey',
    'cyan',
    'steel blue',
    'light blue',
    'blue',
    'navy',
    'gold',
    'brown',
    'green',
    'teal',
    'lime',
    'orange',
    'pink',
    'plum',
    'lilac',
    'indigo',
    'red',
    'maroon',
    'hot pink',
    'wine',
];
const ICON_NAMES = [
    'tree',
    'guardian',
    'crucible',
    'solar',
    'void',
    'arc',
    'strand',
    'spider',
    'stasis',
    'swords',
    'iron banner',
    'sword',
    'chevrons',
    'serpent',
    'eye',
    'skull',
    'traveler',
    'wolves',
    'bull',
    'hexagon',
    'wings',
];
const PickSchema = z.union([z.number().int(), z.string()]).optional();
function toIndex(v, names, what) {
    if (v === undefined || typeof v === 'number')
        return v;
    const n = Number(v);
    if (!Number.isNaN(n))
        return n;
    const i = names.indexOf(v.toLowerCase().trim());
    if (i < 0)
        throw new Error(`Unknown ${what} "${v}". Options: ${names.join(', ')} (or 1-${names.length})`);
    return i + 1;
}
function text(t, isError = false) {
    return { content: [{ type: 'text', text: t }], ...(isError ? { isError: true } : {}) };
}
function errorResult(err) {
    return text(err instanceof NotSignedInError
        ? err.message
        : `Error: ${err instanceof Error ? err.message : String(err)}`, true);
}
function describe(lo, detail) {
    const title = `${lo.className} slot ${lo.index + 1}: ${lo.empty ? '(empty)' : lo.name || '(unnamed)'}`;
    if (lo.empty)
        return title;
    const lines = lo.items.map((i) => {
        const plugs = detail && i.plugs.length ? `: ${i.plugs.join(', ')}` : '';
        return `  - ${i.name}${i.type ? ` (${i.type})` : ''}${plugs}`;
    });
    return [title, ...lines].join('\n');
}
export function registerLoadoutTools(server, oauth, apiKey, inventory) {
    async function findSlot(character, slot) {
        const all = await inventory.getLoadouts(true);
        const lo = all.find((l) => l.className.toLowerCase() === character && l.index === slot - 1);
        if (!lo)
            throw new Error(`No loadout slot ${slot} on ${character}`);
        return lo;
    }
    async function resolveIdentifiers(current, name, color, icon) {
        const defs = await inventory.getLoadoutDefs();
        let nameHash = current.empty ? 0 : current.nameHash;
        if (name) {
            const hit = Object.entries(defs.loadoutNames).find(([, n]) => n.toLowerCase() === name.toLowerCase());
            if (!hit) {
                throw new Error(`"${name}" is not an in-game loadout name. Available: ${[...new Set(Object.values(defs.loadoutNames))].sort().join(', ')}`);
            }
            nameHash = Number(hit[0]);
        }
        const pick = (list, n, fallback, what) => {
            if (n === undefined)
                return fallback;
            if (n < 1 || n > list.length)
                throw new Error(`${what} must be 1 to ${list.length}`);
            return list[n - 1];
        };
        // Empty slots report 0 for name/colour/icon, and Bungie rejects a snapshot that sends
        // zeros (error 1622 DestinyInvalidRequest), so fall back to the first preset of each.
        // The lowest hash is not always a selectable preset, so prefer a known one by name.
        const presetHash = (n) => Object.entries(defs.loadoutNames).find(([, v]) => v.toLowerCase() === n.toLowerCase())?.[0];
        const firstName = Number(presetHash('Crucible') ?? presetHash('PvE') ?? Object.keys(defs.loadoutNames)[0] ?? 0);
        return {
            nameHash: nameHash || firstName,
            colorHash: pick(defs.loadoutColors, color, (current.empty ? 0 : current.colorHash) || defs.loadoutColors[0], 'color'),
            iconHash: pick(defs.loadoutIcons, icon, (current.empty ? 0 : current.iconHash) || defs.loadoutIcons[0], 'icon'),
        };
    }
    server.tool('get_loadouts', "List the user's in-game (Bungie) loadouts for each character: slot, name and items. Set detail to include subclass aspects/fragments and armour mods. Requires sign-in. (DIM loadouts are stored by DIM and are not visible here.)", {
        character: CharacterEnum.optional().describe('Only this character'),
        detail: z.boolean().optional().describe('Include plugs (aspects, fragments, mods) per item'),
        includeEmpty: z.boolean().optional().describe('Also list empty slots (default false)'),
    }, async ({ character, detail, includeEmpty }) => {
        try {
            const all = await inventory.getLoadouts(true);
            const rows = all.filter((l) => (!character || l.className.toLowerCase() === character) && (includeEmpty || !l.empty));
            const empty = all.filter((l) => l.empty && (!character || l.className.toLowerCase() === character)).length;
            return text([
                `${rows.length} loadout(s) shown; ${empty} empty slot(s)${includeEmpty ? '' : ' hidden'}.`,
                '',
                ...rows.map((l) => describe(l, detail ?? false)),
            ].join('\n'));
        }
        catch (err) {
            return errorResult(err);
        }
    });
    server.tool('equip_loadout', "Equip one of the user's in-game loadouts on a character. The character must be in orbit, in a social space or offline. Requires sign-in.", {
        character: CharacterEnum,
        slot: z
            .number()
            .int()
            .min(1)
            .max(20)
            .describe('Loadout slot number as shown by get_loadouts (1-based)'),
    }, async ({ character, slot }) => {
        try {
            const lo = await findSlot(character, slot);
            if (lo.empty)
                return text(`${character} slot ${slot} is empty; nothing to equip.`, true);
            const m = await inventory.getMembership();
            await authedPost(oauth, apiKey, '/Destiny2/Actions/Loadouts/EquipLoadout/', {
                loadoutIndex: lo.index,
                characterId: lo.characterId,
                membershipType: m.membershipType,
            });
            inventory.invalidate();
            return text(`Equipped ${lo.className} slot ${slot}: ${lo.name || '(unnamed)'}.`);
        }
        catch (err) {
            return errorResult(err);
        }
    });
    server.tool('snapshot_loadout', "Save the character's currently equipped gear (weapons, armour, subclass setup) into an in-game loadout slot, overwriting whatever the slot held. Optionally set the slot's name (one of Bungie's preset names), colour and icon (1-based index). Requires sign-in.", {
        character: CharacterEnum,
        slot: z.number().int().min(1).max(20),
        name: z
            .string()
            .optional()
            .describe('Preset loadout name, e.g. "Crucible"; get the list from an error if unsure'),
        color: PickSchema.describe(`Colour name or number (1-based): ${COLOR_NAMES.join(', ')}`),
        icon: PickSchema.describe(`Icon name or number (1-based): ${ICON_NAMES.join(', ')}`),
    }, async ({ character, slot, name, color, icon }) => {
        try {
            const lo = await findSlot(character, slot);
            const ids = await resolveIdentifiers(lo, name, toIndex(color, COLOR_NAMES, 'colour'), toIndex(icon, ICON_NAMES, 'icon'));
            const m = await inventory.getMembership();
            await authedPost(oauth, apiKey, '/Destiny2/Actions/Loadouts/SnapshotLoadout/', {
                loadoutIndex: lo.index,
                characterId: lo.characterId,
                membershipType: m.membershipType,
                ...ids,
            });
            inventory.invalidate();
            const was = lo.empty
                ? 'an empty slot'
                : `"${lo.name || 'unnamed'}" (${lo.items.map((i) => i.name).join(', ')})`;
            return text(`Saved current ${lo.className} gear to slot ${slot}. It previously held ${was}.`);
        }
        catch (err) {
            return errorResult(err);
        }
    });
    server.tool('rename_loadout', "Change an in-game loadout's name (one of Bungie's preset names), colour or icon without changing its items. Requires sign-in.", {
        character: CharacterEnum,
        slot: z.number().int().min(1).max(20),
        name: z.string().optional(),
        color: PickSchema.describe(`Colour name or number: ${COLOR_NAMES.join(', ')}`),
        icon: PickSchema.describe(`Icon name or number: ${ICON_NAMES.join(', ')}`),
    }, async ({ character, slot, name, color, icon }) => {
        try {
            const lo = await findSlot(character, slot);
            if (lo.empty)
                return text(`${character} slot ${slot} is empty; snapshot gear into it first.`, true);
            const ids = await resolveIdentifiers(lo, name, toIndex(color, COLOR_NAMES, 'colour'), toIndex(icon, ICON_NAMES, 'icon'));
            const m = await inventory.getMembership();
            await authedPost(oauth, apiKey, '/Destiny2/Actions/Loadouts/UpdateLoadoutIdentifiers/', {
                loadoutIndex: lo.index,
                characterId: lo.characterId,
                membershipType: m.membershipType,
                ...ids,
            });
            inventory.invalidate();
            return text(`Updated ${lo.className} slot ${slot}.`);
        }
        catch (err) {
            return errorResult(err);
        }
    });
    server.tool('clear_loadout', "Clear one of the user's in-game loadout slots (removes its items and name). Reports what the slot held. Requires sign-in.", {
        character: CharacterEnum,
        slot: z.number().int().min(1).max(20),
    }, async ({ character, slot }) => {
        try {
            const lo = await findSlot(character, slot);
            if (lo.empty)
                return text(`${character} slot ${slot} is already empty.`);
            const m = await inventory.getMembership();
            await authedPost(oauth, apiKey, '/Destiny2/Actions/Loadouts/ClearLoadout/', {
                loadoutIndex: lo.index,
                characterId: lo.characterId,
                membershipType: m.membershipType,
            });
            inventory.invalidate();
            return text(`Cleared ${lo.className} slot ${slot}. It held "${lo.name || 'unnamed'}" (${lo.items.map((i) => i.name).join(', ')}).`);
        }
        catch (err) {
            return errorResult(err);
        }
    });
}
