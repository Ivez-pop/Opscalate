// Pure server-side validation of the admin settings (no Forge imports).

const TIERS = ['Standard', 'Premium', 'Enterprise'];
const THRESHOLDS = ['spreadHighThreshold', 'spreadHighestThreshold', 'slaWarningMinutes'];

const isPlainObject = (value) =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

/**
 * Shared by the server and the admin form.
 * @returns {string | null} a message if High is not below Highest.
 */
export function thresholdOrderError(high, highest) {
  return Number(high) >= Number(highest)
    ? 'Customers for High must be lower than Customers for Highest.'
    : null;
}

/**
 * @returns {string | null} a message describing the first problem, or null if valid.
 */
export function validateAdminConfig({ orgTierMap, rulesConfig } = {}) {
  // A missing map is rejected: saving replaces the whole map, so it would wipe it.
  if (!isPlainObject(orgTierMap)) return 'Organization tier map is missing or invalid.';
  for (const [name, tier] of Object.entries(orgTierMap)) {
    if (!name.trim()) return 'Organization name must not be empty.';
    if (!TIERS.includes(tier)) {
      return `Tier for "${name}" must be one of ${TIERS.join(', ')}.`;
    }
  }

  if (!isPlainObject(rulesConfig)) return 'Rule thresholds are missing or invalid.';
  for (const key of THRESHOLDS) {
    if (!Number.isInteger(rulesConfig[key]) || rulesConfig[key] <= 0) {
      return `${key} must be a positive whole number.`;
    }
  }
  return thresholdOrderError(rulesConfig.spreadHighThreshold, rulesConfig.spreadHighestThreshold);
}
