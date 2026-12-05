// Test-only preload: an in-memory Jira behind `fetch`, saved to FAKE_JIRA_STATE on exit
// so a second run of the seed script sees what the first one created.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const file = process.env.FAKE_JIRA_STATE;
const state = existsSync(file)
  ? JSON.parse(readFileSync(file, 'utf8'))
  : { orgs: [], customers: [], issues: [], links: [] };
process.on('exit', () => writeFileSync(file, JSON.stringify(state)));

function createIssue(project, summary) {
  const key = `${project}-${state.issues.length + 1}`;
  state.issues.push({ key, project, summary });
  return key;
}

function handle(method, url, body) {
  const { pathname: path, searchParams } = url;
  if (path === '/rest/servicedeskapi/servicedesk') return [200, { values: [{ id: '1', projectKey: 'SUP' }] }];
  if (path.endsWith('/requesttype')) return [200, { values: [{ id: '1' }] }];
  if (path === '/rest/servicedeskapi/organization') {
    if (method === 'GET') return [200, { values: state.orgs, isLastPage: true }];
    const org = { id: String(state.orgs.length + 1), name: body.name };
    state.orgs.push(org);
    return [201, org];
  }
  if (path === '/rest/servicedeskapi/customer') {
    if (state.customers.some((c) => c.emailAddress === body.email)) return [400, {}];
    const customer = { accountId: `a${state.customers.length}`, emailAddress: body.email };
    state.customers.push(customer);
    return [201, customer];
  }
  if (path === '/rest/api/3/user/search') {
    return [200, state.customers.filter((c) => c.emailAddress === searchParams.get('query'))];
  }
  if (path === '/rest/api/3/search/jql') {
    const project = searchParams.get('jql').match(/project = "(\w+)"/)[1];
    const issues = state.issues.filter((i) => i.project === project);
    return [200, { issues: issues.map((i) => ({ key: i.key, fields: { summary: i.summary } })) }];
  }
  if (path === '/rest/api/3/issue') return [201, { key: createIssue(body.fields.project.key, body.fields.summary) }];
  if (path === '/rest/servicedeskapi/request') {
    if (!body.raiseOnBehalfOf?.startsWith('a')) return [400, {}];
    return [201, { issueKey: createIssue('SUP', body.requestFieldValues.summary) }];
  }
  if (path === '/rest/api/3/issueLink') {
    const link = `${body.inwardIssue.key}>${body.outwardIssue.key}`;
    // Assumed Jira behaviour: linking the same pair again adds nothing.
    if (!state.links.includes(link)) state.links.push(link);
    return [201, {}];
  }
  return [200, {}]; // attaching organizations and their users
}

globalThis.fetch = async (input, options = {}) => {
  const body = options.body ? JSON.parse(options.body) : undefined;
  const [status, json] = handle(options.method || 'GET', new URL(input), body);
  return { status, ok: status < 300, text: async () => JSON.stringify(json) };
};
