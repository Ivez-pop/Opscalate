import test from 'node:test';
import assert from 'node:assert/strict';
import { suggestPriority } from './rules.js';
import { aggregateRequests } from './aggregate.js';

test('Default: no escalation signal found', () => {
  const res = suggestPriority({
    customers: 1,
    topTier: 'Standard',
    nearestBreachMinutes: 3000,
  });
  assert.equal(res.priority, 'Unchanged');
  assert.deepEqual(res.reasons, ['No escalation signal found']);
});

test('Tier: Enterprise customer affected -> High', () => {
  const res = suggestPriority({
    customers: 1,
    topTier: 'Enterprise',
    nearestBreachMinutes: 1000,
  });
  assert.equal(res.priority, 'High');
  assert.deepEqual(res.reasons, ['Enterprise customer affected']);
});

test('Spread: 5 or more distinct customers -> High', () => {
  const res = suggestPriority({
    customers: 5,
    topTier: 'Standard',
    nearestBreachMinutes: 1000,
  });
  assert.equal(res.priority, 'High');
  assert.deepEqual(res.reasons, ['5 or more customers report this']);
});

test('Spread wide: 10 or more distinct customers -> Highest', () => {
  const res = suggestPriority({
    customers: 10,
    topTier: 'Standard',
    nearestBreachMinutes: 1000,
  });
  assert.equal(res.priority, 'Highest');
  assert.deepEqual(res.reasons, ['10 or more customers report this']);
});

test('SLA: breaches in under 4 hours -> Highest', () => {
  const res = suggestPriority({
    customers: 2,
    topTier: 'Premium',
    nearestBreachMinutes: 180,
  });
  assert.equal(res.priority, 'Highest');
  assert.deepEqual(res.reasons, ['SLA breaches in under 4 hours']);
});

test('SLA breached: already breached -> Highest', () => {
  const res = suggestPriority({
    customers: 2,
    topTier: 'Premium',
    nearestBreachMinutes: -15,
  });
  assert.equal(res.priority, 'Highest');
  assert.deepEqual(res.reasons, ['SLA already breached']);
});

test('Combined: Enterprise + SLA < 4 hours -> Highest with two reasons', () => {
  const res = suggestPriority({
    customers: 6,
    topTier: 'Enterprise',
    nearestBreachMinutes: 180,
  });
  assert.equal(res.priority, 'Highest');
  assert.deepEqual(res.reasons, [
    'Enterprise customer affected',
    '5 or more customers report this',
    'SLA breaches in under 4 hours',
  ]);
});

test('aggregateRequests deduplicates customers and computes topTier and nearestBreachMinutes', () => {
  const signals = aggregateRequests(
    [
      { key: 'SUP-1', customerId: 'c1', organizationNames: ['Acme'], breachMinutes: 300 },
      { key: 'SUP-2', customerId: 'c1', organizationNames: ['Acme'], breachMinutes: 120 },
      { key: 'SUP-3', customerId: 'c2', organizationNames: ['Globex'], breachMinutes: 500 },
    ],
    { Acme: 'Standard', Globex: 'Enterprise' }
  );

  assert.equal(signals.customers, 2);
  assert.equal(signals.topTier, 'Enterprise');
  assert.equal(signals.nearestBreachMinutes, 120);
  assert.deepEqual(signals.organizations, [
    { name: 'Acme', tier: 'Standard' },
    { name: 'Globex', tier: 'Enterprise' },
  ]);
});
