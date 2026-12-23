// Stand-in for zod in the ported tool code. Schemas now live in src/schemas/tools.json and are enforced by src/mcp/validate.js,
// so the schema-building calls in ported files do nothing. Every property access and call returns the same inert object.
const inert = new Proxy(function () {}, {
  get: (_t, prop) => (prop === Symbol.toPrimitive || prop === 'then' ? undefined : inert),
  apply: () => inert,
});
export const z = inert;
