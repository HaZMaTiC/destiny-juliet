// auth_status and get_my_account. Output text matches the frozen contract except where it names the product or its commands.
import { NotSignedInError, SIGN_IN_HINT } from '../auth/oauth.js';
import { authedGet } from '../api/authed.js';

const PLATFORM = { 1: 'Xbox', 2: 'PlayStation', 3: 'Steam', 5: 'Stadia', 6: 'Epic' };

function errorResult(err) {
  const text = err instanceof NotSignedInError ? err.message : `Error: ${err instanceof Error ? err.message : String(err)}`;
  return { content: [{ type: 'text', text }], isError: true };
}

export function registerAuthTools(server, oauth, apiKey) {
  server.tool('auth_status', async () => {
    const s = await oauth.status();
    const lines = s.signedIn
      ? [
          'Signed in to Bungie.',
          `- Bungie.net member id: ${s.membershipId}`,
          `- Access token expires: ${s.accessExpiresAt} (refreshed automatically)`,
          `- Sign-in expires: ${s.refreshExpiresAt}`,
          `- Token file: ${s.tokenFile}`,
          ...(s.refreshExpiresAt && new Date(s.refreshExpiresAt).getTime() - Date.now() < 14 * 24 * 3600 * 1000
            ? ['', `⚠ Sign-in expires within 14 days. To renew: ${SIGN_IN_HINT.replace('Run ', 'run ')}, approve on Bungie, then restart the Claude desktop app.`]
            : []),
        ]
      : [
          'Not signed in to Bungie (or the sign-in has expired).',
          `${SIGN_IN_HINT}, then restart the Claude desktop app.`,
          `- Token file checked: ${s.tokenFile}`,
        ];
    return { content: [{ type: 'text', text: lines.join('\n') }] };
  });

  server.tool('get_my_account', async () => {
    try {
      const data = await authedGet(oauth, apiKey, '/User/GetMembershipsForCurrentUser/');
      const primary = data.primaryMembershipId;
      const first = data.destinyMemberships[0];
      const name = first?.bungieGlobalDisplayName
        ? `${first.bungieGlobalDisplayName}#${String(first.bungieGlobalDisplayNameCode ?? '').padStart(4, '0')}`
        : (data.bungieNetUser.displayName ?? data.bungieNetUser.uniqueName ?? 'unknown');
      const lines = [
        `# ${name}`,
        `Bungie.net member id: ${data.bungieNetUser.membershipId}`,
        '',
        '## Destiny memberships',
        ...data.destinyMemberships.map((m) => {
          const tag = m.membershipId === primary ? ' ⚡ CROSS-SAVE PRIMARY (use this one)' : '';
          return `- ${PLATFORM[m.membershipType] ?? `type ${m.membershipType}`} (type ${m.membershipType}): ${m.membershipId}, platform name "${m.displayName}"${tag}`;
        }),
      ];
      if (!primary) lines.push('', 'No cross-save primary reported; single-platform account.');
      return { content: [{ type: 'text', text: lines.join('\n') }] };
    } catch (err) {
      return errorResult(err);
    }
  });
}
