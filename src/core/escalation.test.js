import { fakeSite } from './testing/forgeMocks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';

const { computeEscalation } = await import('../escalation.js');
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
