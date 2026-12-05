// Runs scripts/seed.mjs in a child process with `fetch` replaced. The child gets only
// the environment given here, so real credentials in your shell are never used.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const seed = fileURLToPath(new URL('../../scripts/seed.mjs', import.meta.url));
const FAKE_SITE = 'opscalate-test-fake.atlassian.net';

function run(preload, args, env) {
  const hook = new URL(`./testing/${preload}`, import.meta.url).href;
  return spawnSync(process.execPath, ['--import', hook, seed, ...args], { env, encoding: 'utf8' });
}
const dryRun = (...args) =>
  run('noNetwork.mjs', ['--dry-run', ...args], { JIRA_SITE: FAKE_SITE });
const matches = (text, pattern) => text.split('\n').filter((line) => pattern.test(line)).length;
const CREATE_REQUEST = /^\[dry-run\] POST \S+\/rest\/servicedeskapi\/request /;

test('--dry-run prints the calls and uses no network or credentials', () => {
  const { status, stdout, stderr } = dryRun();
  assert.equal(status, 0, stderr);
  assert.equal(matches(stdout, CREATE_REQUEST), 9);
  assert.equal(matches(stdout, /POST https:\/\/opscalate-test-fake\.atlassian\.net\/rest\/api\/3\/issueLink/), 9);
  assert.doesNotMatch(stdout + stderr, /Network call attempted|Authorization|Basic /);
});

test('Required variables and unknown arguments stop the script before any call', () => {
  const env = { JIRA_SITE: FAKE_SITE, JIRA_EMAIL: 'x', JIRA_API_TOKEN: 'x' };
  for (const missing of Object.keys(env)) {
    const partial = { ...env, [missing]: '' };
    const { status, stderr } = run('noNetwork.mjs', [], partial);
    assert.equal(status, 1, missing);
    assert.match(stderr, new RegExp(missing));
    assert.doesNotMatch(stderr, /Network call attempted/);
  }
  // A mistyped --dry-run must not turn into a real run.
  const typo = run('noNetwork.mjs', ['--dryrun'], env);
  assert.equal(typo.status, 1);
  assert.match(typo.stderr, /Unknown argument/);
  assert.doesNotMatch(typo.stderr, /Network call attempted/);
});

// Runs the real script against the fake Jira once per entry and returns what exists after each.
function seedRuns(...argLists) {
  const dir = mkdtempSync(join(tmpdir(), 'opscalate-seed-'));
  const file = join(dir, 'state.json');
  const env = {
    JIRA_SITE: FAKE_SITE,
    JIRA_EMAIL: 'x',
    JIRA_API_TOKEN: 'x',
    FAKE_JIRA_STATE: file,
  };
  try {
    return argLists.map((args) => {
      const { status, stderr } = run('fakeJira.mjs', args, env);
      assert.equal(status, 0, stderr);
      return JSON.parse(readFileSync(file, 'utf8'));
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('A rerun creates nothing new', () => {
  const [first, second] = seedRuns([], []);
  assert.deepEqual(second, first);
  assert.equal(first.orgs.length, 3);
  assert.equal(first.customers.length, 8);
  assert.equal(first.issues.length, 12); // 3 bugs and 9 requests
});

test('Only --many creates a bug with 26 linked requests, and it survives a rerun', () => {
  const perBug = ({ links }) => {
    const counts = {};
    for (const link of links) counts[link.split('>')[1]] = (counts[link.split('>')[1]] || 0) + 1;
    return Object.values(counts);
  };
  const [plain] = seedRuns([]);
  assert.ok(Math.max(...perBug(plain)) <= 25);

  const [many, again] = seedRuns(['--many'], ['--many']);
  assert.equal(Math.max(...perBug(many)), 26);
  assert.deepEqual(again, many);
  assert.equal(matches(dryRun('--many').stdout, CREATE_REQUEST), 35);
});

test('Only <name>.atlassian.net is accepted, before anything is sent', () => {
  for (const site of [
    'example.com',
    'atlassian.net',
    'x.atlassian.net.example.com',
    'x.atlassian.net@example.com',
    'example.com#.atlassian.net',
    'x.atlassian.net/path',
    'x.atlassian.net:8080',
    'https://x.atlassian.net',
    'a.b.atlassian.net',
    'x.atlassian.net\n',
  ]) {
    const env = { JIRA_SITE: site, JIRA_EMAIL: 'x', JIRA_API_TOKEN: 'x' };
    const { status, stderr } = run('noNetwork.mjs', [], env);
    assert.equal(status, 1, site);
    assert.match(stderr, /must be <name>\.atlassian\.net/);
    assert.doesNotMatch(stderr, /Network call attempted/);
  }
});
