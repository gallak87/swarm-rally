export const pilotTasks = [
  {
    number: 1,
    minutes: 10,
    title: 'Check the preview’s keyboard-only task path',
    summary: 'Use the keyboard to reach a task from the preview, find its success criteria, and open its evidence.',
    evidence: 'Report your browser, OS, key sequence, and any missing or misplaced focus.',
  },
  {
    number: 2,
    minutes: 10,
    title: 'Verify the three bundled evidence figures reproduce',
    summary: 'Regenerate the three SVGs with Node 22 and compare them with the bundled figures.',
    evidence: 'Share the commands, figure comparisons, and one calculation from the synthetic counts.',
  },
  {
    number: 3,
    minutes: 15,
    title: 'Test recovery after a creator requests changes',
    summary: 'Run a local handoff, request a revision, and check that a contributor can claim the reopened task.',
    evidence: 'Show the review note, successful revised submission, and one point after acceptance.',
  },
];

// Add results after a maintainer accepts the evidence on GitHub.
export const pilotResults = [];
