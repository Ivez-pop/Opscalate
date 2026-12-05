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
