import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Button,
  DynamicTable,
  ErrorMessage,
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
import { orgKey } from '../core/aggregate.js';
import { thresholdOrderError } from '../core/config.js';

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
  const [locked, setLocked] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    invoke('getAdminConfig')
      .then((res) => {
        // A refusal is handled like any load failure: show it and keep Save disabled.
        if (res.error) throw new Error(res.error);
        setOrgTierMap(res.orgTierMap || {});
        setRulesConfig(res.rulesConfig || {});
        setLoading(false);
      })
      .catch((err) => {
        setStatus({ type: 'error', text: err?.message || 'Failed to load settings' });
        // Saving the empty form would overwrite the stored settings.
        setLocked(true);
        setLoading(false);
      });
  }, []);

  // Resolves to true only if the server accepted the settings.
  const handleSave = async (nextMap, nextConfig) => {
    setStatus(null);
    setSaving(true);
    try {
      const res = await invoke('saveAdminConfig', {
        orgTierMap: nextMap,
        // Text fields hold strings; the server requires numbers.
        rulesConfig: {
          spreadHighThreshold: Number(nextConfig.spreadHighThreshold),
          spreadHighestThreshold: Number(nextConfig.spreadHighestThreshold),
          slaWarningMinutes: Number(nextConfig.slaWarningMinutes),
        },
      });
      // A permission refusal stays until reload; other errors can be corrected and retried.
      if (res?.forbidden) setLocked(true);
      if (!res?.ok) throw new Error(res?.error);
      setOrgTierMap(nextMap);
      setStatus({ type: 'success', text: 'Settings saved.' });
      return true;
    } catch (err) {
      setStatus({ type: 'error', text: err?.message || 'Failed to save settings' });
      return false;
    } finally {
      setSaving(false);
    }
  };

  const handleAddOrg = async () => {
    const trimmed = orgName.trim();
    if (!trimmed) return;
    // Update an existing mapping that differs only in case, rather than adding a second.
    const matches = Object.keys(orgTierMap).filter((name) => orgKey(name) === orgKey(trimmed));
    const nextMap = { ...orgTierMap };
    matches.forEach((name) => delete nextMap[name]);
    nextMap[matches[0] ?? trimmed] = orgTier;
    if (await handleSave(nextMap, rulesConfig)) {
      setOrgName('');
    }
  };

  const handleRemoveOrg = (name) => {
    const { [name]: _removed, ...nextMap } = orgTierMap;
    return handleSave(nextMap, rulesConfig);
  };

  const saveDisabled = locked || saving;
  const thresholdError = thresholdOrderError(
    rulesConfig.spreadHighThreshold,
    rulesConfig.spreadHighestThreshold
  );

  if (loading) {
    return (
      <Inline space="space.100" alignBlock="center">
        <Spinner size="small" />
        <Text>Loading Opscalate settings...</Text>
      </Inline>
    );
  }

  const rows = Object.entries(orgTierMap).map(([name, tier], idx) => ({
    key: `row-${idx}`,
    cells: [
      { key: 'name', content: name },
      { key: 'tier', content: <Lozenge>{tier}</Lozenge> },
      {
        key: 'remove',
        content: (
          <Button isDisabled={saveDisabled} onClick={() => handleRemoveOrg(name)}>
            Remove
          </Button>
        ),
      },
    ],
  }));

  return (
    <Stack space="space.200">
      <Heading as="h2">Opscalate Settings</Heading>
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
          <Button appearance="primary" isDisabled={saveDisabled} onClick={handleAddOrg}>
            Add / Update
          </Button>
        </Inline>

        {rows.length > 0 && (
          <DynamicTable
            head={{
              cells: [
                { key: 'name', content: 'Organization' },
                { key: 'tier', content: 'Tier' },
                { key: 'remove', content: 'Actions' },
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
                setRulesConfig({ ...rulesConfig, spreadHighThreshold: e.target.value })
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
                  spreadHighestThreshold: e.target.value,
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
                setRulesConfig({ ...rulesConfig, slaWarningMinutes: e.target.value })
              }
            />
          </Stack>
        </Inline>
        {!locked && thresholdError && <ErrorMessage>{thresholdError}</ErrorMessage>}
        <Button
          appearance="primary"
          isDisabled={saveDisabled || thresholdError !== null}
          onClick={() => handleSave(orgTierMap, rulesConfig)}
        >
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
