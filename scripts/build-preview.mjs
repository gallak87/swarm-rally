import { copyFile, lstat, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { liveDemoSwarms, runLiveDemoTask } from '../demo/live-seeds.mjs';
import { runDemoTask } from '../demo/reproduce.mjs';
import { demoSwarm } from '../demo/seed.mjs';
import { openStore, users } from '../lib/store.mjs';
import { validateCatalog } from '../public/swarm-catalog.js';
import { syncGitHubIssues } from './sync-github-issues.mjs';

const publicFiles = ['app.js', 'pilot.js', 'swarm-catalog.js', 'timeline.js', 'styles.css', 'rally.svg'];
const demoFiles = [
  'DEMO.md', 'live-seeds.mjs', 'reproduce.mjs', 'synthetic-mortality.json',
  'sample-flow.svg', 'sample-sites.svg', 'sample-trends.svg', 'figure-2-values.v1.json',
];
const output = new URL('../dist/preview/', import.meta.url);
const demoOutput = new URL('demo/', output);

async function checkOutputDirectory(directory, files, directories = []) {
  const path = resolve(fileURLToPath(directory));
  const info = await lstat(path).catch(error => {
    if (error.code !== 'ENOENT') throw error;
  });
  if (!info) return;
  if (!info.isDirectory()) throw new Error(`Preview output must be a directory: ${path}`);

  const entries = await readdir(path, { withFileTypes: true });
  const unexpected = entries.find(entry => {
    return !(entry.isFile() && files.includes(entry.name)) &&
      !(entry.isDirectory() && directories.includes(entry.name));
  });
  if (unexpected) throw new Error(`Unexpected file in preview output: ${path}/${unexpected.name}`);
}

function buildFrames() {
  const store = openStore(':memory:', [demoSwarm, ...liveDemoSwarms]);

  try {
    function contribute(taskId, user, agent) {
      const { token } = store.invite(taskId, user, { agent, budget: '15 minutes' });
      store.claim(token);
      return token;
    }

    function accept({ submissionId }, user) {
      store.review(submissionId, user, {
        decision: 'accepted',
        note: 'Verified the result against the bundled sample.',
      });
    }

    store.vote(demoSwarm.id, users.jules, true);
    store.vote('sample-life', users.jules, true);
    store.vote('sample-search-verification', users.maya, true);

    const previousTask = 'sample-search-satisfying';
    const previous = contribute(previousTask, users.maya, 'Sample verifier');
    accept(store.submit(previous, runLiveDemoTask(previousTask)), users.jules);

    const frames = [];
    const capture = () => frames.push(store.state(users.jules));
    capture();

    const trendTask = 'figure-2-trends';
    const lifeTask = 'sample-life-blinker';
    const trend = contribute(trendTask, users.jules, 'Sample figures agent');
    capture();
    const life = contribute(lifeTask, users.jules, 'Sample Life agent');
    capture();
    const trendResult = store.submit(trend, runDemoTask(trendTask));
    capture();
    const lifeResult = store.submit(life, runLiveDemoTask(lifeTask));
    capture();
    accept(trendResult, users.maya);
    capture();
    accept(lifeResult, users.maya);
    capture();
    return frames;
  } finally {
    store.close();
  }
}

const index = await readFile(new URL('../public/index.html', import.meta.url), 'utf8');
const marker = 'data-mode="workspace"';
if (!index.includes(marker)) throw new Error('Preview mode marker is missing from public/index.html.');
const previewIndex = index.replace(marker, 'data-mode="preview"');

validateCatalog();
await checkOutputDirectory(output, ['index.html', 'preview.json', '.nojekyll', ...publicFiles], ['demo']);
await checkOutputDirectory(demoOutput, demoFiles);
const frames = buildFrames();
const issueStatuses = process.env.RALLY_SYNC_GITHUB === '1'
  ? await syncGitHubIssues({ token: process.env.GITHUB_TOKEN, ownRepository: process.env.GITHUB_REPOSITORY })
  : {};
await mkdir(demoOutput, { recursive: true });
await Promise.all([
  writeFile(new URL('index.html', output), previewIndex),
  writeFile(new URL('preview.json', output), JSON.stringify({ frames, issueStatuses })),
  writeFile(new URL('.nojekyll', output), ''),
  ...publicFiles.map(file => copyFile(new URL(`../public/${file}`, import.meta.url), new URL(file, output))),
  ...demoFiles.map(file => copyFile(new URL(`../demo/${file}`, import.meta.url), new URL(file, demoOutput))),
]);
console.log(`Built a static preview with ${frames.length} sample frames at ${fileURLToPath(output)}`);
