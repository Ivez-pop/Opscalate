import test from 'node:test';
import assert from 'node:assert/strict';
import { collectJsmRequests, isFailedStatus } from './links.js';

const keys = (prefix, n) => Array.from({ length: n }, (_, i) => `${prefix}-${i}`);
// SUP-* are requests; everything else is a plain Jira issue (404).
const getRequest = async (key) => ({ status: key.startsWith('SUP') ? 200 : 404 });

test('404 links are skipped and do not use the cap', async () => {
  const { found, truncated } = await collectJsmRequests(
    [...keys('ENG', 30), ...keys('SUP', 25)],
    getRequest
  );
  assert.deepEqual(found.map((f) => f.key), keys('SUP', 25));
  assert.equal(truncated, false);
});

test('More requests than the cap, or than can be probed, is truncated', async () => {
  const over = await collectJsmRequests(keys('SUP', 26), getRequest);
  assert.equal(over.found.length, 25);
  assert.equal(over.truncated, true);

  const unprobed = await collectJsmRequests(keys('ENG', 101), getRequest);
  assert.deepEqual(unprobed, { found: [], truncated: true });
});

test('Only 403, 429 and 5xx count as failed', () => {
  assert.deepEqual([403, 429, 500, 503].filter(isFailedStatus), [403, 429, 500, 503]);
  assert.deepEqual([200, 400, 401, 404].filter(isFailedStatus), []);
});
