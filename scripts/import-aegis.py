#!/usr/bin/env python3
"""Turns the Sustained tab of a downloaded Aegis boss damage sheet into a damage data file. Needs openpyxl.
Usage: import-aegis.py <sheet.xlsx> <out.json>
Keeps weapon and perk damage only: surge, buff, debuff, and Weapons stat are divided back out."""
import json, sys
import openpyxl

wb = openpyxl.load_workbook(sys.argv[1], read_only=True, data_only=True)
updated = max(r[0] for r in wb['Changelog'].iter_rows(min_row=2, max_col=1, values_only=True) if hasattr(r[0], 'year'))
num = lambda v: v if isinstance(v, (int, float)) else None
rows = wb['Sustained'].iter_rows(values_only=True)
head = [str(c).replace('\n', ' ') if c is not None else '' for c in next(rows)]
assert [head[i] for i in (4, 9, 10, 11, 12, 13, 18, 19)] == ['#', 'Base', 'Perk', 'Surge', 'Buff', 'Debuff', 'Total', 'DPS'], f'The tab layout changed: {head}'

STANDARD = {'surge': 1.22, 'empowering': 1.35, 'debuff': 1.3}
weapons, skipped = [], 0
for r in rows:
    name, kind, total, dps = r[0], r[1], num(r[18]), num(r[19])
    if not name or kind not in ('power', 'special', 'primary'):
        continue
    # Divide out the standard buffs, so a row with a smaller surge keeps the difference.
    # A row without a buff never gets it.
    extra = num(r[14]) or 1.0
    skip = []
    for i, (buff, value) in zip((11, 12, 13), STANDARD.items()):
        if num(r[i]):
            extra *= value
        else:
            skip.append(buff)
    title, _, detail = str(name).partition('\n')
    entry = {'name': f'{title} ({detail.strip()})' if detail.strip() else title, 'slot': kind,
             'source': 'Aegis Boss Damage sheet, Sustained tab', 'date': updated.date().isoformat()}
    if skip:
        entry['skipBuffs'] = skip
    if r[5]:
        entry['notes'] = str(r[5])
    # The sheet's own total and DPS: some rows do not compute total as shots times damage.
    if total and dps:
        entry.update(totalDamage=total / extra, emptySeconds=total / dps)
    elif r[4] == 'INF' and dps:
        entry['dps'] = dps / extra
    else:
        skipped += 1
        continue
    weapons.append(entry)

buffs = [{'name': n, 'group': n, 'multiplier': m, 'source': 'Aegis Boss Damage sheet, Sustained tab assumption'}
         for n, m in STANDARD.items()]
with open(sys.argv[2], 'w') as f:
    json.dump({'weapons': weapons, 'buffs': buffs}, f, indent=1)
print(f'{len(weapons)} strategies imported, {skipped} skipped, sheet updated {updated.date()}')
