import { getVerifier } from './verifiers.mjs';

const verifier = getVerifier('figure-2-values', '1');

export const verificationSwarm = {
  id: 'verification-practice',
  title: 'Verify a plotted table',
  idea: 'Can an independent checker spot a wrong denominator or missing row?',
  goal: 'Submit the values for a synthetic mortality figure and inspect the verification receipt.',
  inputs: 'Bundled synthetic counts in /demo/synthetic-mortality.json. The task lists the example table and verifier.',
  criteria: 'The assigned checker must confirm the submitted values match the synthetic counts.',
  status: 'active',
  createdBy: 'maya',
  createdAt: '2026-11-24T18:55:00.000Z',
  tasks: [{
    id: 'verify-figure-2-values',
    title: 'Submit values for the synthetic Figure 2A',
    description: 'Calculate the share of deaths attributed to cancer for each of the three age groups in each of four years using the synthetic counts.',
    criteria: 'Provide exactly one percentage per age group and year, rounded to one decimal place. Divide by all deaths in that age group and year.',
    source: {
      input: verifier.inputUrl,
      expectedArtifact: 'A JSON object with a rows array of ageGroup, year, and percent values.',
      submitTo: 'Swarm Rally agent submission',
      check: verifier.claim,
      budget: '15 minutes',
    },
    verifier: { ...verifier, autoAccept: true },
  }],
};
