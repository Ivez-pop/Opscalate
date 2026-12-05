import test from 'node:test';
import assert from 'node:assert/strict';
import { suggestPriority } from './rules.js';
import { aggregateRequests } from './aggregate.js';
import { extractNearestBreachMinutes } from './sla.js';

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

test('SLA: breaches within 4 hours -> Highest', () => {
  const res = suggestPriority({
    customers: 2,
    topTier: 'Premium',
    nearestBreachMinutes: 180,
  });
  assert.equal(res.priority, 'Highest');
  assert.deepEqual(res.reasons, ['SLA breaches within 4 hours']);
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
    'SLA breaches within 4 hours',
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

test('SLA threshold boundaries: 239 and 240 fire, 241 does not, 0 is breached', () => {
  const reason = (nearestBreachMinutes) => suggestPriority({ nearestBreachMinutes }).reasons[0];
  assert.equal(reason(239), 'SLA breaches within 4 hours');
  assert.equal(reason(240), 'SLA breaches within 4 hours');
  assert.equal(reason(241), 'No escalation signal found');
  assert.equal(reason(0), 'SLA already breached');
});

test('Customer boundaries: 4, 5, 9, 10', () => {
  const priority = (customers) => suggestPriority({ customers }).priority;
  assert.deepEqual([4, 5, 9, 10].map(priority), ['Unchanged', 'High', 'High', 'Highest']);
});

test('Custom thresholds drive both the result and the reason text', () => {
  const config = { spreadHighThreshold: 2, spreadHighestThreshold: 3, slaWarningMinutes: 90 };
  assert.deepEqual(suggestPriority({ customers: 3, nearestBreachMinutes: 90 }, config).reasons, [
    '3 or more customers report this',
    'SLA breaches within 90 minutes',
  ]);
  assert.deepEqual(suggestPriority({ nearestBreachMinutes: 60 }, { slaWarningMinutes: 60 }).reasons, [
    'SLA breaches within 1 hour',
  ]);
});

test('Empty aggregate input and a missing SLA', () => {
  const empty = { customers: 0, organizations: [], topTier: null, nearestBreachMinutes: null, nearestBreachPaused: false };
  assert.deepEqual(aggregateRequests([]), empty);
  assert.deepEqual(aggregateRequests(), empty);
  assert.equal(aggregateRequests([{ key: 'SUP-1' }]).nearestBreachMinutes, null);
  assert.equal(extractNearestBreachMinutes(), null);
  assert.equal(extractNearestBreachMinutes([{}, { completedCycles: [{ breached: false }] }]), null);
});

test('SLA parsing rounds up and ignores completed cycles', () => {
  const left = (millis) => ({ ongoingCycle: { breached: false, remainingTime: { millis } } });
  assert.equal(extractNearestBreachMinutes([left(239.5 * 60000)]), 240);
  assert.equal(extractNearestBreachMinutes([left(20000)]), 1);
  assert.equal(extractNearestBreachMinutes([left(600000), left(120000)]), 2);
  const history = { completedCycles: [{ breached: true }] };
  assert.equal(extractNearestBreachMinutes([history]), null);
  assert.equal(extractNearestBreachMinutes([{ ...history, ...left(600000) }]), 10);
  assert.equal(extractNearestBreachMinutes([{ ongoingCycle: { breached: true } }]), -1);
});
