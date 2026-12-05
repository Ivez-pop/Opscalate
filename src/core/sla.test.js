import test from 'node:test';
import assert from 'node:assert/strict';
import { extractNearestBreachMinutes } from './sla.js';
import { suggestPriority } from './rules.js';

const ongoing = (minutes, extra) => ({
  ongoingCycle: { breached: false, remainingTime: { millis: minutes * 60000 }, ...extra },
});

test('A breached completed cycle does not trigger Highest', () => {
  const nearestBreachMinutes = extractNearestBreachMinutes([
    { completedCycles: [{ breached: true }] },
    { completedCycles: [{ breached: true }], ...ongoing(1000) },
  ]);
  assert.equal(nearestBreachMinutes, 1000);
  assert.equal(suggestPriority({ nearestBreachMinutes }).priority, 'Unchanged');
});

test('A paused ongoing cycle counts like a running one', () => {
  assert.equal(extractNearestBreachMinutes([ongoing(60, { paused: true })]), 60);
  assert.equal(extractNearestBreachMinutes([ongoing(60, { paused: true, breached: true })]), -1);
});
