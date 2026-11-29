import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { liveDemoSwarms, runLiveDemoTask } from '../demo/live-seeds.mjs';
import { demoSwarm } from '../demo/seed.mjs';
import { openStore, users } from '../lib/store.mjs';

const execute = promisify(execFile);
const serverPath = fileURLToPath(new URL('../server.mjs', import.meta.url));
const runnerPath = fileURLToPath(new URL('../scripts/pulse-demo.mjs', import.meta.url));

test('every sample task generates stable evidence from a bundled fixture', () => {
  const tasks = liveDemoSwarms.flatMap(swarm => swarm.tasks);
  assert.equal(new Set(tasks.map(task => task.id)).size, tasks.length);
  for (const task of tasks) {
    assert.match(task.id, /^sample-/);
    const result = runLiveDemoTask(task.id);
    assert.match(result.summary, /^Sample run\./);
    assert.ok(result.evidence.includes(`node demo/live-seeds.mjs ${task.id}`));
    assert.deepEqual(runLiveDemoTask(task.id), result);
  }
  assert.match(runLiveDemoTask('sample-life-glider').evidence, /Generation 4: \(1,3\) \(2,1\) \(2,3\) \(3,2\) \(3,3\)/);
  assert.match(runLiveDemoTask('sample-search-satisfying').summary, /2 of 8 assignments/);
  assert.match(runLiveDemoTask('sample-release-gaps').summary, /0 confirmed dates/);
  assert.throws(() => runLiveDemoTask('figure-2-trends'), /No sample check/);
});

async function startServer(t, { db = ':memory:', demo = false } = {}) {
  const server = spawn(process.execPath, [serverPath], {
    env: { ...process.env, PORT: '0', RALLY_DB: db, RALLY_DEMO: demo ? '1' : '0' },
  });
  t.after(async () => {
    if (server.exitCode !== null || server.signalCode !== null) return;
    const closed = once(server, 'close');
    server.kill();
    await closed;
  });
  let output = '';
  return new Promise((resolve, reject) => {
    server.on('error', reject);
    server.on('close', () => reject(new Error(`Server stopped before startup: ${output}`)));
    server.stderr.on('data', data => { output += data; });
    server.stdout.on('data', data => {
      output += data;
      const origin = output.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
      if (origin) resolve(origin);
    });
  });
}

test('the demo runner completes scoped work over HTTP and can rerun safely', { timeout: 10000 }, async t => {
  const origin = await startServer(t, { demo: true });
  async function post(path, body, auth = {}) {
    const response = await fetch(origin + path, {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...auth }, body: JSON.stringify(body),
    });
    const result = await response.json();
    assert.ok(response.ok, result.error);
    return result;
  }
  const run = limit => execute(process.execPath, [runnerPath, '--origin', origin, '--delay-ms', '1', '--limit', String(limit)]);

  const { token } = await post('/api/tasks/sample-life-block/invite', { agent: 'Manual volunteer', budget: '10 minutes' });
  const auth = { Authorization: `Bearer ${token}` };
  await post('/api/agent/claim', {}, auth);
  await post('/api/agent/submit', { summary: 'Volunteer evidence', evidence: 'Manual fixture comparison' }, auth);

  assert.match((await run(3)).stdout, /Accepted 3 of 3 sample tasks/);
  assert.match((await run(9)).stdout, /Accepted 5 of 5 sample tasks/);
  assert.match((await run(9)).stdout, /No open tasks or pending sample submissions/);

  const { swarms, activity } = await (await fetch(origin + '/api/state')).json();
  const life = swarms.find(swarm => swarm.id === 'sample-life');
  assert.equal(life.tasks.find(task => task.id === 'sample-life-block').status, 'in_review');
  const cancer = swarms.find(swarm => swarm.id === 'cancer-figures');
  assert.equal(cancer.tasks.filter(task => task.status === 'open').length, 2);
  const samples = swarms.filter(swarm => swarm.id.startsWith('sample-'));
  const accepted = samples.flatMap(swarm => swarm.tasks).filter(task => task.status === 'accepted');
  assert.equal(accepted.length, 8);
  assert.equal(activity.filter(item => item.kind === 'review').length, 8);
});

test('default startup hides saved fixture activity and preserves local work', { timeout: 10000 }, async t => {
  const directory = await mkdtemp(join(tmpdir(), 'swarm-rally-opt-in-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const db = join(directory, 'workspace.sqlite');
  const fresh = await startServer(t);
  const read = async (origin, path) => {
    const response = await fetch(origin + path);
    assert.equal(response.status, 200);
    return response.json();
  };
  assert.deepEqual((await read(fresh, '/api/state')).swarms, []);

  const store = openStore(db, demoSwarm);
  let authoredId;
  let fixtureToken;
  try {
    ({ id: authoredId } = store.create({
      title: 'Author-backed swarm',
      idea: 'Check a local result.',
      goal: 'Save an independently checked change.',
      inputs: 'Local source',
      criteria: 'Include evidence',
      status: 'idea',
      tasks: [{ title: 'Check output', description: 'Reproduce output', criteria: 'Save the result' }],
    }, users.maya));
    store.activate(authoredId, users.maya);
    store.vote(authoredId, users.jules, true);
    const authored = store.state(users.jules).swarms.find(swarm => swarm.id === authoredId);
    const invite = { agent: 'Agent', budget: '10 minutes' };
    const result = { summary: 'Local change', evidence: 'Saved result' };
    const accepted = { decision: 'accepted', note: '' };
    for (const taskId of [authored.tasks[0].id, 'figure-2-trends']) {
      const { token } = store.invite(taskId, users.jules, invite);
      store.claim(token);
      store.review(store.submit(token, result).submissionId, users.maya, accepted);
      if (taskId === 'figure-2-trends') fixtureToken = token;
    }
  } finally {
    store.close();
  }

  const local = await startServer(t, { db });
  const state = await read(local, '/api/state');
  assert.deepEqual(state.swarms.map(swarm => swarm.id), [authoredId]);
  assert.equal(state.swarms[0].votes, 1);
  assert.equal(state.swarms[0].tasks[0].status, 'accepted');
  assert.equal(state.swarms[0].leaderboard[0].acceptedCount, 1);
  assert.equal(state.activity.length, 3);
  assert.ok(state.activity.every(event => event.swarmId === authoredId));
  assert.deepEqual((await read(local, '/api/v1/swarms')).swarms.map(swarm => swarm.id), [authoredId]);
  assert.deepEqual((await read(local, '/api/v1/tasks')).tasks.map(task => task.swarmId), [authoredId]);
  assert.equal((await fetch(local + '/api/v1/tasks/figure-2-trends')).status, 404);
  assert.equal((await fetch(local + '/api/agent/status', {
    headers: { Authorization: `Bearer ${fixtureToken}` },
  })).status, 401);

  const demo = await startServer(t, { db, demo: true });
  const original = (await read(demo, '/api/state')).swarms.find(swarm => swarm.id === demoSwarm.id);
  assert.equal(original.isSample, true);
  assert.equal(original.tasks.find(task => task.id === 'figure-2-trends').status, 'accepted');
});
