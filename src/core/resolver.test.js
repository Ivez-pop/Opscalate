import { forge, response } from './testing/forgeMocks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';

const { handler } = await import('../resolvers/index.js');
const { STORAGE_ORG_TIERS_KEY } = await import('../escalation.js');

const payload = {
  orgTierMap: { Acme: 'Premium' },
  rulesConfig: { spreadHighThreshold: 5, spreadHighestThreshold: 10, slaWarningMinutes: 240 },
};
const permission = (havePermission) =>
  response(200, { permissions: { ADMINISTER: { havePermission } } });

async function assertRefused(requestJira) {
  forge.requestJira = requestJira;
  forge.store.clear();
  forge.store.set(STORAGE_ORG_TIERS_KEY, { Secret: 'Enterprise' });

  for (const name of ['getAdminConfig', 'saveAdminConfig']) {
    // Either an { ok: false } reply or a thrown error is a refusal.
    const result = await handler[name]({ payload }).catch((err) => ({ ok: false, error: err.message }));
    assert.equal(result.ok, false, name);
    assert.ok(result.error, name);
    assert.equal(result.orgTierMap, undefined, name);
  }
  assert.deepEqual([...forge.store], [[STORAGE_ORG_TIERS_KEY, { Secret: 'Enterprise' }]]);
}

test('A user without ADMINISTER can neither read nor save', async () => {
  await assertRefused(async () => permission(false));
});

test('A failed or odd mypermissions call fails closed', async () => {
  for (const status of [401, 403, 429, 500]) {
    await assertRefused(async () => response(status));
  }
  await assertRefused(async () => response(200, {}));
  await assertRefused(async () => permission('true'));
  await assertRefused(async () => {
    throw new Error('network down');
  });
  await assertRefused(async () => ({
    ok: true,
    json: async () => {
      throw new SyntaxError('not JSON');
    },
  }));
});

test('An administrator can save and read back', async () => {
  forge.requestJira = async () => permission(true);
  forge.store.clear();
  assert.deepEqual(await handler.saveAdminConfig({ payload }), { ok: true });
  assert.deepEqual((await handler.getAdminConfig({})).orgTierMap, { Acme: 'Premium' });
});

test('Only a permission refusal is marked forbidden, so the page can keep Save disabled', async () => {
  forge.requestJira = async () => permission(false);
  assert.equal((await handler.saveAdminConfig({ payload })).forbidden, true);
  assert.equal((await handler.getAdminConfig({})).forbidden, true);

  forge.requestJira = async () => permission(true);
  const invalid = await handler.saveAdminConfig({ payload: {} });
  assert.equal(invalid.ok, false);
  assert.equal(invalid.forbidden, undefined);
});

test('The resolver rejects High >= Highest and stores nothing', async () => {
  forge.requestJira = async () => permission(true);
  forge.store.clear();
  const rulesConfig = { ...payload.rulesConfig, spreadHighThreshold: 10 };
  const result = await handler.saveAdminConfig({ payload: { ...payload, rulesConfig } });

  assert.equal(result.ok, false);
  assert.match(result.error, /lower than/);
  assert.equal(forge.store.size, 0);
});
