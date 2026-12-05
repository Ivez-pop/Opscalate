export const DEFAULT_CONFIG = {
  spreadHighThreshold: 5,
  spreadHighestThreshold: 10,
  slaWarningMinutes: 240, // 4 hours
  enterpriseTier: 'Enterprise',
};

const PRIORITY_RANK = {
  Unchanged: 0,
  High: 1,
  Highest: 2,
};

function maxPriority(current, candidate) {
  return PRIORITY_RANK[candidate] > PRIORITY_RANK[current] ? candidate : current;
}

function formatDuration(minutes) {
  if (minutes % 60 !== 0) return `${minutes} minutes`;
  return minutes === 60 ? '1 hour' : `${minutes / 60} hours`;
}

/**
 * Deterministic priority suggestion based on escalation signals.
 * @param {{ customers: number, topTier?: string | null, nearestBreachMinutes?: number | null, nearestBreachPaused?: boolean }} signals
 * @param {typeof DEFAULT_CONFIG} config
 * @returns {{ priority: 'Unchanged' | 'High' | 'Highest', reasons: string[] }}
 */
export function suggestPriority(signals, config = DEFAULT_CONFIG) {
  const cfg = { ...DEFAULT_CONFIG, ...config };
  const customers = signals?.customers ?? 0;
  const topTier = signals?.topTier ?? 'Standard';
  const nearestBreachMinutes = signals?.nearestBreachMinutes ?? null;

  let priority = 'Unchanged';
  const reasons = [];
  // Qualifies an SLA reason, so it is added only when an SLA rule fires.
  const addPausedNote = () => signals?.nearestBreachPaused && reasons.push('SLA paused');

  if (topTier === cfg.enterpriseTier) {
    priority = maxPriority(priority, 'High');
    reasons.push('Enterprise customer affected');
  }

  if (customers >= cfg.spreadHighestThreshold) {
    priority = maxPriority(priority, 'Highest');
    reasons.push(`${cfg.spreadHighestThreshold} or more customers report this`);
  } else if (customers >= cfg.spreadHighThreshold) {
    priority = maxPriority(priority, 'High');
    reasons.push(`${cfg.spreadHighThreshold} or more customers report this`);
  }

  if (nearestBreachMinutes !== null && nearestBreachMinutes <= 0) {
    priority = maxPriority(priority, 'Highest');
    reasons.push('SLA already breached');
    addPausedNote();
  } else if (
    nearestBreachMinutes !== null &&
    nearestBreachMinutes > 0 &&
    nearestBreachMinutes <= cfg.slaWarningMinutes
  ) {
    priority = maxPriority(priority, 'Highest');
    reasons.push(`SLA breaches within ${formatDuration(cfg.slaWarningMinutes)}`);
    addPausedNote();
  }

  if (reasons.length === 0) {
    reasons.push('No escalation signal found');
  }

  return { priority, reasons };
}
