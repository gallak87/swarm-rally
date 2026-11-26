import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { copyFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { getVerifier, verifierRegistry, verifyEvidence } from '../lib/verifiers.mjs';

const manifest = verifierRegistry[0];
const pin = { id: manifest.id, version: manifest.version, inputDigest: manifest.inputDigest };
const example = JSON.parse(readFileSync(new URL(`..${manifest.exampleArtifactUrl}`, import.meta.url), 'utf8'));
const generator = fileURLToPath(new URL('../demo/reproduce.mjs', import.meta.url));

test('the verifier manifest pins the supplied counts and versioned evidence schema', () => {
  const input = readFileSync(new URL(`..${manifest.inputUrl}`, import.meta.url));
  assert.equal(manifest.inputDigest, `sha256:${createHash('sha256').update(input).digest('hex')}`);
  assert.equal(getVerifier('figure-2-values', '1'), manifest);
  assert.equal(getVerifier('figure-2-values', '2'), null);
  assert.ok(Object.isFrozen(manifest.artifactSchema.properties.rows.items.properties.ageGroup.enum));
  assert.match(manifest.claim, /synthetic counts/);
});

test('the exact synthetic table passes with a separate, ordered check for every pair', () => {
  const result = verifyEvidence(pin, { rows: [...example.rows].reverse() });
  assert.equal(result.verdict, 'pass');
  assert.match(result.summary, /synthetic dataset/);
  assert.equal(result.checks.length, 12);
  assert.ok(result.checks.every(check => check.verdict === 'pass'));
  const check = result.checks.find(check => check.id === '15–49/2016');
  assert.equal(check.expectedPercent, 25);
  assert.equal(check.actualPercent, 25);

  const generated = execFileSync(process.execPath, [generator, 'figure-2-trends', '--table'], { encoding: 'utf8' });
  assert.deepEqual(JSON.parse(generated), example);
});

test('the table generator reports mistyped flags instead of returning a different artifact', () => {
  for (const flags of [['--tabl'], ['--table', '--svg']]) {
    const result = spawnSync(process.execPath, [generator, 'figure-2-trends', ...flags], { encoding: 'utf8' });
    assert.equal(result.status, 1);
    assert.equal(result.stdout, '');
    assert.match(result.stderr, /Usage:/);
  }
});

test('a plausible wrong denominator fails the specific value without invalidating unrelated rows', () => {
  const artifact = structuredClone(example);
  const row = artifact.rows.find(row => row.ageGroup === '15–49' && row.year === 2016);
  row.percent = 6.3; // 25 divided by all 400 deaths across age groups instead of the 100 in the row.
  const result = verifyEvidence(pin, artifact);
  assert.equal(result.verdict, 'fail');
  const failures = result.checks.filter(check => check.verdict === 'fail');
  assert.equal(failures.length, 1);
  assert.equal(failures[0].id, '15–49/2016');
  assert.equal(failures[0].expectedPercent, 25);
  assert.equal(failures[0].actualPercent, 6.3);
});

test('a fixed row count alone cannot disguise missing, duplicate, or mislabeled rows', () => {
  const artifact = structuredClone(example);
  artifact.rows[0] = { ...artifact.rows[1] };
  artifact.rows[2].year = 2023;
  const result = verifyEvidence(pin, artifact);
  assert.equal(result.verdict, 'fail');
  const failures = new Map(result.checks.filter(check => check.verdict === 'fail').map(check => [check.id, check.detail]));
  assert.match(failures.get('0–14/2003'), /missing/);
  assert.match(failures.get('0–14/2007'), /2 rows/);
  assert.match(failures.get('0–14/2011'), /missing/);
  assert.match(failures.get('row-3'), /listed age group and year/);
});

test('the verifier rejects textual percentages, additional fields, and oversized artifacts', () => {
  assert.equal(verifyEvidence(pin, null).verdict, 'fail');
  assert.equal(verifyEvidence(pin, { ...example, claimedVerdict: 'pass' }).verdict, 'fail');
  const artifact = structuredClone(example);
  artifact.rows[0].percent = '8';
  assert.match(verifyEvidence(pin, artifact).checks.find(check => check.id === 'row-1').detail, /numeric percent/);
  assert.equal(verifyEvidence(pin, { rows: Array(25).fill(example.rows[0]) }).checks[0].id, 'rows');
});

test('a missing verifier version or changed input pin yields an inconclusive receipt', () => {
  for (const wrongPin of [{ ...pin, version: '2' }, { ...pin, inputDigest: 'sha256:different' }]) {
    const result = verifyEvidence(wrongPin, example);
    assert.equal(result.verdict, 'inconclusive');
    assert.deepEqual(result.checks, []);
  }
});

test('modified pinned counts make a verifier inconclusive instead of changing the expected result', async t => {
  const checkout = await mkdtemp(join(tmpdir(), 'rally-verifier-'));
  t.after(() => rm(checkout, { recursive: true, force: true }));
  await Promise.all([mkdir(join(checkout, 'lib')), mkdir(join(checkout, 'demo'))]);
  const verifierCopy = join(checkout, 'lib', 'verifiers.mjs');
  const source = new URL(`..${manifest.inputUrl}`, import.meta.url);
  const fixtureCopy = join(checkout, 'demo', 'synthetic-mortality.json');
  await Promise.all([
    copyFile(new URL('../lib/verifiers.mjs', import.meta.url), verifierCopy),
    copyFile(source, fixtureCopy),
  ]);

  const modified = await import(pathToFileURL(verifierCopy));
  assert.equal(modified.verifyEvidence(pin, example).verdict, 'pass');
  const input = JSON.parse(readFileSync(source, 'utf8'));
  input.womenByAge[0].cancerDeaths[0] += 1;
  await writeFile(fixtureCopy, JSON.stringify(input));
  const result = modified.verifyEvidence(pin, example);
  assert.equal(result.verdict, 'inconclusive');
  assert.match(result.summary, /pinned synthetic input is unavailable/);
});
