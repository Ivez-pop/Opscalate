// Pure helper (no Forge imports) so it can be unit tested with node:test.

// A free-mail domain says nothing about which company a customer belongs to.
const PUBLIC_MAIL_DOMAINS = new Set([
  'gmail.com',
  'googlemail.com',
  'outlook.com',
  'hotmail.com',
  'live.com',
  'yahoo.com',
  'icloud.com',
  'proton.me',
  'protonmail.com',
  'aol.com',
  'yahoo.co.uk',
  'yahoo.co.in',
  'msn.com',
  'me.com',
  'mac.com',
  'gmx.com',
  'gmx.net',
  'mail.com',
  'zoho.com',
  'yandex.com',
  'rediffmail.com',
  'qq.com',
  '163.com',
]);

/**
 * Picks the organization names for one request.
 * The JSM "Organizations" field is authoritative; the reporter's email domain is
 * only a fallback when that field is missing or empty. Public mail domains are skipped.
 * @param {unknown} fieldValue raw value of the organizations custom field
 * @param {string} [reporterEmail]
 * @returns {{ organizationNames: string[], orgSource: 'field' | 'email-domain' | null }}
 *   orgSource is null when neither source gave a name.
 */
export function resolveOrganizations(fieldValue, reporterEmail) {
  const names = (Array.isArray(fieldValue) ? fieldValue : [])
    .map((org) => (typeof org === 'string' ? org : org?.name))
    .filter((name) => typeof name === 'string' && name !== '');
  if (names.length > 0) {
    return { organizationNames: names, orgSource: 'field' };
  }

  const domain = reporterEmail?.split('@')[1];
  return domain && !PUBLIC_MAIL_DOMAINS.has(domain.toLowerCase())
    ? { organizationNames: [domain], orgSource: 'email-domain' }
    : { organizationNames: [], orgSource: null };
}
