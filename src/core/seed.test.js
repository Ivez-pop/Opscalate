// Runs scripts/seed.mjs in a child process with `fetch` replaced. The child gets only
// the environment given here, so real credentials in your shell are never used.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const seed = fileURLToPath(new URL('../../scripts/seed.mjs', import.meta.url));

function run(preload, args, env) {
  const hook = new URL(`./testing/${preload}`, import.meta.url).href;
  return spawnSync(process.execPath, ['--import', hook, seed, ...args], { env, encoding: 'utf8' });
}
const dryRun = (...args) =>
  run('noNetwork.mjs', ['--dry-run', ...args], { JIRA_SITE: 'fake.invalid' });
const matches = (text, pattern) => text.split('\n').filter((line) => pattern.test(line)).length;
const CREATE_REQUEST = /^\[dry-run\] POST \S+\/rest\/servicedeskapi\/request /;

test('--dry-run prints the calls and uses no network or credentials', () => {
  const { status, stdout, stderr } = dryRun();
  assert.equal(status, 0, stderr);
  assert.equal(matches(stdout, CREATE_REQUEST), 9);
  assert.equal(matches(stdout, /POST https:\/\/fake\.invalid\/rest\/api\/3\/issueLink/), 9);
  assert.doesNotMatch(stdout + stderr, /Network call attempted|Authorization|Basic /);
});

test('Required variables and unknown arguments stop the script before any call', () => {
  const env = { JIRA_SITE: 'fake.invalid', JIRA_EMAIL: 'x', JIRA_API_TOKEN: 'x' };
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
