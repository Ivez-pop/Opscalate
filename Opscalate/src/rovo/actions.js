import api, { route } from '@forge/api';
import { kvs } from '@forge/kvs';
import { aggregateRequests } from '../core/aggregate.js';
import { suggestPriority, DEFAULT_CONFIG } from '../core/rules.js';

const STORAGE_ORG_TIERS_KEY = 'opscalate:orgTierMap';
const STORAGE_RULES_CONFIG_KEY = 'opscalate:rulesConfig';
const MAX_LINKED_REQUESTS = 25;

function extractNearestBreachMinutes(slaValues = []) {
  let nearest = null;
  for (const sla of slaValues) {
    const ongoing = sla?.ongoingCycle;
    if (ongoing) {
      if (ongoing.breached) return -1;
      const millis = ongoing.remainingTime?.millis;
      if (typeof millis === 'number') {
        const mins = Math.round(millis / 60000);
        if (nearest === null || mins < nearest) nearest = mins;
      }
    }
  }
  return nearest;
}

async function computeEscalation(issueKey) {
  if (!issueKey) {
    return { error: 'issueKey is required.' };
  }

  const [orgTierMap, rulesConfig, issueRes] = await Promise.all([
    kvs.get(STORAGE_ORG_TIERS_KEY),
    kvs.get(STORAGE_RULES_CONFIG_KEY),
    api.asUser().requestJira(route`/rest/api/3/issue/${issueKey}?fields=issuelinks`),
  ]);

  if (!issueRes.ok) {
    return { issueKey, error: `Failed to fetch issue links: HTTP ${issueRes.status}` };
  }

  const issueData = await issueRes.json();
  const linkedKeys = (issueData.fields?.issuelinks || [])
    .map((l) => l.inwardIssue?.key || l.outwardIssue?.key)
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

      return {
        key,
        customerId:
          reqJson?.reporter?.accountId ||
          reqJson?.reporter?.emailAddress ||
          reqJson?.reporter?.displayName ||
          null,
        organizationName:
          reqJson?.organizations?.[0]?.name ||
          (reqJson?.reporter?.emailAddress?.includes('@')
            ? reqJson.reporter.emailAddress.split('@')[1]
            : null),
        breachMinutes: slaJson?.values ? extractNearestBreachMinutes(slaJson.values) : null,
      };
    })
  );

  const signals = aggregateRequests(requests, orgTierMap || {});
  const suggestion = suggestPriority(signals, rulesConfig || DEFAULT_CONFIG);

  return { issueKey, linkedCount: linkedKeys.length, signals, suggestion };
}

export async function getEscalationContextAction(payload) {
  const issueKey = payload?.issueKey;
  return computeEscalation(issueKey);
}

export async function suggestPriorityAction(payload) {
  const issueKey = payload?.issueKey;
  const result = await computeEscalation(issueKey);
  if (result.error) return result;
  return {
    issueKey: result.issueKey,
    priority: result.suggestion.priority,
    reasons: result.suggestion.reasons,
  };
}
