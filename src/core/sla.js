// Pure SLA parsing (no Forge imports) so it can be unit tested with node:test.

/**
 * @param {Array<object>} [slaValues] `values` from the JSM request SLA response
 * @returns {number | null} minutes until the closest breach, -1 if any SLA is
 *   already breached (running or completed), null if there is no running SLA.
 */
export function extractNearestBreachMinutes(slaValues = []) {
  let nearest = null;
  for (const sla of slaValues) {
    const ongoing = sla?.ongoingCycle;
    if (ongoing?.breached || sla?.completedCycles?.some((cycle) => cycle.breached)) return -1;
    const millis = ongoing?.remainingTime?.millis;
    if (typeof millis === 'number') {
      // Round up, so a few seconds left is not reported as already breached.
      const mins = Math.ceil(millis / 60000);
      if (nearest === null || mins < nearest) nearest = mins;
    }
  }
  return nearest;
}
