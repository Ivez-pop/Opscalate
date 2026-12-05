import Resolver from '@forge/resolver';
import { kvs } from '@forge/kvs';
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
