import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const inputUrl = '/demo/synthetic-mortality.json';
const inputDigest = 'sha256:2bbc38032df36b7eb2e30c4b1ea80e36fc3ffba7022048f8d64b1f643a26c721';
const ageGroups = ['0–14', '15–49', '50+'];
const years = [2003, 2007, 2011, 2016];
const rowCount = ageGroups.length * years.length;

function freezeData(value) {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(freezeData);
    Object.freeze(value);
  }
  return value;
}

const figureManifest = freezeData({
  id: 'figure-2-values',
  version: '1',
  name: 'Synthetic Figure 2A table',
  claim: 'Submitted values equal the cancer share of all deaths to one decimal place for the three age groups and four years in the bundled synthetic counts.',
  inputUrl,
  inputDigest,
  artifactSchema: {
    type: 'object',
    required: ['rows'],
    additionalProperties: false,
    properties: {
      rows: {
        type: 'array',
        minItems: rowCount,
        maxItems: rowCount,
        items: {
          type: 'object',
          required: ['ageGroup', 'year', 'percent'],
          additionalProperties: false,
          properties: {
            ageGroup: { enum: ageGroups },
            year: { enum: years },
            percent: { type: 'number', minimum: 0, maximum: 100 },
          },
        },
      },
    },
  },
  exampleArtifactUrl: '/demo/figure-2-values.v1.json',
  generateCommand: 'node demo/reproduce.mjs figure-2-trends --table',
  examples: [
    { verdict: 'pass', detail: 'Exactly one correctly rounded value for each age group and year.' },
    { verdict: 'fail', detail: 'Using cancer deaths as the denominator, or omitting or repeating a row.' },
  ],
});

function readPinnedFigure() {
  try {
    const bytes = readFileSync(new URL(`..${inputUrl}`, import.meta.url));
    if (`sha256:${createHash('sha256').update(bytes).digest('hex')}` !== inputDigest) return null;
    const input = JSON.parse(bytes);
    return input.womenByAge.flatMap(({ age, allDeaths, cancerDeaths }) => input.years.map((year, i) => {
      const cancer = BigInt(cancerDeaths[i]);
      const all = BigInt(allDeaths[i]);
      // Round the exact fraction in integer tenths of a percentage point.
      const expectedPercent = Number((2000n * cancer + all) / (2n * all)) / 10;
      return { ageGroup: age, year, expectedPercent };
    }));
  } catch {
    return null;
  }
}

function hasExactKeys(record, keys) {
  return record && typeof record === 'object' && !Array.isArray(record)
    && Object.keys(record).length === keys.length && keys.every(key => Object.hasOwn(record, key));
}

function failed(id, detail) {
  return { id, verdict: 'fail', detail };
}

function verdict(verdict, summary, checks = []) {
  return { verdict, summary, checks };
}

function checkFigure(artifact) {
  const expectedFigure = readPinnedFigure();
  if (!expectedFigure) return verdict('inconclusive', 'The pinned synthetic input is unavailable.');
  if (!hasExactKeys(artifact, ['rows']) || !Array.isArray(artifact.rows)) {
    const detail = 'Provide a JSON artifact with one rows array.';
    return verdict('fail', detail, [failed('artifact', detail)]);
  }
  if (artifact.rows.length > rowCount * 2) {
    const detail = `Provide one row for each of the ${rowCount} age-group and year pairs.`;
    return verdict('fail', detail, [failed('rows', detail)]);
  }

  const checks = [];
  const byPair = new Map();
  for (const [index, row] of artifact.rows.entries()) {
    if (!hasExactKeys(row, ['ageGroup', 'year', 'percent'])
      || !ageGroups.includes(row.ageGroup) || !years.includes(row.year)
      || !Number.isFinite(row.percent) || row.percent < 0 || row.percent > 100) {
      checks.push(failed(`row-${index + 1}`, `Row ${index + 1} needs a listed age group and year, and a numeric percent from 0 to 100.`));
      continue;
    }
    const id = `${row.ageGroup}/${row.year}`;
    const matches = byPair.get(id) ?? [];
    matches.push(row.percent);
    byPair.set(id, matches);
  }

  for (const { ageGroup, year, expectedPercent } of expectedFigure) {
    const id = `${ageGroup}/${year}`;
    const label = `Age ${ageGroup}, ${year}`;
    const matches = byPair.get(id) ?? [];
    if (matches.length !== 1) {
      const detail = matches.length ? `${label} has ${matches.length} rows. Keep one.` : `${label} is missing.`;
      checks.push({ ...failed(id, detail), ageGroup, year, expectedPercent });
      continue;
    }
    const [actualPercent] = matches;
    const pass = actualPercent === expectedPercent;
    const detail = pass
      ? `${label} matches ${expectedPercent.toFixed(1)}%.`
      : `${label} reports ${actualPercent}%. Expected ${expectedPercent.toFixed(1)}%.`;
    checks.push({ id, verdict: pass ? 'pass' : 'fail', detail, ageGroup, year, expectedPercent, actualPercent });
  }

  const failedCount = checks.filter(check => check.verdict === 'fail').length;
  return failedCount
    ? verdict('fail', `${failedCount} of ${checks.length} table checks failed. See the details for each row.`, checks)
    : verdict('pass', 'Plotted values match the specified calculation on the synthetic dataset.', checks);
}

const verifiers = [{ manifest: figureManifest, verify: checkFigure }];
export const verifierRegistry = Object.freeze(verifiers.map(verifier => verifier.manifest));

function findVerifier(id, version) {
  return verifiers.find(({ manifest }) => manifest.id === id && manifest.version === version);
}

export function getVerifier(id, version) {
  return findVerifier(id, version)?.manifest ?? null;
}

export function verifyEvidence(pin, artifact) {
  const verifier = findVerifier(pin?.id, pin?.version);
  if (!verifier) return verdict('inconclusive', 'The pinned verifier version is unavailable.');
  if (verifier.manifest.inputDigest !== pin.inputDigest) {
    return verdict('inconclusive', 'The pinned input digest does not match this verifier version.');
  }
  return verifier.verify(artifact);
}
