import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const exec = promisify(execFile);
const root = fileURLToPath(new URL('..', import.meta.url));
const npmCli = process.env.npm_execpath;
if (!npmCli) throw new Error('Run this check with npm run test:package.');
const temp = await mkdtemp(join(tmpdir(), 'swarm-rally-package-'));
const npm = (args, cwd) => exec(process.execPath, [npmCli, ...args], { cwd, timeout: 45000 });

try {
  const { stdout } = await npm(['pack', '--json', '--pack-destination', temp], root);
  const [packed] = JSON.parse(stdout);
  const archivePaths = packed.files.map(file => file.path);
  assert(archivePaths.includes('client/index.mjs'));
  assert(archivePaths.includes('client/index.d.mts'));
  assert(archivePaths.includes('scripts/rally-agent.mjs'));
  assert(archivePaths.includes('scripts/rally-mcp.mjs'));
  await writeFile(join(temp, 'package.json'), '{"name":"local-client-smoke","private":true}\n');
  await npm(['install', '--ignore-scripts', '--prefer-offline', '--no-audit', '--no-fund', join(temp, packed.filename)], temp);

  for (const [command, label] of [['rally-agent', 'RALLY_TASK_TOKEN'], ['rally-mcp', 'stdio']]) {
    const { stdout } = await npm(['exec', '--offline', '--', command, '--help'], temp);
    assert(stdout.includes(label), command + ' help did not load');
  }
  const consumer = join(temp, 'consumer.mts');
  await writeFile(consumer, `import { createRallyClient, type TaskStatus } from '@swarmrally/client';
const status: TaskStatus = 'open';
const client = createRallyClient();
if (client.origin !== 'http://127.0.0.1:4173' || status !== 'open') throw new Error('Unexpected SDK defaults');
`);
  await exec(process.execPath, [join(root, 'node_modules/typescript/bin/tsc'), '--strict', '--outDir', 'compiled',
    '--module', 'nodenext', '--target', 'es2022', consumer], { cwd: temp, timeout: 15000 });
  await exec(process.execPath, [join(temp, 'compiled/consumer.mjs')], { cwd: temp, timeout: 10000 });
  console.log('Packed client installs in a clean project with both binaries and TypeScript declarations.');
} finally {
  await rm(temp, { recursive: true, force: true });
}
