// Pure helpers for choosing which linked issues count (no Forge imports).

/**
 * Judges the calls made for an issue already known to be a JSM request, so here
 * a 404 is missing data too.
 * @returns {{ failed: boolean, slaUnavailable: boolean }}
 */
export function assessResponses(requestRes, slaRes, issueRes) {
  return {
    failed: [requestRes, slaRes, issueRes].some((res) => res.status !== 200),
    slaUnavailable: slaRes.status !== 200,
  };
}

/**
 * Looks up linked issues in batches and keeps those that count as requests. Skipped
 * links use no cap slot; everything kept does, readable or not.
 * shortcut: at most `maxProbed` links are looked up, to stay within the function
 * time limit; page through them asynchronously if issues ever have more.
 * @param {string[]} keys
 * @param {(key: string) => Promise<object | null>} lookUp resolves to null for a link to skip
 * @returns {Promise<{ found: object[], truncated: boolean }>}
 */
export async function collectJsmRequests(
  keys,
  lookUp,
  { cap = 25, maxProbed = 100, batchSize = 25 } = {}
) {
  const found = [];
  const limit = Math.min(keys.length, maxProbed);
  let probed = 0;
  // Look for one more than the cap, so truncation is known.
  while (probed < limit && found.length <= cap) {
    const batch = keys.slice(probed, Math.min(probed + batchSize, limit));
    const entries = await Promise.all(batch.map((key) => lookUp(key)));
    found.push(...entries.filter(Boolean));
    probed += batch.length;
  }
  return { found: found.slice(0, cap), truncated: found.length > cap || probed < keys.length };
}
