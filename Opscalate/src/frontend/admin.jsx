import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Button,
  DynamicTable,
  Heading,
  Inline,
  Label,
  Lozenge,
  SectionMessage,
  Select,
  Spinner,
  Stack,
  Text,
  Textfield,
} from '@forge/react';
import { invoke } from '@forge/bridge';

const TIER_OPTIONS = [
  { label: 'Standard', value: 'Standard' },
  { label: 'Premium', value: 'Premium' },
  { label: 'Enterprise', value: 'Enterprise' },
];

const AdminPage = () => {
  const [orgTierMap, setOrgTierMap] = useState({});
  const [rulesConfig, setRulesConfig] = useState({
    spreadHighThreshold: 5,
    spreadHighestThreshold: 10,
    slaWarningMinutes: 240,
  });
  const [orgName, setOrgName] = useState('');
  const [orgTier, setOrgTier] = useState('Enterprise');
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState(null);

  useEffect(() => {
    invoke('getAdminConfig')
      .then((res) => {
        setOrgTierMap(res.orgTierMap || {});
        setRulesConfig(res.rulesConfig || {});
        setLoading(false);
      })
      .catch((err) => {
        setStatus({ type: 'error', text: err?.message || 'Failed to load settings' });
        setLoading(false);
      });
  }, []);

  const handleSave = async (nextMap = orgTierMap, nextConfig = rulesConfig) => {
    setStatus(null);
    await invoke('saveAdminConfig', { orgTierMap: nextMap, rulesConfig: nextConfig });
    setStatus({ type: 'success', text: 'Settings saved.' });
  };

  const handleAddOrg = async () => {
    const trimmed = orgName.trim();
    if (!trimmed) return;
    const nextMap = { ...orgTierMap, [trimmed]: orgTier };
    setOrgTierMap(nextMap);
    setOrgName('');
    await handleSave(nextMap, rulesConfig);
  };

  if (loading) {
    return (
      <Inline space="space.100" alignBlock="center">
        <Spinner size="small" />
        <Text>Loading Opscalate-suii settings...</Text>
      </Inline>
    );
  }

  const rows = Object.entries(orgTierMap).map(([name, tier], idx) => ({
    key: `row-${idx}`,
    cells: [
      { key: 'name', content: name },
      { key: 'tier', content: <Lozenge>{tier}</Lozenge> },
    ],
  }));

  return (
    <Stack space="space.200">
      <Heading as="h2">Opscalate-suii Settings</Heading>
      {status && (
        <SectionMessage appearance={status.type}>
          <Text>{status.text}</Text>
        </SectionMessage>
      )}

      <Stack space="space.100">
        <Heading as="h3">Organization Tier Mapping</Heading>
        <Inline space="space.100" alignBlock="end">
          <Stack space="space.050">
            <Label labelFor="org-name">Organization Name</Label>
            <Textfield
              id="org-name"
              value={orgName}
              onChange={(e) => setOrgName(e.target.value)}
              placeholder="e.g. Acme Corp"
            />
          </Stack>
          <Stack space="space.050">
            <Label labelFor="org-tier">Tier</Label>
            <Select
              id="org-tier"
              options={TIER_OPTIONS}
              value={TIER_OPTIONS.find((o) => o.value === orgTier)}
              onChange={(opt) => setOrgTier(opt.value)}
            />
          </Stack>
          <Button appearance="primary" onClick={handleAddOrg}>
            Add / Update
          </Button>
        </Inline>

        {rows.length > 0 && (
          <DynamicTable
            head={{
              cells: [
                { key: 'name', content: 'Organization' },
                { key: 'tier', content: 'Tier' },
              ],
            }}
            rows={rows}
          />
        )}
      </Stack>

      <Stack space="space.100">
        <Heading as="h3">Priority Rule Thresholds</Heading>
        <Inline space="space.150">
          <Stack space="space.050">
            <Label labelFor="high-thresh">Customers for High</Label>
            <Textfield
              id="high-thresh"
              value={String(rulesConfig.spreadHighThreshold ?? 5)}
              onChange={(e) =>
                setRulesConfig({ ...rulesConfig, spreadHighThreshold: Number(e.target.value) || 5 })
              }
            />
          </Stack>
          <Stack space="space.050">
            <Label labelFor="highest-thresh">Customers for Highest</Label>
            <Textfield
              id="highest-thresh"
              value={String(rulesConfig.spreadHighestThreshold ?? 10)}
              onChange={(e) =>
                setRulesConfig({
                  ...rulesConfig,
                  spreadHighestThreshold: Number(e.target.value) || 10,
                })
              }
            />
          </Stack>
          <Stack space="space.050">
            <Label labelFor="sla-mins">SLA Warning (minutes)</Label>
            <Textfield
              id="sla-mins"
              value={String(rulesConfig.slaWarningMinutes ?? 240)}
              onChange={(e) =>
                setRulesConfig({ ...rulesConfig, slaWarningMinutes: Number(e.target.value) || 240 })
              }
            />
          </Stack>
        </Inline>
        <Button appearance="primary" onClick={() => handleSave(orgTierMap, rulesConfig)}>
          Save Thresholds
        </Button>
      </Stack>
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <AdminPage />
  </React.StrictMode>
);
