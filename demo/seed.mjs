import { runDemoTask } from './reproduce.mjs';

export const demoSwarm = {
  id: 'cancer-figures',
  title: 'Reproduce cancer mortality figures',
  idea: 'Can independent contributors rebuild figures from an open-access cancer mortality study, one small task at a time?',
  goal: 'Recreate the calculation behind one panel at a time from Zafra-Tanaka et al.’s study of cancer mortality in Peru. This local demo uses synthetic counts to practice the workflow before attempting the published results.',
  inputs: 'Open-access paper at https://doi.org/10.1371/journal.pone.0228867\nSample files and rerun steps in /demo/DEMO.md\nThe bundled counts are synthetic. The paper’s registry data is available by request.',
  criteria: 'Label the sample data, give a rerun command, and show the denominators or checks behind the numbers. Report any discrepancy with enough evidence for a reviewer to verify it.',
  status: 'active',
  createdBy: 'maya',
  createdAt: '2026-11-24T19:00:00.000Z',
  tasks: [
    {
      id: 'figure-2-trends',
      title: 'Rebuild the mortality trend panel',
      description: 'Use the sample counts to calculate the share of deaths attributed to cancer for three age groups of women at four years. This is a small version of Figure 2A.',
      criteria: 'Show one labeled series per age group (0–14, 15–49, 50+). Divide by all deaths in the same age group and year. Include the plotted values and a rerun command.',
    },
    {
      id: 'figure-3-sites',
      title: 'Compare cancer-site shares',
      description: 'Rebuild one slice of Figure 3C from synthetic data. Rank the three leading cancer sites among women aged 50+ in the 2016 sample.',
      criteria: 'Show three sites in descending order, with one decimal place. Divide by all cancer deaths, including Other. Cite the sample and include a rerun command.',
    },
    {
      id: 'figure-1-flow',
      title: 'Check the inclusion flow',
      description: 'Use the Figure 1 inclusion flow as a guide to trace the synthetic all-deaths count to cancer deaths and included categories.',
      criteria: 'Reconcile included and excluded cancer deaths with the sample cancer total, and include a rerun command.',
    },
  ],
  example: { taskId: 'figure-1-flow', ...runDemoTask('figure-1-flow') },
};
