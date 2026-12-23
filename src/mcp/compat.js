// Lets ported tool code call server.tool(name, description, schema, handler) unchanged.
// Description and schema are ignored (the frozen contract in src/schemas/tools.json supplies them).
// Tools named in `skip` are not registered (used to hold back write tools until they have passed their live tests).
// Handlers that use the manifest wait for it first, because JULIET loads the manifest in the background.
export function legacyServer(server, manifest, { skip = new Set() } = {}) {
  return {
    tool(name, _description, _schema, handler) {
      if (skip.has(name)) return;
      const needsManifest = /manifest/i.test(String(handler));
      server.tool(name, async (args, extra) => {
        if (needsManifest && manifest) {
          try {
            await manifest.ensureReady();
          } catch (err) {
            return {
              content: [{ type: 'text', text: `The Destiny manifest is not available yet: ${err?.message ?? err}. It downloads on first start and needs a connection to Bungie. Try again in a minute.` }],
              isError: true,
            };
          }
        }
        return handler(args, extra);
      });
    },
  };
}
