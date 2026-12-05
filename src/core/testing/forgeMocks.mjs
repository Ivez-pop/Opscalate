// Test-only. Replaces the Forge runtime packages with in-memory stubs, so backend
// code can run under node:test. Import this first, then load that code with `await import()`.
// Needs Node 22.15 or later for module.registerHooks.
import { registerHooks } from 'node:module';

export const forge = { store: new Map(), requestJira: null };
globalThis.__forge = forge;

const stubs = {
  '@forge/api': `
    export const route = (parts, ...values) =>
      parts.reduce((out, part, i) => out + encodeURIComponent(values[i - 1]) + part);
    export default { asUser: () => ({ requestJira: (path) => globalThis.__forge.requestJira(path) }) };
  `,
  '@forge/kvs': `
    export const kvs = {
      get: async (key) => globalThis.__forge.store.get(key),
      set: async (key, value) => { globalThis.__forge.store.set(key, value); },
    };
  `,
  '@forge/resolver': `
    export default class Resolver {
      definitions = {};
      define(name, fn) { this.definitions[name] = fn; }
      getDefinitions() { return this.definitions; }
    }
  `,
};

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (!(specifier in stubs)) return nextResolve(specifier, context);
    const url = `data:text/javascript,${encodeURIComponent(stubs[specifier])}`;
    return { url, shortCircuit: true };
  },
});

export const response = (status, body) => ({
  status,
  ok: status >= 200 && status < 300,
  json: async () => body,
});

const ORG_TYPE = 'com.atlassian.servicedesk:sd-customer-organizations';

/**
 * Fakes the Jira calls made by computeEscalation.
 * @param {string[]} linkedKeys issue keys linked to the bug, in link order
 * @param {Record<string, object>} requests JSM requests by key; other keys are plain issues.
 *   For a hidden one set requestStatus, and projectType or projectStatus.
 * @returns {string[]} every path requested, filled in as calls happen
 */
export function fakeSite(linkedKeys, requests) {
  const calls = [];
  forge.requestJira = async (path) => {
    calls.push(path);
    if (path.endsWith('?fields=issuelinks')) {
      const issuelinks = linkedKeys.map((key) => ({ inwardIssue: { key } }));
      return response(200, { fields: { issuelinks } });
    }
    const [, key, rest] = path.match(/\/(?:request|issue)\/([^/?]+)(.*)$/);
    const request = requests[key];
    if (rest === '?fields=project') {
      const projectTypeKey = request ? request.projectType ?? 'service_desk' : 'software';
      return response(request?.projectStatus ?? 200, { fields: { project: { projectTypeKey } } });
    }
    if (!request) return response(404);
    if (request.requestStatus && path.includes('/request/') && !path.endsWith('/sla')) {
      return response(request.requestStatus);
    }
    if (path.endsWith('/sla')) {
      return response(request.slaStatus ?? 200, { values: request.sla ?? [] });
    }
    if (rest.startsWith('?expand')) {
      return response(200, {
        schema: { customfield_1: { custom: ORG_TYPE } },
        fields: { customfield_1: (request.orgs ?? []).map((name) => ({ name })) },
      });
    }
    return response(200, {
      reporter: { accountId: request.customer, emailAddress: request.email },
    });
  };
  return calls;
}
