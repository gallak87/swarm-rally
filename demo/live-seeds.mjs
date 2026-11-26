import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const liveDemoSwarms = [
  {
    id: 'sample-life',
    title: 'Make a tiny atlas of Life patterns',
    idea: 'Start from a few cells and see which patterns stay put, oscillate, or travel.',
    goal: 'Confirm three cellular automata patterns with a deterministic simulator and include the coordinates needed to rerun each check.',
    inputs: 'Synthetic coordinate fixtures in /demo/live-seeds.mjs. Each generation uses the same eight-neighbor rule on an unbounded grid.',
    criteria: 'Report the starting coordinates, the number of generations, the measured final coordinates, and a rerun command.',
    status: 'active',
    createdBy: 'maya',
    createdAt: '2026-11-25T20:00:00.000Z',
    tasks: [
      {
        id: 'sample-life-block', title: 'Check a still-life block',
        description: 'Advance a two-by-two block through four generations and compare its occupied cells with the starting grid.',
        criteria: 'The same four coordinates are occupied at generations zero and four. Include both coordinate lists.',
      },
      {
        id: 'sample-life-blinker', title: 'Measure the blinker period',
        description: 'Advance a line of three cells through two generations.',
        criteria: 'Show the changed coordinates after generation one and the original coordinates after generation two.',
      },
      {
        id: 'sample-life-glider', title: 'Measure a glider step',
        description: 'Track a five-cell glider for four generations.',
        criteria: 'The original five-cell shape reappears translated by one column and one row.',
      },
    ],
  },
  {
    id: 'sample-search-verification',
    title: 'Explore P vs NP with tiny examples',
    idea: 'Use small Boolean problems to compare searching for a solution with checking a candidate.',
    goal: 'Build reproducible examples that make the difference between solving and verifying visible.',
    inputs: 'Synthetic Boolean clauses in /demo/live-seeds.mjs. Positive numbers mean true variables and negative numbers mean their negations.',
    criteria: 'Report the exact toy input and result. Keep conclusions specific to the fixture and algorithm.',
    status: 'active',
    createdBy: 'jules',
    createdAt: '2026-11-25T19:45:00.000Z',
    tasks: [
      {
        id: 'sample-search-satisfying', title: 'Find a satisfying assignment',
        description: 'Enumerate the assignments for a three-variable formula and count how many satisfy all clauses.',
        criteria: 'Check all eight assignments and report a concrete satisfying assignment and the number found.',
      },
      {
        id: 'sample-search-verifier', title: 'Check two proposed assignments',
        description: 'Pass two candidates through the verifier for the same toy formula.',
        criteria: 'Show one accepted and one rejected candidate with the formula used for both checks.',
      },
      {
        id: 'sample-search-growth', title: 'Count how the toy search grows',
        description: 'Count candidate assignments at three input sizes and compare them with one candidate check.',
        criteria: 'Include the sizes, enumerated counts, and number of checks for a supplied candidate.',
      },
    ],
  },
  {
    id: 'sample-release-watch',
    title: 'Build a PC release watch',
    idea: 'Turn messy announcement snippets into a dated release watch with an evidence trail.',
    goal: 'Separate a publisher statement from rumors and identify open questions for a fictional game.',
    inputs: 'Invented publisher and community posts for Signal Arcade in /demo/live-seeds.mjs. All names, dates, and announcements are demo fixtures.',
    criteria: 'Use only the synthetic feed. Give a rerun command and cite the relevant fixture record IDs.',
    status: 'active',
    createdBy: 'maya',
    createdAt: '2026-11-25T19:30:00.000Z',
    tasks: [
      {
        id: 'sample-release-filter', title: 'Separate statements from rumors',
        description: 'Filter out records that did not come from the fictional publisher.',
        criteria: 'Report the publisher record IDs and how many community records were excluded.',
      },
      {
        id: 'sample-release-dedupe', title: 'Deduplicate the release timeline',
        description: 'Collapse publisher records with the same date and statement, then sort the remaining records by date.',
        criteria: 'List the remaining IDs in chronological order and report how many duplicates were removed.',
      },
      {
        id: 'sample-release-gaps', title: 'List what the publisher never dated',
        description: 'Check whether the fictional publisher records specify a PC release date.',
        criteria: 'Include a count of confirmed PC release dates and mark the date as an open question when no records supply one.',
      },
    ],
  },
];

function cellKey(x, y) {
  return `${x},${y}`;
}

function generation(cells) {
  const neighbors = new Map();
  for (const cell of cells) {
    const [x, y] = cell.split(',').map(Number);
    for (const dx of [-1, 0, 1]) {
      for (const dy of [-1, 0, 1]) {
        if (dx === 0 && dy === 0) continue;
        const key = cellKey(x + dx, y + dy);
        neighbors.set(key, (neighbors.get(key) ?? 0) + 1);
      }
    }
  }
  return new Set([...neighbors].filter(([key, count]) => count === 3 || (count === 2 && cells.has(key))).map(([key]) => key));
}

function describeCells(cells) {
  return [...cells].sort().map(cell => `(${cell})`).join(' ');
}

function checkLife(coords, steps, check, summary) {
  const start = new Set(coords.map(([x, y]) => cellKey(x, y)));
  const first = generation(start);
  let end = first;
  for (let step = 1; step < steps; step++) end = generation(end);
  if (!check(start, first, end)) throw new Error('Life fixture did not match the expected pattern.');
  return [summary, `Generation 0: ${describeCells(start)}\nGeneration 1: ${describeCells(first)}\nGeneration ${steps}: ${describeCells(end)}`];
}

const clauses = [[1, 2], [-1, 3], [-2, -3]];

function verify(values) {
  return clauses.every(clause => clause.some(literal => values[Math.abs(literal) - 1] === (literal > 0)));
}

function* enumerate(size) {
  for (let mask = 0; mask < 2 ** size; mask++) {
    yield Array.from({ length: size }, (_, bit) => Boolean(mask & (1 << bit)));
  }
}

const posts = [
  { id: 'watch-1', source: 'community', date: '2030-04-08', pcReleaseDate: '2030-06-10', message: 'A June PC date is circulating.' },
  { id: 'watch-2', source: 'publisher', date: '2030-04-03', pcReleaseDate: null, message: 'PC release date to be shared later.' },
  { id: 'watch-3', source: 'publisher', date: '2030-03-27', pcReleaseDate: null, message: 'PC system requirements announced.' },
  { id: 'watch-4', source: 'publisher', date: '2030-04-03', pcReleaseDate: null, message: 'PC release date to be shared later.' },
  { id: 'watch-5', source: 'community', date: '2030-04-09', pcReleaseDate: '2030-08-16', message: 'A second possible PC date is circulating.' },
];

const publisherPosts = posts.filter(post => post.source === 'publisher');

const checks = {
  'sample-life-block': () => checkLife([[0, 0], [0, 1], [1, 0], [1, 1]], 4,
    (start, _, end) => describeCells(start) === describeCells(end), 'All four block cells stayed occupied through four generations.'),
  'sample-life-blinker': () => checkLife([[0, 1], [1, 1], [2, 1]], 2,
    (start, first, end) => describeCells(start) !== describeCells(first) && describeCells(start) === describeCells(end),
    'The three-cell blinker changed at generation one and returned at generation two.'),
  'sample-life-glider': () => {
    const coordinates = [[1, 0], [2, 1], [0, 2], [1, 2], [2, 2]];
    const translated = new Set(coordinates.map(([x, y]) => cellKey(x + 1, y + 1)));
    return checkLife(coordinates, 4, (_, __, end) => describeCells(translated) === describeCells(end),
      'The glider returned to the same shape after moving one column and one row.');
  },
  'sample-search-satisfying': () => {
    const assignments = [...enumerate(3)];
    const matches = assignments.filter(verify);
    return [`${matches.length} of ${assignments.length} assignments satisfied the toy formula.`,
      `Clauses: ${JSON.stringify(clauses)}\nFirst satisfying assignment: ${JSON.stringify(matches[0])}`];
  },
  'sample-search-verifier': () => {
    const candidates = [[true, false, true], [true, true, true]];
    return ['The first candidate passed and the second failed.',
      `Clauses: ${JSON.stringify(clauses)}\n${candidates.map(values => `${JSON.stringify(values)}: ${verify(values) ? 'accepted' : 'rejected'}`).join('\n')}`];
  },
  'sample-search-growth': () => {
    const counts = [3, 6, 9].map(size => `${size} variables: ${[...enumerate(size)].length} assignments`);
    const candidate = [true, false, true];
    return ['The fixture enumerated the full search space at three sizes. Checking one supplied assignment uses one verifier call.',
      [...counts, `One verifier call with ${JSON.stringify(candidate)}: ${verify(candidate) ? 'accepted' : 'rejected'}`].join('\n')];
  },
  'sample-release-filter': () => [`Kept ${publisherPosts.length} fictional publisher records and excluded ${posts.length - publisherPosts.length} community records.`,
    `Publisher record IDs: ${publisherPosts.map(post => post.id).join(', ')}`],
  'sample-release-dedupe': () => {
    const seen = new Set();
    const unique = publisherPosts.filter(post => {
      const key = `${post.date} ${post.message}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    }).sort((left, right) => left.date.localeCompare(right.date));
    return [`Kept ${unique.length} timeline entries and removed ${publisherPosts.length - unique.length} duplicate.`,
      unique.map(({ id, date, message }) => `${date} ${id}: ${message}`).join('\n')];
  },
  'sample-release-gaps': () => {
    const dated = publisherPosts.filter(post => post.pcReleaseDate);
    return [`Found ${dated.length} confirmed dates for the fictional PC release. The release date remains an open question.`,
      `Checked publisher records: ${publisherPosts.map(post => post.id).join(', ')}. Dates on the records are posting dates.`];
  },
};

export function runLiveDemoTask(id) {
  if (!Object.hasOwn(checks, id)) throw new Error(`No sample check for ${id}.`);
  const [summary, evidence] = checks[id]();
  return {
    summary: `Sample run. ${summary}`,
    evidence: `Fixture: /demo/live-seeds.mjs\nRerun: node demo/live-seeds.mjs ${id}\n${evidence}`,
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    console.log(JSON.stringify(runLiveDemoTask(process.argv[2]), null, 2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
