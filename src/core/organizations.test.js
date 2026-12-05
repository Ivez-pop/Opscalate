import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveOrganizations } from './organizations.js';
import { aggregateRequests } from './aggregate.js';

test('Several organizations on one request all count, highest tier wins', () => {
  const org = resolveOrganizations([{ name: 'Acme' }, { name: 'Initech' }], 'a@example.com');
  assert.deepEqual(org, { organizationNames: ['Acme', 'Initech'], orgSource: 'field' });

  const signals = aggregateRequests([{ key: 'SUP-1', ...org }], { Initech: 'Enterprise' });
  assert.equal(signals.topTier, 'Enterprise');
  assert.deepEqual(signals.organizations, [
    { name: 'Acme', tier: 'Standard' },
    { name: 'Initech', tier: 'Enterprise' },
  ]);
});

test('No organizations and no email gives an empty list', () => {
  for (const value of [undefined, null, [], [{}]]) {
    const org = resolveOrganizations(value, undefined);
    assert.deepEqual(org, { organizationNames: [], orgSource: null });
    assert.deepEqual(aggregateRequests([{ key: 'SUP-1', ...org }]).organizations, []);
  }
});

test('Missing or empty field falls back to the email domain', () => {
  for (const value of [undefined, null, []]) {
    assert.deepEqual(resolveOrganizations(value, 'a@example.com'), {
      organizationNames: ['example.com'],
      orgSource: 'email-domain',
    });
  }
});

test('Public mail domain gives no organization, but the customer still counts', () => {
  for (const email of ['a@gmail.com', 'b@GoogleMail.com', 'c@proton.me']) {
    const org = resolveOrganizations([], email);
    assert.deepEqual(org, { organizationNames: [], orgSource: null });
    const signals = aggregateRequests([{ key: 'SUP-1', customerId: 'c1', ...org }]);
    assert.deepEqual(signals.organizations, []);
    assert.equal(signals.customers, 1);
  }
});

test('Corporate domain still falls back; an explicit field is unchanged', () => {
  assert.deepEqual(resolveOrganizations([], 'a@acme.com').organizationNames, ['acme.com']);
  assert.deepEqual(resolveOrganizations([{ name: 'Initech' }], 'a@gmail.com'), {
    organizationNames: ['Initech'],
    orgSource: 'field',
  });
});

test('Names match and dedupe ignoring case and outer spaces; first spelling shown', () => {
  const signals = aggregateRequests(
    [
      { key: 'SUP-1', organizationNames: [' Initech '] },
      { key: 'SUP-2', organizationNames: ['INITECH', 'initech', '  '] },
    ],
    { 'iniTech  ': 'Enterprise', initech: 'Standard' }
  );
  assert.deepEqual(signals.organizations, [{ name: 'Initech', tier: 'Enterprise' }]);
  assert.equal(signals.topTier, 'Enterprise');
});

test('Further free-mail domains are skipped, matched exactly', () => {
  for (const domain of ['yahoo.co.uk', 'yahoo.co.in', 'me.com', 'gmx.net', 'qq.com', '163.com']) {
    assert.deepEqual(resolveOrganizations([], `a@${domain}`).organizationNames, [], domain);
  }
  assert.deepEqual(resolveOrganizations([], 'a@home.com').organizationNames, ['home.com']);
});
