import { computeEscalation } from '../escalation.js';

export async function getEscalationContextAction(payload) {
  const issueKey = payload?.issueKey;
  if (!issueKey) return { error: 'issueKey is required.' };
  return computeEscalation(issueKey);
}

export async function suggestPriorityAction(payload) {
  const issueKey = payload?.issueKey;
  if (!issueKey) return { error: 'issueKey is required.' };
  const result = await computeEscalation(issueKey);
  if (result.error) return result;
  return {
    issueKey: result.issueKey,
    priority: result.suggestion.priority,
    reasons: result.suggestion.reasons,
    topTier: result.signals.topTier,
    organizations: result.signals.organizations,
    incomplete: result.incomplete,
    truncated: result.truncated,
    slaUnavailable: result.slaUnavailable,
    unreadable: result.unreadable,
    warning: result.warning,
  };
}
