import test from 'node:test';
import assert from 'node:assert/strict';
import { collectJsmRequests, assessResponses } from './links.js';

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

const res = (status) => ({ status });

test('403 or 404 on the SLA call is unavailable and incomplete, not "no SLA"', () => {
  for (const status of [403, 404, 429, 500]) {
    assert.deepEqual(assessResponses(res(200), res(status), res(200)), {
      failed: true,
      slaUnavailable: true,
    });
  }
});

test('A failed request or issue call is incomplete but leaves the SLA available', () => {
  for (const status of [400, 401, 403, 404, 500]) {
    const expected = { failed: true, slaUnavailable: false };
    assert.deepEqual(assessResponses(res(200), res(200), res(status)), expected);
    if (status !== 404) {
      assert.deepEqual(assessResponses(res(status), res(200), res(200)), expected);
    }
  }
  assert.deepEqual(assessResponses(res(200), res(200), res(200)), {
    failed: false,
    slaUnavailable: false,
  });
});
