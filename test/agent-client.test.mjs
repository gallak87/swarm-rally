import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { demoSwarm } from '../demo/seed.mjs';
import { openStore, users } from '../lib/store.mjs';

const exec = promisify(execFile);
const serverPath = fileURLToPath(new URL('../server.mjs', import.meta.url));
const clientPath = fileURLToPath(new URL('../scripts/rally-agent.mjs', import.meta.url));

async function startServer(t) {
  const child = spawn(process.execPath, [serverPath], {
    env: { ...process.env, PORT: '0', RALLY_DB: ':memory:', RALLY_DEMO: '1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  t.after(async () => {
    if (child.exitCode !== null || child.signalCode !== null) return;
    const closed = once(child, 'close');
    child.kill();
    await closed;
  });
  return new Promise((resolve, reject) => {
    let stdout = '';
    let stderr = '';
    child.stderr.on('data', chunk => { stderr += chunk.toString(); });
    child.stdout.on('data', chunk => {
      stdout += chunk.toString();
      const url = stdout.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
      if (url) resolve(url);
    });
    child.once('error', reject);
    child.once('close', code => reject(new Error(`Loopback server exited (${code}): ${stderr.trim()}`)));
  });
}

test('agent CLI claims a task, submits the same result twice, and reads the review decision', { timeout: 10000 }, async t => {
  const origin = await startServer(t);
  const directory = await mkdtemp(join(tmpdir(), 'swarm-rally-agent-test-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  async function post(path, body, headers = {}) {
    const response = await fetch(origin + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
    });
    const data = await response.json();
    assert.ok(response.ok, data.error);
    return data;
  }
  const invite = { agent: 'CLI test agent', budget: '12 minutes' };
  const { token } = await post('/api/tasks/figure-2-trends/invite', invite);
  const other = await post('/api/tasks/figure-3-sites/invite', invite);
  function runWithToken(auth, ...args) {
    return exec(process.execPath, [clientPath, ...args], {
      env: { ...process.env, RALLY_TASK_TOKEN: auth },
    });
  }
  async function run(...args) {
    return JSON.parse((await runWithToken(token, ...args, '--origin', origin)).stdout);
  }

  assert.match((await runWithToken('', '--help')).stdout, /RALLY_TASK_TOKEN/);
  await assert.rejects(runWithToken('', 'claim', '--origin', origin), /Set RALLY_TASK_TOKEN/);
  await assert.rejects(runWithToken(token, 'claim', '--origin', 'https://example.com'), /Use a local Swarm Rally origin/);
  await assert.rejects(run('status'), /No submission for this token yet/);
  const claimed = await run('claim');
  assert.equal(claimed.task.id, 'figure-2-trends');
  assert.equal(claimed.budget, '12 minutes');
  assert.deepEqual(await run('claim'), claimed);

  const path = join(directory, 'result.json');
  await writeFile(path, JSON.stringify({ summary: 'Synthetic trend result', evidence: 'Rerun node demo/reproduce.mjs figure-2-trends' }));
  const receipt = await run('submit', '--result', path);
  assert.equal(receipt.status, 'pending');
  assert.deepEqual(await run('submit', '--result', path), receipt);
  assert.deepEqual(await run('status'), receipt);
  await assert.rejects(runWithToken(other.token, 'status', '--origin', origin), /No submission for this token yet/);
  const reviewNote = 'Checked the rerun against the fixture.';
  await post(`/api/submissions/${receipt.submissionId}/review`, { decision: 'accepted', note: reviewNote }, { 'X-Rally-User': 'maya' });
  assert.deepEqual(await run('status'), { submissionId: receipt.submissionId, status: 'accepted', reviewNote });
});

test('a submission receipt remains read-only after the claim expires', t => {
  const store = openStore(':memory:', demoSwarm);
  t.after(() => store.close());
  const startedAt = Date.now();
  let now = startedAt;
  t.mock.method(Date, 'now', () => now);

  const { token } = store.invite('figure-2-trends', users.jules, { agent: 'Receipt test agent', budget: '15 minutes' });
  store.claim(token);
  const result = { summary: 'Synthetic result', evidence: 'Fixture rerun' };
  const { submissionId } = store.submit(token, result);
  const hour = 60 * 60 * 1000;

  now = startedAt + 3 * hour;
  assert.throws(() => store.claim(token), { status: 401, message: /token expired/i });
  assert.throws(() => store.submit(token, result), { status: 401, message: /token expired/i });
  assert.deepEqual(store.submissionStatus(token), { submissionId, status: 'pending' });
  store.review(submissionId, users.maya, { decision: 'accepted', note: '' });
  assert.deepEqual(store.submissionStatus(token), { submissionId, status: 'accepted' });

  now = startedAt + 7 * 24 * hour;
  assert.throws(() => store.submissionStatus(token), { status: 401, message: /receipt expired/i });
});

test('the CLI validates a draft, dry-runs a verifier, and submits a separate artifact', { timeout: 10000 }, async t => {
  const origin = await startServer(t);
  const taskId = 'verify-figure-2-values';
  const directory = await mkdtemp(join(tmpdir(), 'swarm-rally-cli-figure-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const draft = fileURLToPath(new URL('../demo/swarm-draft.v1.json', import.meta.url));
  const artifact = fileURLToPath(new URL('../demo/figure-2-values.v1.json', import.meta.url));
  const path = join(directory, 'result.json');
  await writeFile(path, JSON.stringify({ summary: 'Synthetic table', evidence: 'Bundled figure rerun' }));
  let token = '';
  async function cli(...args) {
    const { stdout } = await exec(process.execPath, [clientPath, ...args, '--origin', origin], {
      env: { ...process.env, RALLY_TASK_TOKEN: token },
    });
    return JSON.parse(stdout);
  }

  assert.equal((await cli('brief', 'validate', '--file', draft)).valid, true);
  assert.equal((await cli('verifier', 'check', '--verifier', 'figure-2-values', '--version', '1', '--artifact', artifact)).verdict, 'pass');
  assert.equal((await cli('task', 'pull', taskId)).status, 'open');
  const invite = await fetch(`${origin}/api/tasks/${taskId}/invite`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ agent: 'CLI verifier', budget: '15 minutes' }),
  });
  assert.equal(invite.status, 201);
  ({ token } = await invite.json());
  await cli('claim', '--task', taskId);
  const receipt = await cli('submit', '--task', taskId, '--result', path, '--artifact', artifact);
  assert.equal(receipt.status, 'accepted');
  assert.equal(receipt.verification.verdict, 'pass');
  assert.deepEqual(await cli('status', '--task', taskId), receipt);
});
