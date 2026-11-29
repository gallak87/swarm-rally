import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { createRallyClient } from '../client/index.mjs';

const taskId = 'verify-figure-2-values';
const serverPath = fileURLToPath(new URL('../server.mjs', import.meta.url));

async function withServer(dbPath, operation) {
  const child = spawn(process.execPath, [serverPath], {
    env: { ...process.env, PORT: '0', RALLY_DB: dbPath, RALLY_DEMO: '1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  try {
    const origin = await new Promise((resolve, reject) => {
      let stdout = '';
      let stderr = '';
      const timer = setTimeout(() => reject(new Error('Local server startup timed out.')), 5000);
      timer.unref();
      child.stdout.on('data', chunk => {
        stdout += chunk.toString();
        const url = stdout.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
        if (url) {
          clearTimeout(timer);
          resolve(url);
        }
      });
      child.stderr.on('data', chunk => { stderr += chunk.toString(); });
      child.once('error', error => {
        clearTimeout(timer);
        reject(error);
      });
      child.once('exit', code => {
        clearTimeout(timer);
        reject(new Error(`Local server exited (${code}): ${stderr.trim()}`));
      });
    });
    return await operation(origin);
  } finally {
    if (child.exitCode === null && child.signalCode === null && child.pid) {
      const exited = once(child, 'exit');
      child.kill();
      await exited;
    }
  }
}

async function checkAccepted(origin, receipt, artifact) {
  const response = await fetch(origin + '/api/state', { signal: AbortSignal.timeout(5000) });
  assert(response.ok, 'Workspace state was unavailable.');
  const { swarms } = await response.json();
  const swarm = swarms.find(swarm => swarm.id === 'verification-practice');
  assert(swarm, 'Verification swarm was unavailable.');
  const credits = swarm.leaderboard.reduce((total, row) => total + row.acceptedCount, 0);
  assert.equal(credits, 1);
  const task = swarm.tasks.find(candidate => candidate.id === taskId);
  assert.equal(task?.status, 'accepted');
  const accepted = task.submissions.filter(submission => submission.status === 'accepted');
  assert.equal(accepted.length, 1);
  assert.equal(accepted[0].id, receipt.submissionId);
  assert.deepEqual(accepted[0].artifact, artifact);
}

async function invite(origin) {
  const response = await fetch(`${origin}/api/tasks/${taskId}/invite`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ agent: 'Local rehearsal', budget: '15 minutes' }),
    signal: AbortSignal.timeout(5000),
  });
  assert.equal(response.status, 201);
  const { token } = await response.json();
  return token;
}

async function measureReads(client, count, clients) {
  const started = performance.now();
  const latencies = await Promise.all(Array.from({ length: clients }, async (_, index) => {
    const own = [];
    for (let request = index; request < count; request += clients) {
      const before = performance.now();
      const page = await client.listTasks({ status: 'open', limit: 5 });
      assert(page.tasks.length > 0);
      own.push(performance.now() - before);
    }
    return own;
  }));
  const elapsed = performance.now() - started;
  const timings = latencies.flat().sort((a, b) => a - b);
  return {
    requests: count, clients,
    perSecond: Math.round(count / elapsed * 1000),
    readP95Ms: Number(timings[Math.ceil(count * 0.95) - 1].toFixed(1)),
  };
}

function positive(input, limit, flag) {
  const number = Number(input);
  if (!/^\d+$/.test(input) || number < 1 || number > limit) {
    throw new Error(`--${flag} must be between 1 and ${limit}.`);
  }
  return number;
}

async function main() {
  const { values } = parseArgs({
    options: {
      clients: { type: 'string', default: '8' },
      requests: { type: 'string', default: '120' },
    },
  });
  const count = positive(values.requests, 2000, 'requests');
  const clients = Math.min(positive(values.clients, 50, 'clients'), count);
  const temp = await mkdtemp(join(tmpdir(), 'swarm-rally-rehearsal-'));
  const original = join(temp, 'original.sqlite');
  const restored = join(temp, 'restored.sqlite');

  try {
    const artifact = JSON.parse(await readFile(new URL('../demo/figure-2-values.v1.json', import.meta.url), 'utf8'));
    const { metrics, token, receipt } = await withServer(original, async origin => {
      const metrics = await measureReads(createRallyClient({ origin }), count, clients);
      const tokens = await Promise.all([invite(origin), invite(origin)]);
      const candidates = tokens.map(token => createRallyClient({ origin, token }));
      const attempts = await Promise.allSettled(candidates.map(client => client.claim(taskId)));
      assert.equal(attempts.filter(attempt => attempt.status === 'fulfilled').length, 1);
      const denied = attempts.find(attempt => attempt.status === 'rejected');
      assert.equal(denied.reason.status, 409);
      const winner = attempts.findIndex(attempt => attempt.status === 'fulfilled');
      const evidence = { summary: 'Reproduced the synthetic table.', evidence: 'Bundled rehearsal artifact.', artifact };
      const [receipt, retry] = await Promise.all([0, 1].map(() => candidates[winner].submit(evidence, taskId)));
      assert.deepEqual(retry, receipt);
      assert.equal(receipt.verification.verdict, 'pass');
      await checkAccepted(origin, receipt, artifact);
      return { metrics, token: tokens[winner], receipt };
    });

    const database = new DatabaseSync(original);
    try {
      database.prepare('VACUUM INTO ?').run(restored);
    } finally {
      database.close();
    }

    await withServer(restored, async origin => {
      const client = createRallyClient({ origin, token });
      assert.deepEqual(await client.status(taskId), receipt);
      await checkAccepted(origin, receipt, artifact);
    });
    console.log(JSON.stringify({
      reads: metrics,
      competingClaims: 'one winner',
      retryCredit: 1,
      backupRestore: 'receipt, artifact, and credit reconciled',
    }, null, 2));
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}

main().catch(error => {
  console.error('Local rehearsal failed. ' + error.message);
  process.exitCode = 1;
});
