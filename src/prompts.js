// The 6 prompts of the frozen contract, ported verbatim. Argument schemas and descriptions live in
// schemas/prompts.json (frozen from the running server); only the text builders are here.

export function registerPrompts(server) {
  server.prompt('weapon_perk_lookup', ({ weaponName }) => ({
    messages: [
      {
        role: 'user',
        content: {
          type: 'text',
          text: `To find perks for ${weaponName || 'a weapon'}:

1. Find the weapon's hash on light.gg or d2gunsmith.com (the number in the URL)
2. Use get_item_details with that hash to see all possible perks with names

Note: The Bungie Armory Search API is deprecated, so you cannot search by name directly.

Common weapon hashes:
- Fatebringer: 2171478765
- The Navigator: 1536541570  
- Conditional Finality: 1716319596
- Cloudstrike: 1193238894`,
        },
      },
    ],
  })
);

  server.prompt('activity_count_lookup', ({ activityName, bungieName }) => ({
    messages: [
      {
        role: 'user',
        content: {
          type: 'text',
          text: `To count how many times ${bungieName || 'a player'} has run ${activityName || 'an activity'}:

1. Use search_player with their Bungie Name (format: "Name#1234") to get membershipType and membershipId
2. Use get_profile to get their character IDs
3. Use get_activity_history for each character with:
   - mode: 4 for Raids, 82 for Dungeons, 46 for Nightfalls, 0 for all
   - count: 250 (max per request)
   - Paginate through results until you reach the desired start date
4. Match activities by looking up directorActivityHash with get_item_definition
5. Count completions (where values.completed.basic.value === 1)
6. Deduplicate across characters using instanceId`,
        },
      },
    ],
  })
);

  server.prompt('player_lookup', ({ bungieName }) => ({
    messages: [
      {
        role: 'user',
        content: {
          type: 'text',
          text: `To look up ${bungieName || 'a player'}:

1. Use search_player with Bungie Name (format: "DisplayName#1234")
2. This returns membershipType (platform) and membershipId
3. Use get_profile with those to see characters, power levels, and play time
4. Use get_character for detailed stats on a specific character

Common membershipType values:
- 1: Xbox
- 2: PlayStation  
- 3: Steam
- 6: Epic Games`,
        },
      },
    ],
  })
);

  server.prompt('weapon_image_lookup', ({ weaponName }) => ({
    messages: [
      {
        role: 'user',
        content: {
          type: 'text',
          text: `To get an image for ${weaponName || 'a weapon'}:

1. Use search_items with the weapon name to find its hash
2. Use get_item_image with that hash to get the actual image

The image returned will be the weapon's screenshot if available, otherwise the icon.`,
        },
      },
    ],
  })
);

  server.prompt('destiny_hash_system', () => ({
    messages: [
      {
        role: 'user',
        content: {
          type: 'text',
          text: `# Destiny 2 Hash System

The Bungie API uses numeric hash identifiers for all game entities. Most tools in this MCP automatically resolve hashes to human-readable names.

## Hash Types and Resolution Tools

| Hash Type | Found In | Resolution Tool |
|-----------|----------|-----------------|
| Item Hash | Equipment, rewards, perks | get_item_definition or search_items |
| Activity Hash | Activity history, PGCR | get_activity_definition |
| Plug Set Hash | Item socket definitions | get_plug_set |

## Tools That Auto-Resolve Names

These tools automatically look up names from hashes:
- **get_activity_history**: Resolves activity names from directorActivityHash
- **get_pgcr**: Resolves activity name from referenceId
- **get_item_details**: Resolves item name and all perk names in sockets
- **get_plug_set**: Resolves all perk names in the plug set
- **get_activity_definition**: Returns formatted activity details with name

## Manual Hash Resolution

If you encounter a raw hash, use:
- **Items/Perks**: get_item_definition with itemHash
- **Activities**: get_activity_definition with activityHash
- **Perk sets**: get_plug_set with plugSetHash

## Common Activity Mode Types

- 0: None/All
- 4: Raid
- 5: AllPvP
- 6: Patrol
- 7: AllPvE
- 16: Nightfall
- 18: AllStrikes
- 46: Scored Nightfall
- 82: Dungeon
- 84: Trials of Osiris`,
        },
      },
    ],
  })
);

  server.prompt('pantheon_helper', () => ({
  messages: [
    {
      role: 'user',
      content: {
        type: 'text',
        text: `# Pantheon Helper

Use this helper when users ask about Pantheon activities.

## Current Active Pantheon Rotation

- Pantheon: Insurrection Prime Revolutionary: Customize (hash: 747671496)
- Pantheon: Morgeth Surpassing: Customize (hash: 2530656885)
- Pantheon: Calus Resplendent: Customize (hash: 1516551982)

## Guidance

- Prefer these three hashes first for current Pantheon questions.
- If users ask for verification, resolve with get_activity_definition using the hash.
- If users ask for completions, use get_activity_stats and filter by activityHash.
- If users ask for run-level details, use get_activity_history and then get_pgcr.

## Notes

- Pantheon has multiple legacy/reprise entries in DestinyActivityDefinition.
- The three hashes above are the active set to prioritize in responses.`,
      },
    },
  ],
}));

}
