import { z } from '../mcp/zshim.js';
function fail(err) {
    return {
        content: [
            { type: 'text', text: `Error: ${err instanceof Error ? err.message : String(err)}` },
        ],
        isError: true,
    };
}
export function registerNewsTools(server, news) {
    server.tool('get_news', 'List Bungie news articles with exact publish dates and links, newest first (patch notes, hotfixes, This Week in Destiny). Use it to date an update or to check whether anything changed; bungie.net news pages cannot be read as plain web pages. If a category returns nothing, retry without the filter. Reports dates exactly as Bungie publishes them.', {
        category: z
            .string()
            .optional()
            .describe('Bungie category filter, e.g. "updates" or "news"; leave empty for everything'),
        page: z.number().int().min(0).optional().describe('Page number, 0 is newest'),
        limit: z.number().int().min(1).max(30).optional().describe('Max articles (default 10)'),
        includeBody: z.boolean().optional().describe('Include each article body as HTML (large)'),
    }, async ({ category, page, limit, includeBody }) => {
        try {
            const out = await news.list({ category, page, limit, includeBody });
            return { content: [{ type: 'text', text: JSON.stringify(out, null, 2) }] };
        }
        catch (err) {
            return fail(err);
        }
    });
}
