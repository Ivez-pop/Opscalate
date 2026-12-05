// Pure helpers for choosing which linked issues count (no Forge imports).

/** Statuses that mean data exists but could not be read. */
export const isFailedStatus = (status) => status === 403 || status === 429 || status >= 500;

/**
 * Looks up linked issues in batches and keeps the JSM requests. A 404 from the
 * request API means the issue is not a request: it is skipped and uses no cap slot.
 * shortcut: at most `maxProbed` links are looked up, to stay within the function
 * time limit; page through them asynchronously if issues ever have more.
 * @param {string[]} keys
 * @param {(key: string) => Promise<{ status: number }>} getRequest
 * @returns {Promise<{ found: Array<{ key: string, res: object }>, truncated: boolean }>}
 */
export async function collectJsmRequests(
  keys,
  getRequest,
  { cap = 25, maxProbed = 100, batchSize = 25 } = {}
) {
  const found = [];
  const limit = Math.min(keys.length, maxProbed);
  let probed = 0;
  // Look for one more than the cap, so truncation is known.
  while (probed < limit && found.length <= cap) {
    const batch = keys.slice(probed, Math.min(probed + batchSize, limit));
    const responses = await Promise.all(batch.map((key) => getRequest(key)));
    responses.forEach((res, i) => {
      if (res.status !== 404) found.push({ key: batch[i], res });
    });
    probed += batch.length;
  }
  return { found: found.slice(0, cap), truncated: found.length > cap || probed < keys.length };
}
