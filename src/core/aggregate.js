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
 *   organizationName?: string,
 *   breachMinutes?: number | null
 * }>} requests
 * @param {Record<string, 'Standard' | 'Premium' | 'Enterprise'>} orgTierMap
 */
export function aggregateRequests(requests = [], orgTierMap = {}) {
  const customerSet = new Set();
  const orgMap = new Map();
  let topTier = 'Standard';
  let nearestBreachMinutes = null;

  for (const req of requests) {
    if (req.customerId) {
      customerSet.add(req.customerId);
    }

    if (req.organizationName) {
      const tier = orgTierMap[req.organizationName] || 'Standard';
      orgMap.set(req.organizationName, tier);
      if ((TIER_RANK[tier] ?? 0) > (TIER_RANK[topTier] ?? 0)) {
        topTier = tier;
      }
    }

    if (typeof req.breachMinutes === 'number' && !Number.isNaN(req.breachMinutes)) {
      if (nearestBreachMinutes === null || req.breachMinutes < nearestBreachMinutes) {
        nearestBreachMinutes = req.breachMinutes;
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
  };
}
