import { copyFile, lstat, mkdir, readdir, readFile, rmdir, unlink, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildFeed, readGitHubFeed } from '../public/github-feed.js';
import { validateCatalog } from '../public/swarm-catalog.js';

const publicFiles = ['app.js', 'github-feed.js', 'pilot.js', 'swarm-catalog.js', 'task-brief.js', 'timeline.js', 'styles.css', 'rally.svg'];
const retiredDemoFiles = [
  'DEMO.md', 'live-seeds.mjs', 'reproduce.mjs', 'synthetic-mortality.json',
  'sample-flow.svg', 'sample-sites.svg', 'sample-trends.svg', 'figure-2-values.v1.json',
];
const retiredRootFiles = ['preview.json'];
const output = new URL('../dist/preview/', import.meta.url);
const demoOutput = new URL('demo/', output);

function ignoreMissing(error) {
  if (error.code !== 'ENOENT') throw error;
}

async function checkDirectory(directory) {
  const path = resolve(fileURLToPath(directory));
  const info = await lstat(path).catch(ignoreMissing);
  if (info && !info.isDirectory()) throw new Error(`Preview output must be a directory: ${path}`);
  return info ? path : null;
}

async function checkOutputDirectory(directory, files, directories = []) {
  const path = await checkDirectory(directory);
  if (!path) return;
  const entries = await readdir(path, { withFileTypes: true });
  const unexpected = entries.find(entry => {
    return !(entry.isFile() && files.includes(entry.name)) &&
      !(entry.isDirectory() && directories.includes(entry.name));
  });
  if (unexpected) throw new Error(`Unexpected file in preview output: ${path}/${unexpected.name}`);
}

const index = await readFile(new URL('../public/index.html', import.meta.url), 'utf8');
const marker = 'data-mode="workspace"';
if (!index.includes(marker)) throw new Error('Preview mode marker is missing from public/index.html.');
const previewIndex = index.replace(marker, 'data-mode="preview"');

validateCatalog();
await checkDirectory(new URL('../', output));
await checkOutputDirectory(output, ['index.html', 'feed.json', '.nojekyll', ...publicFiles, ...retiredRootFiles], ['demo']);
await checkOutputDirectory(demoOutput, retiredDemoFiles);
await Promise.all([
  ...retiredRootFiles.map(file => unlink(new URL(file, output)).catch(ignoreMissing)),
  ...retiredDemoFiles.map(file => unlink(new URL(file, demoOutput)).catch(ignoreMissing)),
]);
await rmdir(demoOutput).catch(ignoreMissing);
const feed = process.env.RALLY_SYNC_GITHUB === '1'
  ? await readGitHubFeed({ token: process.env.GITHUB_TOKEN, ownRepository: process.env.GITHUB_REPOSITORY })
  : buildFeed();
await mkdir(output, { recursive: true });
await Promise.all([
  writeFile(new URL('index.html', output), previewIndex),
  writeFile(new URL('feed.json', output), JSON.stringify(feed)),
  writeFile(new URL('.nojekyll', output), ''),
  ...publicFiles.map(file => copyFile(new URL(`../public/${file}`, import.meta.url), new URL(file, output))),
]);
console.log(`Built the ${feed.repo} task feed at ${fileURLToPath(output)} (${feed.checkedCount}/${feed.tasks.length} issues checked)`);
