import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';

const read = (f) => JSON.parse(fs.readFileSync(new URL(`../src/schemas/${f}`, import.meta.url), 'utf8'));

test('docs/index.html lists every tool and is current (rebuild with node docs/build.mjs)', () => {
  const file = new URL('../docs/index.html', import.meta.url);
  const before = fs.readFileSync(file, 'utf8');
  execFileSync(process.execPath, [new URL('../docs/build.mjs', import.meta.url).pathname]);
  const after = fs.readFileSync(file, 'utf8');
  assert.equal(after, before, 'docs/index.html was stale and has been rebuilt; commit it');
  for (const n of [...Object.keys(read('tools.json')), ...Object.keys(read('extensions.json'))]) assert.ok(after.includes(`<code>${n}</code>`), n);
});
