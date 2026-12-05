import { fakeSite } from './testing/forgeMocks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';

const { computeEscalation } = await import('../escalation.js');
const { formatSla } = await import('./format.js');
const { getEscalationContextAction, suggestPriorityAction } = await import('../rovo/actions.js');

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
  assert.equal(result.warning, null);
  // Only the request lookup and the shared search touch the plain issue.
  assert.deepEqual(calls.filter((path) => path.includes('ENG-9')), [
    '/rest/servicedeskapi/request/ENG-9',
  ]);
  assert.deepEqual(calls.searches, [['ENG-9']]);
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

const WARNING = 'Some linked service requests could not be read (viewer may lack access).';

test('Hidden service request (404 or 403): incomplete, warned, no data fetched', async () => {
  for (const requestStatus of [404, 403]) {
    const calls = fakeSite(['SUP-1', 'SUP-2'], {
      'SUP-1': { customer: 'c1' },
      'SUP-2': { customer: 'c2', requestStatus },
    });
    const result = await computeEscalation('ENG-1');
    const suggestion = await suggestPriorityAction({ issueKey: 'ENG-1' });

    assert.equal(result.linkedCount, 2);
    assert.equal(result.signals.customers, 1);
    assert.equal(result.incomplete, 1);
    assert.equal(result.slaUnavailable, 1);
    assert.equal(result.unreadable, 1);
    assert.equal(result.warning, WARNING);
    assert.equal(suggestion.warning, WARNING);
    assert.equal(calls.some((path) => path.includes('SUP-2/sla')), false);
  }
});

test('404 or 403 in any other project type is skipped silently', async () => {
  for (const requestStatus of [404, 403]) {
    fakeSite(['ENG-9'], { 'ENG-9': { requestStatus, projectType: 'software' } });
    const result = await computeEscalation('ENG-1');
    assert.equal(result.linkedCount, 0);
    assert.equal(result.incomplete, 0);
    assert.equal(result.warning, null);
  }
});

// n links the request API will not return: SUP-* service desk, ENG-* software.
function hiddenLinks(service, plain) {
  const keys = [
    ...Array.from({ length: service }, (_, i) => `SUP-${i + 1}`),
    ...Array.from({ length: plain }, (_, i) => `ENG-${i + 100}`),
  ];
  const requests = Object.fromEntries(
    keys.map((key) => [
      key,
      { requestStatus: 404, projectType: key.startsWith('SUP') ? 'service_desk' : 'software' },
    ])
  );
  return [keys, requests];
}

test('One search covers all unreadable links: all service, all plain, mixed', async () => {
  for (const [service, plain] of [[3, 0], [0, 3], [2, 3]]) {
    const [keys, requests] = hiddenLinks(service, plain);
    const calls = fakeSite(keys, requests);
    const result = await computeEscalation('ENG-1');

    assert.deepEqual(calls.searches, [keys]);
    assert.equal(result.linkedCount, service);
    assert.equal(result.incomplete, service);
    assert.equal(result.unreadable, service);
  }
});

test('No search when every link is readable', async () => {
  const calls = fakeSite(['SUP-1'], { 'SUP-1': { customer: 'c1' } });
  await computeEscalation('ENG-1');
  assert.deepEqual(calls.searches, []);
});

test('A failed search counts every unreadable link as incomplete', async () => {
  for (const searchStatus of [400, 403, 429, 500]) {
    const [keys, requests] = hiddenLinks(2, 3);
    fakeSite(keys, requests, { searchStatus });
    const result = await computeEscalation('ENG-1');

    assert.equal(result.linkedCount, 5);
    assert.equal(result.incomplete, 5);
    assert.equal(result.unreadable, 0);
    assert.equal(result.warning, null);
  }
});

test('A key missing from the search results counts as incomplete', async () => {
  fakeSite(['SUP-1'], { 'SUP-1': { requestStatus: 404, notSearchable: true } });
  const result = await computeEscalation('ENG-1');
  assert.equal(result.incomplete, 1);
  assert.equal(result.unreadable, 0);
});

test('More than 50 keys are searched in chunks of 50', async () => {
  const [keys, requests] = hiddenLinks(0, 80);
  const calls = fakeSite(keys, requests);
  const result = await computeEscalation('ENG-1');

  assert.deepEqual(calls.searches.map((chunk) => chunk.length), [50, 30]);
  assert.deepEqual(calls.searches.flat(), keys);
  assert.equal(result.linkedCount, 0);
  assert.equal(result.incomplete, 0);
});

test('Hidden requests use cap slots; skipped plain links do not', async () => {
  const [keys, requests] = manyRequests(26);
  for (const key of keys) requests[key].requestStatus = 403;
  const plain = Array.from({ length: 30 }, (_, i) => `ENG-${i + 100}`);
  fakeSite([...plain, ...keys], requests);
  const result = await computeEscalation('ENG-1');

  assert.equal(result.linkedCount, 25);
  assert.equal(result.unreadable, 25);
  assert.equal(result.truncated, true);
});

test('A paused nearest breach still fires and adds "SLA paused"', async () => {
  const cycle = (minutes, paused) => ({
    ongoingCycle: { breached: false, paused, remainingTime: { millis: minutes * 60000 } },
  });
  const reasons = async (...sla) => {
    fakeSite(['SUP-1', 'SUP-2'], {
      'SUP-1': { customer: 'c1', sla: [sla[0]] },
      'SUP-2': { customer: 'c2', sla: sla.slice(1) },
    });
    return (await computeEscalation('ENG-1')).suggestion.reasons;
  };
  const within = 'SLA breaches within 4 hours';

  assert.deepEqual(await reasons(cycle(60, true), cycle(500, false)), [within, 'SLA paused']);
  // A running cycle is nearer, or ties: not reported as paused.
  assert.deepEqual(await reasons(cycle(60, true), cycle(30, false)), [within]);
  assert.deepEqual(await reasons(cycle(60, true), cycle(60, false)), [within]);
  // No SLA rule fires, so there is nothing to qualify.
  assert.deepEqual(await reasons(cycle(900, true)), ['No escalation signal found']);
});
