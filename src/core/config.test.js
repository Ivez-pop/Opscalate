import test from 'node:test';
import assert from 'node:assert/strict';
import { validateAdminConfig } from './config.js';

const rulesConfig = { spreadHighThreshold: 5, spreadHighestThreshold: 10, slaWarningMinutes: 240 };

test('Valid settings pass, including an emptied org map', () => {
  assert.equal(validateAdminConfig({ orgTierMap: { Acme: 'Premium' }, rulesConfig }), null);
  assert.equal(validateAdminConfig({ orgTierMap: {}, rulesConfig }), null);
});

test('Bad tiers, maps and thresholds are rejected', () => {
  for (const orgTierMap of [undefined, null, [], { Acme: 'Gold' }, { ' ': 'Standard' }]) {
    assert.ok(validateAdminConfig({ orgTierMap, rulesConfig }));
  }
  for (const bad of [0, -1, 1.5, '5', NaN, undefined]) {
    const config = { ...rulesConfig, slaWarningMinutes: bad };
    assert.ok(validateAdminConfig({ orgTierMap: {}, rulesConfig: config }), String(bad));
  }
  assert.ok(validateAdminConfig());
});
