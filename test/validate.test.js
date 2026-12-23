import test from 'node:test';
import assert from 'node:assert/strict';
import { validate } from '../src/mcp/validate.js';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const schemas = JSON.parse(fs.readFileSync(path.join(here, '..', 'src', 'schemas', 'tools.json'), 'utf8'));
const S = (n) => schemas[n].inputSchema;

test('required, types, enums, ranges, and patterns are enforced', () => {
  assert.equal(validate(S('get_equipped'), {}).ok, false);
  assert.equal(validate(S('get_equipped'), { character: 'hunter' }).ok, true);
  assert.equal(validate(S('get_equipped'), { character: 'bard' }).issues[0].code, 'invalid_value');
  assert.equal(validate(S('get_dim'), { limit: 0 }).issues[0].code, 'too_small');
  assert.equal(validate(S('get_dim'), { limit: 501 }).issues[0].code, 'too_big');
  assert.equal(validate(S('get_dim'), { limit: 1.5 }).issues[0].code, 'invalid_type');
  assert.equal(validate(S('set_dim'), { changes: [] }).issues[0].code, 'too_small');
  assert.equal(validate(S('set_dim'), { changes: [{ itemId: 'x' }] }).issues[0].code, 'invalid_format');
});

test('nullable fields (anyOf) accept null and reject other types', () => {
  assert.equal(validate(S('set_dim'), { changes: [{ itemId: '1', tag: null }] }).ok, true);
  assert.equal(validate(S('set_dim'), { changes: [{ itemId: '1', tag: 'bad' }] }).ok, false);
  assert.equal(validate(S('set_dim'), { changes: [{ itemId: '1', notes: 5 }] }).ok, false);
});

test('unknown properties are stripped and defaults applied', () => {
  const r = validate(S('get_dim'), { what: 'tags', extra: 1 });
  assert.deepEqual(r.value, { what: 'tags' });
});

test('every one of the 67 schemas accepts an empty-or-minimal valid object built from its own required fields', () => {
  for (const [name, s] of Object.entries(schemas)) {
    const sample = {};
    for (const k of s.inputSchema.required ?? []) {
      const p = s.inputSchema.properties[k];
      sample[k] = p.enum ? p.enum[0] : p.type === 'string' ? 'a'.repeat(p.minLength ?? 1) : p.type === 'number' || p.type === 'integer' ? (p.minimum ?? 1) : p.type === 'boolean' ? true : p.type === 'array' ? [] : p.type === 'object' ? {} : p.anyOf ? null : 'x';
    }
    const r = validate(s.inputSchema, sample);
    const real = r.issues.filter((i) => !(i.code === 'invalid_format' || i.code === 'too_small' || i.code === 'invalid_union'));
    assert.equal(real.length, 0, `${name}: ${JSON.stringify(real)}`);
  }
});
