// Checks the wording of the agent prompt only; whether the agent obeys it needs a live check.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const manifest = readFileSync(new URL('../../manifest.yml', import.meta.url), 'utf8');
// The text of the folded `prompt: >` block, as one line.
const prompt = manifest.split('prompt: >')[1].split('conversationStarters:')[0].replace(/\s+/g, ' ');

test('Agent prompt covers partial data and missing organizations', () => {
  for (const phrase of [
    'incomplete is above 0',
    'truncated is true',
    'slaUnavailable is above 0',
    'say that the data is partial and which part',
    'Do not mention tiers unless the output has a non-empty organizations list',
    "If organizations is empty, say 'No organization data' and do not mention tiers.",
  ]) {
    assert.ok(prompt.includes(phrase), phrase);
  }
});

test('Agent prompt explains unreadable service requests', () => {
  const sentence =
    'If the output has warning set or unreadable above 0, tell the user some linked service ' +
    'requests could not be read, likely because the viewer lacks access.';
  assert.ok(prompt.includes(sentence));
});
