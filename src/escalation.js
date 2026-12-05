// Shared by the issue panel resolver and the Rovo/MCP actions, so all three
// surfaces fetch and score an issue the same way.
import api, { route } from '@forge/api';
import { kvs } from '@forge/kvs';
import { aggregateRequests } from './core/aggregate.js';
import { collectJsmRequests, assessResponses } from './core/links.js';
import { resolveOrganizations } from './core/organizations.js';
import { extractNearestBreachMinutes } from './core/sla.js';
import { suggestPriority, DEFAULT_CONFIG } from './core/rules.js';

export const STORAGE_ORG_TIERS_KEY = 'opscalate:orgTierMap';
export const STORAGE_RULES_CONFIG_KEY = 'opscalate:rulesConfig';
const MAX_LINKED_REQUESTS = 25;
const ORGANIZATIONS_FIELD_TYPE = 'com.atlassian.servicedesk:sd-customer-organizations';

// Organizations are not part of the JSM request response. They live in a custom
// field on the request's Jira issue, found by its schema type (the id varies per site).
function readOrganizationsField(key, issueJson) {
  const schema = issueJson?.schema || {};
  const fieldId = Object.keys(schema).find((id) => schema[id]?.custom === ORGANIZATIONS_FIELD_TYPE);
  const raw = fieldId ? issueJson.fields?.[fieldId] : undefined;
  // DEBUG (unverified response shape): remove once checked in `forge logs`.
  console.log('[OPSCALATE-DEBUG] organizations field', key, fieldId, JSON.stringify(raw));
  return raw;
}

const getRequest = (key) =>
  api.asUser().requestJira(route`/rest/servicedeskapi/request/${key}`);

// Collects the signals for one linked JSM request, as the current user.
async function fetchRequest({ key, res: reqRes }) {
  const [slaRes, issueRes] = await Promise.all([
    api.asUser().requestJira(route`/rest/servicedeskapi/request/${key}/sla`),
    api.asUser().requestJira(route`/rest/api/3/issue/${key}?expand=names,schema`),
  ]);
  const reqJson = reqRes.ok ? await reqRes.json() : null;
  const slaJson = slaRes.ok ? await slaRes.json() : null;
  const issueJson = issueRes.ok ? await issueRes.json() : null;

  // DEBUG (unverified response shape): remove once checked in `forge logs`.
  console.log('[OPSCALATE-DEBUG] sla values', key, JSON.stringify(slaJson?.values));

  return {
    key,
    ...assessResponses(reqRes, slaRes, issueRes),
    customerId:
      reqJson?.reporter?.accountId ||
      reqJson?.reporter?.emailAddress ||
      reqJson?.reporter?.displayName ||
      null,
    ...resolveOrganizations(
      readOrganizationsField(key, issueJson),
      reqJson?.reporter?.emailAddress
    ),
    breachMinutes: slaJson?.values ? extractNearestBreachMinutes(slaJson.values) : null,
  };
}

/**
 * Reads the issues linked to `issueKey`, aggregates customer/organization/SLA
 * signals and returns a deterministic priority suggestion.
 */
export async function computeEscalation(issueKey) {
  const [orgTierMap, rulesConfig, issueRes] = await Promise.all([
    kvs.get(STORAGE_ORG_TIERS_KEY),
    kvs.get(STORAGE_RULES_CONFIG_KEY),
    api.asUser().requestJira(route`/rest/api/3/issue/${issueKey}?fields=issuelinks`),
  ]);

  if (!issueRes.ok) {
    return { issueKey, error: `Failed to fetch issue links: HTTP ${issueRes.status}` };
  }

  const issueData = await issueRes.json();
  // Two issues can be linked more than once (different link types), hence the Set.
  const allKeys = [
    ...new Set(
      (issueData.fields?.issuelinks || [])
        .map((link) => link.inwardIssue?.key || link.outwardIssue?.key)
        .filter(Boolean)
    ),
  ];
  // Cap the fan-out to stay within the Forge function time limit.
  const { found, truncated } = await collectJsmRequests(allKeys, getRequest, {
    cap: MAX_LINKED_REQUESTS,
  });

  const requests = await Promise.all(found.map(fetchRequest));

  const signals = aggregateRequests(requests, orgTierMap || {});
  const suggestion = suggestPriority(signals, rulesConfig || DEFAULT_CONFIG);

  return {
    issueKey,
    linkedCount: found.length,
    incomplete: requests.filter((request) => request.failed).length,
    truncated,
    slaUnavailable: requests.filter((request) => request.slaUnavailable).length,
    signals,
    suggestion,
  };
}
