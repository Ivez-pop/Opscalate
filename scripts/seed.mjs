/**
 * Demo Seed Script for Opscalate
 *
 * Usage (PowerShell):
 *   $env:JIRA_SITE="ivez.atlassian.net"
 *   $env:JIRA_EMAIL="your-email@example.com"
 *   $env:JIRA_API_TOKEN="your-api-token"
 *   $env:JSM_PROJECT_KEY="SUP"
 *   $env:JIRA_PROJECT_KEY="ENG"
 *   node scripts/seed.mjs
 *
 * --dry-run  Print the API calls a run against an empty site would make. Only JIRA_SITE
 *            is needed and nothing is sent. Lookups of existing data are not simulated.
 * After seeding, map "Initech Enterprise" to Enterprise in Opscalate Settings.
 *
 * --many     Also create one bug with 26 linked requests, to test the panel's 25 cap.
 */

const SITE = process.env.JIRA_SITE;
const EMAIL = process.env.JIRA_EMAIL;
const TOKEN = process.env.JIRA_API_TOKEN;
const JSM_KEY = process.env.JSM_PROJECT_KEY || 'SUP';
const JIRA_KEY = process.env.JIRA_PROJECT_KEY || 'ENG';

// Refuse unknown arguments: a mistyped --dry-run would otherwise write to the site.
const ARGS = process.argv.slice(2);
const unknown = ARGS.filter((arg) => !['--dry-run', '--many'].includes(arg));
if (unknown.length > 0) {
  console.error(`Error: Unknown argument: ${unknown.join(' ')}`);
  process.exit(1);
}
const DRY_RUN = ARGS.includes('--dry-run');
const MANY = ARGS.includes('--many');

// No default site: seeding writes data, so the target must be chosen explicitly.
if (!SITE) {
  console.error('Error: Set JIRA_SITE (for example your-site.atlassian.net).');
  process.exit(1);
}

// The API token is sent to this host, so accept nothing but a bare Cloud hostname.
if (!/^[a-z0-9][a-z0-9-]*\.atlassian\.net$/i.test(SITE)) {
  console.error('Error: JIRA_SITE must be <name>.atlassian.net, with no scheme or path.');
  process.exit(1);
}

if (!DRY_RUN && (!EMAIL || !TOKEN)) {
  console.error('Error: Set JIRA_EMAIL and JIRA_API_TOKEN environment variables.');
  process.exit(1);
}

const AUTH = `Basic ${Buffer.from(`${EMAIL}:${TOKEN}`).toString('base64')}`;
const BASE = `https://${SITE}`;

// Stand-in responses so a dry run can walk the whole script, as if the site were empty.
let dryRunCount = 0;
function dryRunResponse(method, path) {
  if (method === 'GET') {
    if (path === '/rest/servicedeskapi/servicedesk') {
      return { values: [{ id: 'DRY-DESK', projectKey: JSM_KEY }] };
    }
    if (path.endsWith('/requesttype')) return { values: [{ id: 'DRY-TYPE' }] };
    if (path.startsWith('/rest/api/3/search/jql')) return { issues: [] };
    return { values: [], isLastPage: true };
  }
  dryRunCount += 1;
  return {
    id: `DRY-ORG-${dryRunCount}`,
    accountId: `DRY-ACCOUNT-${dryRunCount}`,
    key: `${JIRA_KEY}-DRY${dryRunCount}`,
    issueKey: `${JSM_KEY}-DRY${dryRunCount}`,
  };
}

async function api(path, options = {}) {
  if (DRY_RUN) {
    const method = options.method || 'GET';
    console.log(`[dry-run] ${method} ${BASE}${path} ${options.body || ''}`);
    return dryRunResponse(method, path);
  }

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
    // The query string and response body are left out: they can contain personal data.
    const route = path.split('?')[0];
    throw new Error(`${options.method || 'GET'} ${route} -> HTTP ${res.status}`);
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

// Organization names must be matched across all pages, or a rerun would fail to find them.
async function findOrg(name) {
  for (let start = 0; ; ) {
    const page = await api(`/rest/servicedeskapi/organization?start=${start}&limit=50`);
    const org = page.values.find((o) => o.name === name);
    if (org || page.isLastPage || page.values.length === 0) return org;
    start += page.values.length;
  }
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

// createCustomer fails for an existing email, so a rerun has to look the account up.
async function findCustomer(displayName, email) {
  const users = await api(`/rest/api/3/user/search?query=${encodeURIComponent(email)}`);
  // The email can be hidden by privacy settings; then require the exact display name.
  return (
    users.find((u) => u.emailAddress === email) ||
    users.find((u) => !u.emailAddress && u.displayName === displayName)
  );
}

// Returns the key of an issue in the project with exactly this summary, if any.
async function findIssueKey(projectKey, summary) {
  // `~` is a word search and rejects some punctuation, so search words, then compare exactly.
  const words = summary.replace(/[^A-Za-z0-9]+/g, ' ').trim();
  const jql = `project = "${projectKey}" AND summary ~ "${words}"`;
  let nextPageToken;
  do {
    const params = new URLSearchParams({ jql, fields: 'summary', maxResults: '100' });
    if (nextPageToken) params.set('nextPageToken', nextPageToken);
    const data = await api(`/rest/api/3/search/jql?${params}`);
    // An unexpected shape throws here, rather than silently creating duplicates.
    const match = data.issues.find((issue) => issue.fields.summary === summary);
    if (match) return match.key;
    nextPageToken = data.nextPageToken;
  } while (nextPageToken);
  return null;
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

async function findOrCreateJiraBug(summary) {
  const key = await findIssueKey(JIRA_KEY, summary);
  if (key) {
    console.log(`Bug exists, skipped: ${key}`);
    return { key };
  }
  return createJiraBug(summary);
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

  // 1. Create 3 organizations (or reuse them)
  const orgNames = ['Acme Standard', 'Globex Premium', 'Initech Enterprise'];
  const orgIds = {};
  for (const name of orgNames) {
    try {
      const org = (await findOrg(name)) || (await createOrg(name));
      orgIds[name] = org.id;
      await api(`/rest/servicedeskapi/servicedesk/${serviceDeskId}/organization`, {
        method: 'POST',
        body: JSON.stringify({ organizationId: org.id }),
      });
      console.log(`Organization ready (${org.id})`);
    } catch (err) {
      console.warn(`An organization failed: ${err.message}`);
    }
  }

  // 2. Create 8 demo customers (or reuse them) and add each to its organization
  const customers = [
    { name: 'Alice Standard', email: 'alice.std@example.com', org: 'Acme Standard' },
    { name: 'Bob Enterprise', email: 'bob.ent@example.com', org: 'Initech Enterprise' },
    { name: 'Carol Enterprise', email: 'carol.ent@example.com', org: 'Initech Enterprise' },
    { name: 'Dave Enterprise', email: 'dave.ent@example.com', org: 'Initech Enterprise' },
    { name: 'Eve Enterprise', email: 'eve.ent@example.com', org: 'Initech Enterprise' },
    { name: 'Frank Enterprise', email: 'frank.ent@example.com', org: 'Initech Enterprise' },
    { name: 'Grace Enterprise', email: 'grace.ent@example.com', org: 'Initech Enterprise' },
    { name: 'Heidi Premium', email: 'heidi.prem@example.com', org: 'Globex Premium' },
  ];

  const accountIds = {};
  for (const c of customers) {
    let account;
    try {
      account = await createCustomer(c.name, c.email);
    } catch (err) {
      account = await findCustomer(c.name, c.email);
      if (!account) throw err;
    }
    if (!account.accountId) throw new Error('A customer came back without an accountId.');
    accountIds[c.email] = account.accountId;

    if (!orgIds[c.org]) throw new Error('The organization for a customer is not available.');
    await api(`/rest/servicedeskapi/organization/${orgIds[c.org]}/user`, {
      method: 'POST',
      body: JSON.stringify({ accountIds: [account.accountId] }),
    });
    console.log(`Customer ${Object.keys(accountIds).length} of ${customers.length} ready`);
  }

  // 3. Create 3 contrasting Jira Bugs
  const bugA = await findOrCreateJiraBug('Bug A: Minor UI alignment issue on settings');
  const bugB = await findOrCreateJiraBug('Bug B: Checkout fails for SSO enterprise users');
  const bugC = await findOrCreateJiraBug('Bug C: Webhook delivery timeout');
  console.log(`Bugs ready: ${bugA.key}, ${bugB.key}, ${bugC.key}`);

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

  // Over the panel's cap of 25, so only created on request.
  if (MANY) {
    const bugD = await findOrCreateJiraBug('Bug D: More linked requests than the panel limit');
    for (let i = 1; i <= 26; i++) {
      const customer = customers[i % customers.length].email;
      linkPlan.push({ bug: bugD.key, customer, summary: `Link cap request ${i}` });
    }
  }

  for (const item of linkPlan) {
    let requestKey = await findIssueKey(JSM_KEY, item.summary);
    if (requestKey) {
      console.log(`Request exists, not recreated: ${requestKey}`);
    } else {
      const req = await createJsmRequest(
        serviceDeskId,
        requestTypeId,
        item.summary,
        accountIds[item.customer]
      );
      requestKey = req.issueKey;
    }
    // Link existing requests too, in case an earlier run stopped before linking.
    await linkIssues(requestKey, item.bug);
    console.log(`Linked ${requestKey} -> ${item.bug}`);
  }

  console.log('Seed complete! Set the Enterprise tier in Opscalate Settings (see this script).');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
