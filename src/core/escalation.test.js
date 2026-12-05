import { fakeSite } from './testing/forgeMocks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';

const { computeEscalation } = await import('../escalation.js');
const { formatSla } = await import('./format.js');
const { getEscalationContextAction, suggestPriorityAction } = await import('../rovo/actions.js');
// The code logs raw Jira data for debugging; keep test output readable.
console.log = () => {};

test('A plain Jira link (request API 404) is skipped silently', async () => {
  const calls = fakeSite(['SUP-1', 'ENG-9', 'SUP-2'], {
    'SUP-1': { customer: 'c1' },
    'SUP-2': { customer: 'c2' },
  });
  const result = await computeEscalation('ENG-1');

  assert.equal(result.linkedCount, 2);
  assert.equal(result.signals.customers, 2);
  assert.equal(result.incomplete, 0);
  assert.equal(result.truncated, false);
  assert.equal(result.slaUnavailable, 0);
  // Nothing beyond the one lookup is fetched for the plain issue.
  assert.deepEqual(calls.filter((path) => path.includes('ENG-9')), [
    '/rest/servicedeskapi/request/ENG-9',
  ]);
});

test('A request linked twice is fetched and counted once', async () => {
  const calls = fakeSite(['SUP-1', 'SUP-1'], { 'SUP-1': { customer: 'c1' } });
  const result = await computeEscalation('ENG-1');

  assert.equal(result.linkedCount, 1);
  assert.equal(calls.filter((path) => path.endsWith('/SUP-1/sla')).length, 1);
});

// n linked JSM requests, each from a different customer.
function manyRequests(n) {
  const keys = Array.from({ length: n }, (_, i) => `SUP-${i + 1}`);
  return [keys, Object.fromEntries(keys.map((key) => [key, { customer: key }]))];
}
const count = (calls, pattern) => calls.filter((path) => pattern.test(path)).length;

test('25 links: all fetched, not truncated', async () => {
  fakeSite(...manyRequests(25));
  const result = await computeEscalation('ENG-1');
  assert.equal(result.linkedCount, 25);
  assert.equal(result.truncated, false);
});

test('26 links: 25 requests processed, truncated', async () => {
  const calls = fakeSite(...manyRequests(26));
  const result = await computeEscalation('ENG-1');
  assert.equal(result.linkedCount, 25);
  assert.equal(result.signals.customers, 25);
  assert.equal(result.truncated, true);
  assert.equal(count(calls, /\/sla$/), 25);
  assert.equal(count(calls, /\/issue\/SUP-\d+\?expand/), 25);
  // The 26th is only looked up, to learn that it is a request.
  assert.equal(count(calls, /\/request\/SUP-\d+$/), 26);
});

test('101 links: scanning stops at 100, truncated', async () => {
  const [keys] = manyRequests(101);
  const calls = fakeSite(keys, {});
  const result = await computeEscalation('ENG-1');
  assert.equal(result.linkedCount, 0);
  assert.equal(result.truncated, true);
  assert.equal(count(calls, /\/request\/SUP-\d+$/), 100);
});

test('SLA call 403 or 404: unavailable and incomplete, no SLA rule, never "no SLA"', async () => {
  for (const slaStatus of [403, 404]) {
    // The body would breach if it were wrongly read.
    const sla = [{ ongoingCycle: { breached: true } }];
    fakeSite(['SUP-1'], { 'SUP-1': { customer: 'c1', slaStatus, sla } });
    const result = await computeEscalation('ENG-1');

    assert.equal(result.slaUnavailable, 1);
    assert.equal(result.incomplete, 1);
    assert.equal(result.signals.nearestBreachMinutes, null);
    assert.deepEqual(result.suggestion.reasons, ['No escalation signal found']);
    const text = formatSla(result.signals.nearestBreachMinutes, result.slaUnavailable);
    assert.equal(text, 'SLA unavailable');
  }
});

test('Panel SLA text', () => {
  assert.equal(formatSla(null, 0), 'No active SLA');
  assert.equal(formatSla(-1, 0), 'Already breached');
  assert.equal(formatSla(125, 0), '2h 5m');
  assert.equal(formatSla(45, 2), '45m (SLA unavailable for 2)');
});

test('Free-mail customers count but add no organization; the explicit field is kept', async () => {
  fakeSite(['SUP-1', 'SUP-2', 'SUP-3'], {
    'SUP-1': { customer: 'c1', email: 'a@gmail.com' },
    'SUP-2': { customer: 'c2', email: 'b@Outlook.com' },
    // A set field wins, whatever the email says.
    'SUP-3': { customer: 'c3', email: 'c@gmail.com', orgs: ['Initech', 'gmail.com'] },
  });
  const { signals } = await computeEscalation('ENG-1');

  assert.equal(signals.customers, 3);
  assert.deepEqual(signals.organizations.map((org) => org.name), ['Initech', 'gmail.com']);
});

test('No organization for any customer: topTier null and organizations empty', async () => {
  fakeSite(['SUP-1', 'SUP-2'], {
    'SUP-1': { customer: 'c1', email: 'a@gmail.com' },
    'SUP-2': { customer: 'c2' },
  });
  const context = await getEscalationContextAction({ issueKey: 'ENG-1' });
  const suggestion = await suggestPriorityAction({ issueKey: 'ENG-1' });

  for (const { topTier, organizations } of [context.signals, suggestion]) {
    assert.equal(topTier, null);
    assert.deepEqual(organizations, []);
  }
  assert.equal(context.signals.customers, 2);
});

test('An unmapped organization is still a Standard tier', async () => {
  fakeSite(['SUP-1'], { 'SUP-1': { customer: 'c1', orgs: ['Acme'] } });
  const suggestion = await suggestPriorityAction({ issueKey: 'ENG-1' });

  assert.equal(suggestion.topTier, 'Standard');
  assert.deepEqual(suggestion.organizations, [{ name: 'Acme', tier: 'Standard' }]);
});
