// Panel text for SLA times (no Forge imports) so it can be unit tested with node:test.

function formatBreachTime(minutes) {
  if (minutes === null || minutes === undefined) return 'No active SLA';
  if (minutes <= 0) return 'Already breached';
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  const mins = minutes % 60;
  return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
}

// A null time only means "no SLA" if every SLA could actually be read.
export function formatSla(minutes, unavailable) {
  if (!unavailable) return formatBreachTime(minutes);
  if (minutes === null || minutes === undefined) return 'SLA unavailable';
  return `${formatBreachTime(minutes)} (SLA unavailable for ${unavailable})`;
}
