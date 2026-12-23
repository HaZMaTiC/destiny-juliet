// Validates tool arguments against the frozen JSON schemas. Replaces zod. Supports exactly the
// keywords the 67 tool schemas use: type (object, string, number, integer, boolean, array, null),
// properties, required, items, enum, anyOf, pattern, minLength, maxLength, minimum, maximum,
// minItems, maxItems, default. Unknown properties are stripped, as zod objects do by default.
// Issues use the same fields as the old server's errors (code, path, message, ...).

function kind(v) {
  if (v === null) return 'null';
  if (Array.isArray(v)) return 'array';
  return typeof v;
}

function check(schema, value, path, issues) {
  if (Array.isArray(schema.anyOf)) {
    for (const branch of schema.anyOf) {
      const sub = [];
      const out = check(branch, value, path, sub);
      if (sub.length === 0) return out;
    }
    issues.push({ code: 'invalid_union', path, message: 'Invalid input' });
    return value;
  }
  const t = schema.type;
  const got = kind(value);
  const bad = (expected) => {
    issues.push({
      expected,
      code: 'invalid_type',
      path,
      message: `Invalid input: expected ${expected}, received ${got === 'undefined' ? 'undefined' : got}`,
    });
    return value;
  };
  if (t === 'object') {
    if (got !== 'object') return bad('object');
    const out = {};
    const props = schema.properties ?? {};
    const required = new Set(schema.required ?? []);
    for (const [key, sub] of Object.entries(props)) {
      const present = Object.prototype.hasOwnProperty.call(value, key) && value[key] !== undefined;
      if (!present) {
        if (sub.default !== undefined) out[key] = sub.default;
        else if (required.has(key)) check(sub, undefined, [...path, key], issues);
        continue;
      }
      out[key] = check(sub, value[key], [...path, key], issues);
    }
    return out;
  }
  if (t === 'array') {
    if (got !== 'array') return bad('array');
    if (schema.minItems !== undefined && value.length < schema.minItems)
      issues.push({ origin: 'array', code: 'too_small', minimum: schema.minItems, inclusive: true, path, message: `Too small: expected array to have >=${schema.minItems} items` });
    if (schema.maxItems !== undefined && value.length > schema.maxItems)
      issues.push({ origin: 'array', code: 'too_big', maximum: schema.maxItems, inclusive: true, path, message: `Too big: expected array to have <=${schema.maxItems} items` });
    return schema.items ? value.map((v, i) => check(schema.items, v, [...path, i], issues)) : value;
  }
  if (t === 'string') {
    if (got !== 'string') return bad('string');
    if (schema.enum && !schema.enum.includes(value)) {
      issues.push({ code: 'invalid_value', values: schema.enum, path, message: `Invalid option: expected one of ${schema.enum.map((e) => JSON.stringify(e)).join('|')}` });
      return value;
    }
    if (schema.minLength !== undefined && value.length < schema.minLength)
      issues.push({ origin: 'string', code: 'too_small', minimum: schema.minLength, inclusive: true, path, message: `Too small: expected string to have >=${schema.minLength} characters` });
    if (schema.maxLength !== undefined && value.length > schema.maxLength)
      issues.push({ origin: 'string', code: 'too_big', maximum: schema.maxLength, inclusive: true, path, message: `Too big: expected string to have <=${schema.maxLength} characters` });
    if (schema.pattern !== undefined && !new RegExp(schema.pattern).test(value))
      issues.push({ origin: 'string', code: 'invalid_format', format: 'regex', pattern: `/${schema.pattern}/`, path, message: `Invalid string: must match pattern /${schema.pattern}/` });
    return value;
  }
  if (t === 'number' || t === 'integer') {
    if (got !== 'number' || Number.isNaN(value)) return bad(t === 'integer' ? 'int' : 'number');
    if (t === 'integer' && !Number.isInteger(value)) return bad('int');
    if (schema.enum && !schema.enum.includes(value)) {
      issues.push({ code: 'invalid_value', values: schema.enum, path, message: `Invalid option: expected one of ${schema.enum.map((e) => JSON.stringify(e)).join('|')}` });
      return value;
    }
    if (schema.minimum !== undefined && value < schema.minimum)
      issues.push({ origin: t === 'integer' ? 'int' : 'number', code: 'too_small', minimum: schema.minimum, inclusive: true, path, message: `Too small: expected ${t === 'integer' ? 'int' : 'number'} to be >=${schema.minimum}` });
    if (schema.maximum !== undefined && value > schema.maximum)
      issues.push({ origin: t === 'integer' ? 'int' : 'number', code: 'too_big', maximum: schema.maximum, inclusive: true, path, message: `Too big: expected ${t === 'integer' ? 'int' : 'number'} to be <=${schema.maximum}` });
    return value;
  }
  if (t === 'boolean') return got === 'boolean' ? value : bad('boolean');
  if (t === 'null') return value === null ? value : bad('null');
  return value; // schema with no type keyword accepts anything
}

/** Returns { ok, value, issues }. `value` has unknown properties stripped and defaults applied. */
export function validate(schema, value) {
  const issues = [];
  const out = check(schema, value ?? {}, [], issues);
  return { ok: issues.length === 0, value: out, issues };
}
