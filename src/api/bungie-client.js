import { DestinyComponentType, DestinyActivityModeType } from '../types.js';
const BUNGIE_API_BASE = 'https://www.bungie.net/Platform';
const BUNGIE_STATS_BASE = 'https://stats.bungie.net/Platform';
/**
 * Error class for Bungie API errors with retry information
 */
export class BungieApiError extends Error {
    statusCode;
    errorCode;
    errorStatus;
    retryable;
    constructor(message, options) {
        super(message);
        this.name = 'BungieApiError';
        this.statusCode = options?.statusCode;
        this.errorCode = options?.errorCode;
        this.errorStatus = options?.errorStatus;
        this.retryable = options?.retryable ?? false;
    }
}
export class BungieApiClient {
    apiKey;
    options;
    // Simple per-host rate limiter: max N requests per interval
    static lastRequestTime = 0;
    static rateLimitMutex = Promise.resolve();
    constructor(apiKey, options = {}) {
        if (!apiKey) {
            throw new Error('BUNGIE_API_KEY is required');
        }
        this.apiKey = apiKey;
        this.options = {
            rateLimitMs: options.rateLimitMs ?? 150,
            maxRetries: options.maxRetries ?? 3,
            timeoutMs: options.timeoutMs ?? 30000,
        };
    }
    /**
     * Calculates exponential backoff delay with jitter
     */
    getBackoffDelay(attempt) {
        // Base delay: 500ms, exponential: 500, 1000, 2000, 4000...
        const baseDelay = 500;
        const exponentialDelay = baseDelay * Math.pow(2, attempt);
        // Add jitter (0-25% of delay) to prevent thundering herd
        const jitter = exponentialDelay * Math.random() * 0.25;
        return Math.min(exponentialDelay + jitter, 30000); // Cap at 30 seconds
    }
    /**
     * Determines if an error is retryable
     */
    isRetryableError(status) {
        // Retry on: rate limit, server errors, gateway errors
        return status === 429 || (status >= 500 && status < 600);
    }
    async fetch(endpoint, options = {}) {
        const url = endpoint.startsWith('http') ? endpoint : `${BUNGIE_API_BASE}${endpoint}`;
        let lastError = null;
        for (let attempt = 0; attempt <= this.options.maxRetries; attempt++) {
            try {
                // Atomic rate limiting via mutex
                await (BungieApiClient.rateLimitMutex = BungieApiClient.rateLimitMutex.then(async () => {
                    const now = Date.now();
                    const elapsed = now - BungieApiClient.lastRequestTime;
                    const waitMs = Math.max(0, this.options.rateLimitMs - elapsed);
                    if (waitMs > 0) {
                        await new Promise((r) => setTimeout(r, waitMs));
                    }
                    BungieApiClient.lastRequestTime = Date.now();
                }));
                // Create abort controller for timeout
                const controller = new AbortController();
                const timeoutId = setTimeout(() => controller.abort(), this.options.timeoutMs);
                try {
                    const response = await fetch(url, {
                        ...options,
                        signal: controller.signal,
                        headers: {
                            'X-API-Key': this.apiKey,
                            'Content-Type': 'application/json',
                            ...options.headers,
                        },
                    });
                    clearTimeout(timeoutId);
                    if (!response.ok) {
                        if (this.isRetryableError(response.status) && attempt < this.options.maxRetries) {
                            const delay = this.getBackoffDelay(attempt);
                            await new Promise((r) => setTimeout(r, delay));
                            continue;
                        }
                        throw new BungieApiError(`Bungie API error: ${response.status} ${response.statusText}`, { statusCode: response.status, retryable: this.isRetryableError(response.status) });
                    }
                    const data = (await response.json());
                    if (data.ErrorCode !== 1) {
                        // Some Bungie error codes are retryable
                        const retryable = data.ErrorCode === 5 || // SystemDisabled
                            data.ErrorCode === 35 || // ThrottleLimit
                            data.ErrorCode === 36; // PerEndpointRequestThrottleExceeded
                        if (retryable && attempt < this.options.maxRetries) {
                            const delay = this.getBackoffDelay(attempt);
                            await new Promise((r) => setTimeout(r, delay));
                            continue;
                        }
                        throw new BungieApiError(`Bungie API error: ${data.ErrorStatus} - ${data.Message}`, {
                            errorCode: data.ErrorCode,
                            errorStatus: data.ErrorStatus,
                            retryable,
                        });
                    }
                    return data.Response;
                }
                finally {
                    clearTimeout(timeoutId);
                }
            }
            catch (err) {
                // Handle abort (timeout)
                if (err.name === 'AbortError') {
                    lastError = new BungieApiError('Request timed out', { retryable: true });
                    if (attempt < this.options.maxRetries) {
                        const delay = this.getBackoffDelay(attempt);
                        await new Promise((r) => setTimeout(r, delay));
                        continue;
                    }
                }
                else if (err instanceof BungieApiError) {
                    lastError = err;
                    if (!err.retryable || attempt >= this.options.maxRetries) {
                        break;
                    }
                }
                else {
                    // Network or other error - may be retryable
                    lastError = err;
                    if (attempt < this.options.maxRetries) {
                        const delay = this.getBackoffDelay(attempt);
                        await new Promise((r) => setTimeout(r, delay));
                        continue;
                    }
                }
            }
        }
        // Sanitize possible leakage of API key in error messages
        const msg = String(lastError?.message || lastError || 'Unknown error');
        const redacted = this.apiKey
            ? msg.replace(new RegExp(this.apiKey.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g'), '***')
            : msg;
        const e = new BungieApiError(redacted);
        throw e;
    }
    async searchPlayer(displayName, _displayNameCode) {
        return this.fetch('/User/Search/GlobalName/0/', {
            method: 'POST',
            body: JSON.stringify({
                displayNamePrefix: displayName,
            }),
        });
    }
    async searchPlayerByExactName(displayName, displayNameCode, membershipType = -1) {
        const response = await this.fetch(`/Destiny2/SearchDestinyPlayerByBungieName/${membershipType}/`, {
            method: 'POST',
            body: JSON.stringify({
                displayName,
                displayNameCode,
            }),
        });
        return response || [];
    }
    async getProfile(membershipType, membershipId, components = [
        DestinyComponentType.Profiles,
        DestinyComponentType.Characters,
        DestinyComponentType.CharacterEquipment,
    ]) {
        const componentStr = components.join(',');
        return this.fetch(`/Destiny2/${membershipType}/Profile/${membershipId}/?components=${componentStr}`);
    }
    async getCharacter(membershipType, membershipId, characterId, components = [
        DestinyComponentType.Characters,
        DestinyComponentType.CharacterEquipment,
        DestinyComponentType.CharacterProgressions,
    ]) {
        const componentStr = components.join(',');
        return this.fetch(`/Destiny2/${membershipType}/Profile/${membershipId}/Character/${characterId}/?components=${componentStr}`);
    }
    async getActivityHistory(membershipType, membershipId, characterId, mode = DestinyActivityModeType.None, count = 25, page = 0) {
        return this.fetch(`/Destiny2/${membershipType}/Account/${membershipId}/Character/${characterId}/Stats/Activities/?mode=${mode}&count=${count}&page=${page}`);
    }
    async getPostGameCarnageReport(activityId) {
        return this.fetch(`${BUNGIE_STATS_BASE}/Destiny2/Stats/PostGameCarnageReport/${activityId}/`);
    }
    async getManifest() {
        return this.fetch('/Destiny2/Manifest/');
    }
    async getEntityDefinition(entityType, hashIdentifier) {
        return this.fetch(`/Destiny2/Manifest/${entityType}/${hashIdentifier}/`);
    }
    async getHistoricalStats(membershipType, membershipId, characterId = '0') {
        return this.fetch(`/Destiny2/${membershipType}/Account/${membershipId}/Character/${characterId}/Stats/`);
    }
    async getLinkedProfiles(membershipType, membershipId) {
        return this.fetch(`/Destiny2/${membershipType}/Profile/${membershipId}/LinkedProfiles/`);
    }
    async searchDestinyEntities(searchTerm, type = 'DestinyInventoryItemDefinition', page = 0) {
        return this.fetch(`/Destiny2/Armory/Search/${type}/${encodeURIComponent(searchTerm)}/?page=${page}`);
    }
    async getItemDefinitionFull(itemHash) {
        return this.fetch(`/Destiny2/Manifest/DestinyInventoryItemDefinition/${itemHash}/`);
    }
    async getActivityDefinition(activityHash) {
        return this.fetch(`/Destiny2/Manifest/DestinyActivityDefinition/${activityHash}/`);
    }
    async getPlugSetDefinition(plugSetHash) {
        return this.fetch(`/Destiny2/Manifest/DestinyPlugSetDefinition/${plugSetHash}/`);
    }
    async getGroupsForMember(membershipType, membershipId) {
        return this.fetch(`/GroupV2/User/${membershipType}/${membershipId}/0/1/`);
    }
    async getBungieNetUser(bnetMembershipId) {
        return this.fetch(`/User/GetBungieNetUserById/${bnetMembershipId}/`);
    }
    async searchGroups(groupName, groupType = 1 // 1 = Clan
    ) {
        return this.fetch(`/GroupV2/Name/${encodeURIComponent(groupName)}/${groupType}/`);
    }
    async getGroupMembers(groupId, currentPage = 1) {
        return this.fetch(`/GroupV2/${groupId}/Members/?currentPage=${currentPage}`);
    }
}
//# sourceMappingURL=bungie-client.js.map