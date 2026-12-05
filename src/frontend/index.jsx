import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Badge,
  DynamicTable,
  Heading,
  Inline,
  Lozenge,
  SectionMessage,
  Spinner,
  Stack,
  Text,
} from '@forge/react';
import { invoke } from '@forge/bridge';

function formatBreachTime(minutes) {
  if (minutes === null || minutes === undefined) return 'No active SLA';
  if (minutes <= 0) return 'Already breached';
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  const mins = minutes % 60;
  return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
}

// A null time only means "no SLA" if every SLA could actually be read.
function formatSla(minutes, unavailable) {
  if (!unavailable) return formatBreachTime(minutes);
  if (minutes === null || minutes === undefined) return 'SLA unavailable';
  return `${formatBreachTime(minutes)} (SLA unavailable for ${unavailable})`;
}

function priorityAppearance(priority) {
  if (priority === 'Highest') return 'removed';
  if (priority === 'High') return 'moved';
  return 'default';
}

const App = () => {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    invoke('getEscalationContext')
      .then(setData)
      .catch((err) => setError(err?.message || 'Failed to load escalation context'));
  }, []);

  if (error) {
    return (
      <SectionMessage appearance="error">
        <Text>{error}</Text>
      </SectionMessage>
    );
  }

  if (!data) {
    return (
      <Inline space="space.100" alignBlock="center">
        <Spinner size="small" />
        <Text>Loading escalation context...</Text>
      </Inline>
    );
  }

  if (data.error) {
    return (
      <SectionMessage appearance="warning">
        <Text>{data.error}</Text>
      </SectionMessage>
    );
  }

  const { signals, suggestion, linkedCount, incomplete, truncated, slaUnavailable } = data;

  const orgRows = (signals.organizations || []).map((org, idx) => ({
    key: `org-${idx}`,
    cells: [
      { key: 'name', content: org.name },
      { key: 'tier', content: <Lozenge>{org.tier}</Lozenge> },
    ],
  }));

  return (
    <Stack space="space.150">
      <Inline space="space.100" alignBlock="center">
        <Heading as="h3">Escalation context</Heading>
        <Lozenge appearance={priorityAppearance(suggestion.priority)}>
          Suggested: {suggestion.priority}
        </Lozenge>
      </Inline>

      {(incomplete > 0 || truncated) && (
        <SectionMessage appearance="warning">
          {incomplete > 0 && (
            <Text>
              Data for {incomplete} of {linkedCount} linked requests could not be fully loaded. The
              suggested priority may be too low.
            </Text>
          )}
          {truncated && (
            <Text>Not all linked issues were checked, so some requests may be missing.</Text>
          )}
        </SectionMessage>
      )}

      <Inline space="space.200">
        <Text>
          Customers: <Badge appearance="primary">{signals.customers}</Badge>
        </Text>
        <Text>
          Linked requests: <Badge>{linkedCount}</Badge>
        </Text>
        <Text>Nearest SLA breach: {formatSla(signals.nearestBreachMinutes, slaUnavailable)}</Text>
      </Inline>

      <Stack space="space.050">
        <Heading as="h4">Reasons</Heading>
        {suggestion.reasons.map((reason, idx) => (
          <Text key={idx}>• {reason}</Text>
        ))}
      </Stack>

      {orgRows.length > 0 && (
        <DynamicTable
          head={{
            cells: [
              { key: 'name', content: 'Organization' },
              { key: 'tier', content: 'Tier' },
            ],
          }}
          rows={orgRows}
        />
      )}
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
