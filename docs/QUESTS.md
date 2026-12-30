# Quest tracking

`quest_tracker` shows the quests each character holds, the current step, its progress, and any saved how-to note.

How-to notes are optional `*.json` files in the `quests` folder (iCloud Drive `JULIET/quests` when iCloud is available):

```json
{ "notes": [ { "quest": "Quest or step name", "step": 2, "note": "How to do it.", "source": "Where this came from", "date": "2026-12-29" } ] }
```

`quest`, `note`, and `source` are required. Leave out `step` for a note about the whole quest.
