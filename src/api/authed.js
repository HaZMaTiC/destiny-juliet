// Authenticated Bungie calls using the stored OAuth token. Uses the token store written by the sign-in flow.
const API_BASE = 'https://www.bungie.net/Platform';
/**
 * Authenticated GET against the Bungie API using the stored OAuth token.
 * Used by the vault, inventory, and loadout tools.
 */
export async function authedGet(oauth, apiKey, endpoint) {
    const token = await oauth.getAccessToken();
    const res = await fetch(`${API_BASE}${endpoint}`, {
        headers: { 'X-API-Key': apiKey, Authorization: `Bearer ${token}` },
    });
    const text = await res.text();
    let body;
    try {
        body = JSON.parse(text);
    }
    catch {
        throw new Error(`Bungie API ${res.status} ${res.statusText}: ${text.slice(0, 300)}`);
    }
    if (body.ErrorCode !== 1) {
        throw new Error(`Bungie API error ${body.ErrorCode} ${body.ErrorStatus}: ${body.Message}`);
    }
    return body.Response;
}
/**
 * Authenticated POST against the Bungie API (write actions). Ids that are int64 in Bungie's
 * schema must be passed as strings so JavaScript does not lose precision.
 */
export async function authedPost(oauth, apiKey, endpoint, body) {
    const token = await oauth.getAccessToken();
    const res = await fetch(`${API_BASE}${endpoint}`, {
        method: 'POST',
        headers: {
            'X-API-Key': apiKey,
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
    });
    const text = await res.text();
    let parsed;
    try {
        parsed = JSON.parse(text);
    }
    catch {
        throw new Error(`Bungie API ${res.status} ${res.statusText}: ${text.slice(0, 300)}`);
    }
    if (parsed.ErrorCode !== 1) {
        throw new Error(`Bungie API error ${parsed.ErrorCode} ${parsed.ErrorStatus}: ${parsed.Message}`);
    }
    return parsed.Response;
}
