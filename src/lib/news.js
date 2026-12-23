/**
 * Bungie news and patch notes via the official Content RSS API:
 * GET https://www.bungie.net/Platform/Content/Rss/NewsArticles/{page}/?categoryfilter=...&includebody=...
 * bungie.net news pages are JavaScript-only, so this API is the reliable way to read titles, dates, and links.
 */
import { URLSearchParams } from 'node:url';
const BASE = 'https://www.bungie.net/Platform/Content/Rss';
// Bungie's own news responses are small; 30 seconds covers a slow connection.
const TIMEOUT_MS = 30_000;
const str = (v) => (typeof v === 'string' ? v : '');
export class NewsService {
    apiKey;
    constructor(apiKey) {
        this.apiKey = apiKey;
    }
    async request(pathName) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
        try {
            const res = await fetch(`${BASE}/${pathName}`, {
                headers: { 'X-API-Key': this.apiKey },
                signal: controller.signal,
            });
            if (!res.ok)
                throw new Error(`Bungie news request failed: ${res.status} ${res.statusText}`);
            return (await res.json());
        }
        finally {
            clearTimeout(timer);
        }
    }
    async list(opts) {
        const q = new URLSearchParams();
        if (opts.category)
            q.set('categoryfilter', opts.category);
        if (opts.includeBody)
            q.set('includebody', 'true');
        const qs = q.toString() ? `?${q.toString()}` : '';
        // The endpoint is documented as NewsArticles; fall back to the singular form shown in the repo README.
        let json;
        try {
            json = await this.request(`NewsArticles/${opts.page ?? 0}/${qs}`);
        }
        catch {
            json = await this.request(`NewsArticle/${opts.page ?? 0}/${qs}`);
        }
        const resp = (json.Response ?? json);
        const list = (resp.NewsArticles ?? resp.newsArticles ?? []);
        if (!Array.isArray(list))
            throw new Error('Unexpected news response shape');
        const items = list.slice(0, opts.limit ?? 10).map((a) => {
            const raw = str(a.PubDate);
            const d = raw ? new Date(raw) : null;
            return {
                title: str(a.Title),
                date: d && !isNaN(d.getTime()) ? d.toISOString() : raw || 'unknown',
                link: str(a.Link).startsWith('http') ? str(a.Link) : `https://www.bungie.net${str(a.Link)}`,
                summary: str(a.Description),
                body: opts.includeBody ? str(a.HtmlContent) : undefined,
            };
        });
        return { items, nextPage: str(resp.NextPaginationToken) || undefined };
    }
}
