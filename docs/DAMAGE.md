# Boss damage data

`boss_damage` ranks weapons using only the numbers you give it. It reads every `.json` file in `JULIET/damage` in iCloud Drive (or in the JULIET home folder without iCloud). These files are personal data and are not part of the repository.

```json
{
  "weapons": [
    { "name": "Example weapon", "damagePerShot": 1000, "shotsPerMinute": 60, "magazine": 4,
      "reloadSeconds": 2.5, "totalAmmo": 20, "source": "who measured it, and where", "date": "2026-01-01" }
  ],
  "buffs": [
    { "name": "Example buff", "group": "weapon perk", "multiplier": 1.2, "source": "who measured it" }
  ]
}
```

- Every entry needs a `name` and a `source`, or it is skipped.
- Buffs in the same `group` do not stack: the strongest one applies. Buffs in different groups multiply.
- `burstDps` is full fire rate, `sustainedDps` uses all ammo including reloads, and `phaseDamage` is what lands within the phase.
- Not modeled yet: perks that change ammo or reload speed, weapon swapping, charge and draw time beyond `shotsPerMinute`, and damage over time.
- The numbers above are made up to show the format.
