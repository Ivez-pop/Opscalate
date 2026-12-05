import Resolver from '@forge/resolver';
import api, { route } from '@forge/api';
import { kvs } from '@forge/kvs';
import { validateAdminConfig } from '../core/config.js';
import { DEFAULT_CONFIG } from '../core/rules.js';
import {
  computeEscalation,
  STORAGE_ORG_TIERS_KEY,
  STORAGE_RULES_CONFIG_KEY,
} from '../escalation.js';

const resolver = new Resolver();

// Issue panel: the issue key comes from the platform context, not the client payload.
resolver.define('getEscalationContext', async (req) => {
  const issueKey = req.context?.extension?.issue?.key;
  if (!issueKey) {
    return { error: 'No issue key found in context.' };
  }
  return computeEscalation(issueKey);
});

// Resolvers are callable from every module of the app, including the issue panel,
// so the admin page alone does not protect this. Check the permission here.
async function isJiraAdmin() {
  const res = await api
    .asUser()
    .requestJira(route`/rest/api/3/mypermissions?permissions=ADMINISTER`);
  if (!res.ok) return false;
  const body = await res.json();
  return body.permissions?.ADMINISTER?.havePermission === true;
}

resolver.define('getAdminConfig', async () => {
  if (!(await isJiraAdmin())) {
    return { ok: false, forbidden: true, error: 'Only Jira administrators can view these settings.' };
  }

  const [orgTierMap, rulesConfig] = await Promise.all([
    kvs.get(STORAGE_ORG_TIERS_KEY),
    kvs.get(STORAGE_RULES_CONFIG_KEY),
  ]);

  return {
    orgTierMap: orgTierMap || {},
    rulesConfig: { ...DEFAULT_CONFIG, ...(rulesConfig || {}) },
  };
});

// Returns { ok: false, error } instead of throwing so the page gets the exact message.
resolver.define('saveAdminConfig', async (req) => {
  if (!(await isJiraAdmin())) {
    // `forbidden` tells the page to keep Save disabled, unlike a validation error.
    return {
      ok: false,
      forbidden: true,
      error: 'Only Jira administrators can change these settings.',
    };
  }

  const { orgTierMap, rulesConfig } = req.payload || {};
  const error = validateAdminConfig({ orgTierMap, rulesConfig });
  if (error) return { ok: false, error };

  await Promise.all([
    // Replaces the whole map, so a removed organization stays removed.
    kvs.set(STORAGE_ORG_TIERS_KEY, orgTierMap),
    kvs.set(STORAGE_RULES_CONFIG_KEY, {
      ...DEFAULT_CONFIG,
      spreadHighThreshold: rulesConfig.spreadHighThreshold,
      spreadHighestThreshold: rulesConfig.spreadHighestThreshold,
      slaWarningMinutes: rulesConfig.slaWarningMinutes,
    }),
  ]);
  return { ok: true };
});

export const handler = resolver.getDefinitions();
