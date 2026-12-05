import Resolver from '@forge/resolver';
import api, { route } from '@forge/api';
import { kvs } from '@forge/kvs';
import { aggregateRequests } from '../core/aggregate.js';
import { suggestPriority, DEFAULT_CONFIG } from '../core/rules.js';

const resolver = new Resolver();

const STORAGE_ORG_TIERS_KEY = 'opscalate:orgTierMap';
const STORAGE_RULES_CONFIG_KEY = 'opscalate:rulesConfig';
const MAX_LINKED_REQUESTS = 25;

function extractNearestBreachMinutes(slaValues = []) {
  let nearest = null;
  for (const sla of slaValues) {
    const ongoing = sla?.ongoingCycle;
    if (ongoing) {
      if (ongoing.breached) {
        return -1;
      }
      const millis = ongoing.remainingTime?.millis;
      if (typeof millis === 'number') {
        const mins = Math.round(millis / 60000);
        if (nearest === null || mins < nearest) {
          nearest = mins;
        }
      }
    }
  }
  return nearest;
}

/**
 * Fetches linked JSM requests, aggregates customer/org/SLA signals,
 * and returns a deterministic priority suggestion.
 */
resolver.define('getEscalationContext', async (req) => {
  const issueKey = req.context?.extension?.issue?.key;
  if (!issueKey) {
    return { error: 'No issue key found in context.' };
  }

  const [orgTierMap, rulesConfig, issueRes] = await Promise.all([
    kvs.get(STORAGE_ORG_TIERS_KEY),
    kvs.get(STORAGE_RULES_CONFIG_KEY),
    api.asUser().requestJira(route`/rest/api/3/issue/${issueKey}?fields=issuelinks`),
  ]);

  if (!issueRes.ok) {
    return {
      issueKey,
      error: `Failed to fetch issue links: HTTP ${issueRes.status}`,
    };
  }

  const issueData = await issueRes.json();
  const links = issueData.fields?.issuelinks || [];
  const linkedKeys = links
    .map((link) => link.inwardIssue?.key || link.outwardIssue?.key)
    .filter(Boolean)
    .slice(0, MAX_LINKED_REQUESTS);

  const requests = await Promise.all(
    linkedKeys.map(async (key) => {
      const [reqRes, slaRes] = await Promise.all([
        api.asUser().requestJira(route`/rest/servicedeskapi/request/${key}`),
        api.asUser().requestJira(route`/rest/servicedeskapi/request/${key}/sla`),
      ]);

      const reqJson = reqRes.ok ? await reqRes.json() : null;
      const slaJson = slaRes.ok ? await slaRes.json() : null;

      const customerId =
        reqJson?.reporter?.accountId ||
        reqJson?.reporter?.emailAddress ||
        reqJson?.reporter?.displayName ||
        null;

      const organizationName =
        reqJson?.organizations?.[0]?.name ||
        (reqJson?.reporter?.emailAddress?.includes('@')
          ? reqJson.reporter.emailAddress.split('@')[1]
          : null);

      const breachMinutes = slaJson?.values
        ? extractNearestBreachMinutes(slaJson.values)
        : null;

      return {
        key,
        customerId,
        organizationName,
        breachMinutes,
      };
    })
  );

  const signals = aggregateRequests(requests, orgTierMap || {});
  const suggestion = suggestPriority(signals, rulesConfig || DEFAULT_CONFIG);

  return {
    issueKey,
    linkedCount: linkedKeys.length,
    signals,
    suggestion,
  };
});

resolver.define('getAdminConfig', async () => {
  const [orgTierMap, rulesConfig] = await Promise.all([
    kvs.get(STORAGE_ORG_TIERS_KEY),
    kvs.get(STORAGE_RULES_CONFIG_KEY),
  ]);

  return {
    orgTierMap: orgTierMap || {},
    rulesConfig: { ...DEFAULT_CONFIG, ...(rulesConfig || {}) },
  };
});

resolver.define('saveAdminConfig', async (req) => {
  const { orgTierMap, rulesConfig } = req.payload || {};
  await Promise.all([
    kvs.set(STORAGE_ORG_TIERS_KEY, orgTierMap || {}),
    kvs.set(STORAGE_RULES_CONFIG_KEY, {
      ...DEFAULT_CONFIG,
      ...(rulesConfig || {}),
    }),
  ]);
  return { ok: true };
});

export const handler = resolver.getDefinitions();
