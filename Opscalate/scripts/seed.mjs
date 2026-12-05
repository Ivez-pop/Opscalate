/**
 * Demo Seed Script for Opscalate-suii
 *
 * Usage (PowerShell):
 *   $env:JIRA_SITE="ivez.atlassian.net"
 *   $env:JIRA_EMAIL="your-email@example.com"
 *   $env:JIRA_API_TOKEN="your-api-token"
 *   $env:JSM_PROJECT_KEY="SUP"
 *   $env:JIRA_PROJECT_KEY="ENG"
 *   node scripts/seed.mjs
 */

const SITE = process.env.JIRA_SITE || 'ivez.atlassian.net';
const EMAIL = process.env.JIRA_EMAIL;
const TOKEN = process.env.JIRA_API_TOKEN;
const JSM_KEY = process.env.JSM_PROJECT_KEY || 'SUP';
const JIRA_KEY = process.env.JIRA_PROJECT_KEY || 'ENG';

if (!EMAIL || !TOKEN) {
  console.error('Error: Set JIRA_EMAIL and JIRA_API_TOKEN environment variables.');
  process.exit(1);
}

const AUTH = `Basic ${Buffer.from(`${EMAIL}:${TOKEN}`).toString('base64')}`;
const BASE = `https://${SITE}`;

async function api(path, options = {}) {
  const res = await fetch(`${BASE}${path}`, {
    ...options,
    headers: {
      Authorization: AUTH,
      Accept: 'application/json',
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`${options.method || 'GET'} ${path} -> HTTP ${res.status}: ${text}`);
  }
  return text ? JSON.parse(text) : null;
}

async function getServiceDeskId(projectKey) {
  const data = await api('/rest/servicedeskapi/servicedesk');
  const sd = (data.values || []).find((d) => d.projectKey === projectKey);
  if (!sd) {
    throw new Error(`Service desk for project "${projectKey}" not found.`);
  }
  return sd.id;
}

async function getRequestTypeId(serviceDeskId) {
  const data = await api(`/rest/servicedeskapi/servicedesk/${serviceDeskId}/requesttype`);
  const rt = (data.values || [])[0];
  if (!rt) {
    throw new Error(`No request types found for service desk ${serviceDeskId}.`);
  }
  return rt.id;
}

async function createOrg(name) {
  return api('/rest/servicedeskapi/organization', {
    method: 'POST',
    body: JSON.stringify({ name }),
  });
}

async function createCustomer(displayName, email) {
  return api('/rest/servicedeskapi/customer', {
    method: 'POST',
    body: JSON.stringify({ displayName, email }),
  });
}

async function createJiraBug(summary) {
  return api('/rest/api/3/issue', {
    method: 'POST',
    body: JSON.stringify({
      fields: {
        project: { key: JIRA_KEY },
        issuetype: { name: 'Bug' },
        summary,
      },
    }),
  });
}

async function createJsmRequest(serviceDeskId, requestTypeId, summary, raiseOnBehalfOf) {
  return api('/rest/servicedeskapi/request', {
    method: 'POST',
    body: JSON.stringify({
      serviceDeskId,
      requestTypeId,
      requestFieldValues: { summary },
      ...(raiseOnBehalfOf ? { raiseOnBehalfOf } : {}),
    }),
  });
}

async function linkIssues(inwardKey, outwardKey) {
  return api('/rest/api/3/issueLink', {
    method: 'POST',
    body: JSON.stringify({
      type: { name: 'Relates' },
      inwardIssue: { key: inwardKey },
      outwardIssue: { key: outwardKey },
    }),
  });
}

async function main() {
  console.log(`Seeding Opscalate demo data on ${SITE}...`);

  const serviceDeskId = await getServiceDeskId(JSM_KEY);
  const requestTypeId = await getRequestTypeId(serviceDeskId);
  console.log(`Service Desk ID: ${serviceDeskId}, Request Type ID: ${requestTypeId}`);

  // 1. Create 3 organizations
  const orgNames = ['Acme Standard', 'Globex Premium', 'Initech Enterprise'];
  for (const name of orgNames) {
    try {
      const org = await createOrg(name);
      await api(`/rest/servicedeskapi/servicedesk/${serviceDeskId}/organization`, {
        method: 'POST',
        body: JSON.stringify({ organizationId: org.id }),
      });
      console.log(`Created & attached org: ${name} (${org.id})`);
    } catch (err) {
      console.warn(`Org "${name}" skipped: ${err.message}`);
    }
  }

  // 2. Create 8 demo customers
  const customers = [
    { name: 'Alice Standard', email: 'alice.std@example.com' },
    { name: 'Bob Enterprise', email: 'bob.ent@example.com' },
    { name: 'Carol Enterprise', email: 'carol.ent@example.com' },
    { name: 'Dave Enterprise', email: 'dave.ent@example.com' },
    { name: 'Eve Enterprise', email: 'eve.ent@example.com' },
    { name: 'Frank Enterprise', email: 'frank.ent@example.com' },
    { name: 'Grace Enterprise', email: 'grace.ent@example.com' },
    { name: 'Heidi Premium', email: 'heidi.prem@example.com' },
  ];

  for (const c of customers) {
    try {
      await createCustomer(c.name, c.email);
      console.log(`Created customer: ${c.email}`);
    } catch (err) {
      console.warn(`Customer "${c.email}" skipped: ${err.message}`);
    }
  }

  // 3. Create 3 contrasting Jira Bugs
  const bugA = await createJiraBug('Bug A: Minor UI alignment issue on settings');
  const bugB = await createJiraBug('Bug B: Checkout fails for SSO enterprise users');
  const bugC = await createJiraBug('Bug C: Webhook delivery timeout');
  console.log(`Created Bugs: ${bugA.key}, ${bugB.key}, ${bugC.key}`);

  // 4. Create & link JSM requests
  const linkPlan = [
    { bug: bugA.key, customer: 'alice.std@example.com', summary: 'Settings button slightly misaligned' },
    { bug: bugB.key, customer: 'bob.ent@example.com', summary: 'SSO checkout error #1' },
    { bug: bugB.key, customer: 'carol.ent@example.com', summary: 'SSO checkout error #2' },
    { bug: bugB.key, customer: 'dave.ent@example.com', summary: 'SSO checkout error #3' },
    { bug: bugB.key, customer: 'eve.ent@example.com', summary: 'SSO checkout error #4' },
    { bug: bugB.key, customer: 'frank.ent@example.com', summary: 'SSO checkout error #5' },
    { bug: bugB.key, customer: 'grace.ent@example.com', summary: 'SSO checkout error #6' },
    { bug: bugC.key, customer: 'heidi.prem@example.com', summary: 'Webhook timeout #1' },
    { bug: bugC.key, customer: 'alice.std@example.com', summary: 'Webhook timeout #2' },
  ];

  for (const item of linkPlan) {
    const req = await createJsmRequest(serviceDeskId, requestTypeId, item.summary, item.customer);
    await linkIssues(req.issueKey, item.bug);
    console.log(`Linked ${req.issueKey} -> ${item.bug}`);
  }

  console.log('Seed complete! Map "Initech Enterprise" -> Enterprise in Opscalate-suii Settings.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
