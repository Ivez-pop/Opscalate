const TIER_RANK = {
  Standard: 0,
  Premium: 1,
  Enterprise: 2,
};

/**
 * Aggregates linked JSM requests into escalation signals.
 * @param {Array<{
 *   key: string,
 *   customerId?: string,
 *   organizationNames?: string[],
 *   breachMinutes?: number | null,
 *   breachPaused?: boolean
 * }>} requests
 * @param {Record<string, 'Standard' | 'Premium' | 'Enterprise'>} orgTierMap
 */
export function aggregateRequests(requests = [], orgTierMap = {}) {
  const customerSet = new Set();
  const orgMap = new Map();
  // Stays null when no organization is known: a tier must belong to an organization.
  let topTier = null;
  let nearestBreachMinutes = null;
  let nearestBreachPaused = false;

  for (const req of requests) {
    if (req.customerId) {
      customerSet.add(req.customerId);
    }

    for (const name of req.organizationNames ?? []) {
      const tier = orgTierMap[name] || 'Standard';
      orgMap.set(name, tier);
      if (topTier === null || (TIER_RANK[tier] ?? 0) > (TIER_RANK[topTier] ?? 0)) {
        topTier = tier;
      }
    }

    if (typeof req.breachMinutes === 'number' && !Number.isNaN(req.breachMinutes)) {
      if (nearestBreachMinutes === null || req.breachMinutes < nearestBreachMinutes) {
        nearestBreachMinutes = req.breachMinutes;
        nearestBreachPaused = req.breachPaused === true;
      } else if (req.breachMinutes === nearestBreachMinutes) {
        // On a tie, a running cycle wins.
        nearestBreachPaused = nearestBreachPaused && req.breachPaused === true;
      }
    }
  }

  const organizations = Array.from(orgMap.entries()).map(([name, tier]) => ({
    name,
    tier,
  }));

  return {
    customers: customerSet.size,
    organizations,
    topTier,
    nearestBreachMinutes,
    nearestBreachPaused,
  };
}
