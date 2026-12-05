// Shared by the issue panel resolver and the Rovo/MCP actions, so all three
// surfaces fetch and score an issue the same way.
import api, { route } from '@forge/api';
import { kvs } from '@forge/kvs';
import { aggregateRequests } from './core/aggregate.js';
import { collectJsmRequests, assessResponses } from './core/links.js';
import { resolveOrganizations } from './core/organizations.js';
import { extractNearestBreachMinutes, isNearestBreachPaused } from './core/sla.js';
import { suggestPriority, DEFAULT_CONFIG } from './core/rules.js';

export const STORAGE_ORG_TIERS_KEY = 'opscalate:orgTierMap';
export const STORAGE_RULES_CONFIG_KEY = 'opscalate:rulesConfig';
const MAX_LINKED_REQUESTS = 25;
const ORGANIZATIONS_FIELD_TYPE = 'com.atlassian.servicedesk:sd-customer-organizations';

// Organizations are not part of the JSM request response. They live in a custom
// field on the request's Jira issue, found by its schema type (the id varies per site).
function readOrganizationsField(issueJson) {
  const schema = issueJson?.schema || {};
  const fieldId = Object.keys(schema).find((id) => schema[id]?.custom === ORGANIZATIONS_FIELD_TYPE);
  return fieldId ? issueJson.fields?.[fieldId] : undefined;
}

const UNREADABLE_WARNING =
  'Some linked service requests could not be read (viewer may lack access).';

/**
 * Decides what a linked issue is. The request API answers 404 or 403 both for plain
 * issues and for requests the viewer may not see, so then ask for the project type.
 * @returns {Promise<object | null>} null to skip the link
 */
async function lookUpLink(key) {
  const res = await api.asUser().requestJira(route`/rest/servicedeskapi/request/${key}`);
  if (res.status !== 404 && res.status !== 403) return { key, res };

  const projectRes = await api
    .asUser()
    .requestJira(route`/rest/api/3/issue/${key}?fields=project`);
  const type = projectRes.ok
    ? (await projectRes.json()).fields?.project?.projectTypeKey
    : undefined;
  if (type && type !== 'service_desk') return null;
  // serviceDesk is false when the lookup failed and the type is unknown.
  return { key, unreadable: true, serviceDesk: type === 'service_desk' };
}

// Collects the signals for one linked JSM request, as the current user.
async function fetchRequest({ key, res: reqRes, unreadable, serviceDesk }) {
  if (unreadable) {
    // No customer data, and its SLA is unknown rather than absent.
    return {
      key,
      failed: true,
      slaUnavailable: true,
      hiddenServiceRequest: serviceDesk,
      customerId: null,
      organizationNames: [],
      breachMinutes: null,
    };
  }

  const [slaRes, issueRes] = await Promise.all([
    api.asUser().requestJira(route`/rest/servicedeskapi/request/${key}/sla`),
    api.asUser().requestJira(route`/rest/api/3/issue/${key}?expand=names,schema`),
  ]);
  const reqJson = reqRes.ok ? await reqRes.json() : null;
  const slaJson = slaRes.ok ? await slaRes.json() : null;
  const issueJson = issueRes.ok ? await issueRes.json() : null;

  return {
    key,
    ...assessResponses(reqRes, slaRes, issueRes),
    customerId:
      reqJson?.reporter?.accountId ||
      reqJson?.reporter?.emailAddress ||
      reqJson?.reporter?.displayName ||
      null,
    ...resolveOrganizations(
      readOrganizationsField(issueJson),
      reqJson?.reporter?.emailAddress
    ),
    breachMinutes: slaJson?.values ? extractNearestBreachMinutes(slaJson.values) : null,
    breachPaused: isNearestBreachPaused(slaJson?.values),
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
  const { found, truncated } = await collectJsmRequests(allKeys, lookUpLink, {
    cap: MAX_LINKED_REQUESTS,
  });

  const requests = await Promise.all(found.map(fetchRequest));

  const signals = aggregateRequests(requests, orgTierMap || {});
  const suggestion = suggestPriority(signals, rulesConfig || DEFAULT_CONFIG);

  const unreadable = requests.filter((request) => request.hiddenServiceRequest).length;

  return {
    issueKey,
    unreadable,
    warning: unreadable > 0 ? UNREADABLE_WARNING : null,
    linkedCount: found.length,
    incomplete: requests.filter((request) => request.failed).length,
    truncated,
    slaUnavailable: requests.filter((request) => request.slaUnavailable).length,
    signals,
    suggestion,
  };
}
