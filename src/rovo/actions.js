import { computeEscalation } from '../escalation.js';

// DEBUG (temporary): remove with the other [OPSCALATE-DEBUG] logs.
function logOutput(action, output) {
  console.log('[OPSCALATE-DEBUG] action output', action, JSON.stringify(output));
  return output;
}

export async function getEscalationContextAction(payload) {
  const issueKey = payload?.issueKey;
  if (!issueKey) return logOutput('get-escalation-context', { error: 'issueKey is required.' });
  return logOutput('get-escalation-context', await computeEscalation(issueKey));
}

export async function suggestPriorityAction(payload) {
  const issueKey = payload?.issueKey;
  if (!issueKey) return logOutput('suggest-priority', { error: 'issueKey is required.' });
  const result = await computeEscalation(issueKey);
  if (result.error) return logOutput('suggest-priority', result);
  return logOutput('suggest-priority', {
    issueKey: result.issueKey,
    priority: result.suggestion.priority,
    reasons: result.suggestion.reasons,
    topTier: result.signals.topTier,
    organizations: result.signals.organizations,
    incomplete: result.incomplete,
    truncated: result.truncated,
    slaUnavailable: result.slaUnavailable,
  });
}
