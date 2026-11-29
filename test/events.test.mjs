import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { demoSwarm } from '../demo/seed.mjs';
import { openStore, users } from '../lib/store.mjs';

test('store records committed activity once across competing claims, retries, and restarts', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'swarm-rally-test-'));
  const database = join(directory, 'test.sqlite');
  const backends = [];
  t.after(async () => {
    for (const backend of backends) backend.close();
    await rm(directory, { recursive: true, force: true });
  });
  const openSeeded = () => {
    const backend = openStore(database, [demoSwarm]);
    backends.push(backend);
    return backend;
  };
  const store = openSeeded();
  const competitor = openSeeded();
  const taskId = 'figure-2-trends';
  const invite = { agent: 'Test agent', budget: '10 minutes' };
  const first = store.invite(taskId, users.jules, invite);
  const second = competitor.invite(taskId, users.jules, invite);
  assert.deepEqual(store.state(users.jules).activity, []);
  assert.equal(store.state(users.jules).swarms[0].isSample, true);

  const claimed = store.claim(first.token);
  assert.deepEqual(competitor.claim(first.token), claimed);
  assert.throws(() => competitor.claim(second.token), { status: 409 });

  const result = { summary: 'Test result', evidence: 'Private test evidence' };
  const submission = store.submit(first.token, result);
  assert.deepEqual(store.submit(first.token, result), submission);
  assert.throws(() => store.submit(first.token, { ...result, summary: 'Different result' }), { status: 409 });
  assert.throws(() => store.review(submission.submissionId, users.jules, {
    decision: 'accepted', note: '',
  }), { status: 403 });

  const changes = { decision: 'changes_requested', note: 'Check denominator' };
  store.review(submission.submissionId, users.maya, changes);
  store.review(submission.submissionId, users.maya, changes);
  competitor.claim(second.token);
  const followUp = competitor.submit(second.token, result);
  const acceptance = { decision: 'accepted', note: '' };
  store.review(followUp.submissionId, users.maya, acceptance);
  store.review(followUp.submissionId, users.maya, acceptance);
  assert.throws(() => store.review(followUp.submissionId, users.maya, changes), { status: 409 });

  const history = store.activityAfter(0).map(row => ({ ...row }));
  assert.deepEqual(history.map(event => event.kind), ['claim', 'submit', 'reopen', 'claim', 'submit', 'review']);
  assert.deepEqual(store.activityAfter(history[4].id).map(row => ({ ...row })), [history[5]]);
  assert.deepEqual(history.map(({ id }) => id), [1, 2, 3, 4, 5, 6]);
  for (const event of history) {
    assert.deepEqual(Object.keys(event).sort(), ['id', 'kind', 'occurredAt', 'swarmId', 'taskId']);
    assert.equal(event.swarmId, demoSwarm.id);
    assert.equal(event.taskId, taskId);
    assert.equal(new Date(event.occurredAt).toISOString(), event.occurredAt);
  }

  for (const backend of backends.splice(0)) backend.close();
  const restarted = openSeeded().state(users.jules);
  assert.deepEqual(restarted.activity.map(row => ({ ...row })), history.toReversed());
  const swarm = restarted.swarms.find(row => row.id === demoSwarm.id);
  assert.equal(swarm.tasks.find(row => row.id === taskId).status, 'accepted');
  assert.deepEqual(swarm.leaderboard, [{ contributorId: 'jules', contributor: 'Jules Rivera', acceptedCount: 1 }]);
});

async function startServer(t) {
  const serverPath = fileURLToPath(new URL('../server.mjs', import.meta.url));
  const child = spawn(process.execPath, [serverPath], {
    env: { ...process.env, PORT: '0', RALLY_DB: ':memory:', RALLY_DEMO: '1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  t.after(async () => {
    if (child.exitCode === null && child.signalCode === null) {
      const closed = once(child, 'close');
      child.kill();
      await closed;
    }
  });
  return new Promise((resolve, reject) => {
    let startup = '';
    let errors = '';
    const timeout = setTimeout(() => reject(new Error('Timed out starting the loopback server.')), 4000);
    child.stderr.on('data', chunk => { errors += chunk.toString(); });
    child.stdout.on('data', chunk => {
      startup += chunk.toString();
      const url = startup.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
      if (url) {
        clearTimeout(timeout);
        resolve(url);
      }
    });
    child.once('error', error => {
      clearTimeout(timeout);
      reject(error);
    });
    child.once('close', code => {
      clearTimeout(timeout);
      reject(new Error(`Loopback server exited (${code}): ${errors.trim()}`));
    });
  });
}

async function connectFeed(origin, cursor, headers = {}) {
  const controller = new AbortController();
  const response = await fetch(`${origin}/api/activity?after=${cursor}`, {
    headers, signal: AbortSignal.any([controller.signal, AbortSignal.timeout(5000)]),
  });
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type'), /^text\/event-stream\b/);
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '';

  return {
    close: () => controller.abort(),
    async next() {
      for (;;) {
        const boundary = buffer.indexOf('\n\n');
        if (boundary >= 0) {
          const block = buffer.slice(0, boundary);
          buffer = buffer.slice(boundary + 2);
          const data = block.match(/^data: (.+)$/m);
          if (data) {
            const activity = JSON.parse(data[1]);
            assert.match(block, /^event: activity$/m);
            assert.equal(Number(block.match(/^id: (\d+)$/m)?.[1]), activity.id);
            return activity;
          }
        } else {
          const chunk = await reader.read();
          assert.equal(chunk.done, false, 'Expected an event before end of stream.');
          buffer += chunk.value;
        }
      }
    },
  };
}

test('HTTP activity streams new transitions and resumes without revealing pending evidence', async t => {
  const origin = await startServer(t);

  async function post(path, body, headers) {
    const response = await fetch(origin + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
    });
    assert.ok(response.ok, `${path} returned ${response.status}`);
    return response.json();
  }

  const stream = await connectFeed(origin, 0);
  t.after(stream.close);
  const creator = { 'X-Rally-User': 'maya' };
  const { token } = await post('/api/tasks/figure-2-trends/invite', { agent: 'Private agent', budget: '2 minutes' }, creator);
  const authorization = { Authorization: `Bearer ${token}` };
  await post('/api/agent/claim', {}, authorization);
  const claimed = await stream.next();
  assert.equal(claimed.kind, 'claim');
  assert.equal(claimed.taskId, 'figure-2-trends');
  stream.close();

  const { submissionId } = await post('/api/agent/submit', {
    summary: 'Private summary',
    evidence: 'Private evidence',
  }, authorization);
  const bystander = await fetch(`${origin}/api/state`, { headers: { 'X-Rally-User': 'jules' } }).then(response => response.json());
  const task = bystander.swarms.find(swarm => swarm.id === demoSwarm.id).tasks.find(item => item.id === claimed.taskId);
  assert.equal(task.status, 'in_review');
  assert.deepEqual(task.submissions, []);
  assert.equal(bystander.activity[0].kind, 'submit');
  assert.equal(bystander.activity[1].id, claimed.id);

  // An automatic reconnect keeps the original URL and sends its latest ID as a header.
  const resumed = await connectFeed(origin, 0, { 'Last-Event-ID': String(claimed.id) });
  t.after(resumed.close);
  const submitted = await resumed.next();
  assert.deepEqual(submitted, bystander.activity[0]);
  assert.deepEqual(Object.keys(submitted).sort(), ['id', 'kind', 'occurredAt', 'swarmId', 'taskId']);

  await post(`/api/submissions/${submissionId}/review`, { decision: 'accepted', note: '' }, creator);
  const reviewed = await resumed.next();
  assert.equal(reviewed.kind, 'review');
  assert.equal(reviewed.id, submitted.id + 1);
  resumed.close();

  const malformed = await fetch(`${origin}/api/activity?after=unsafe`);
  assert.equal(malformed.status, 400);
  await malformed.body.cancel();
  const crossOrigin = await fetch(`${origin}/api/activity`, { headers: { Origin: 'http://example.org' } });
  assert.equal(crossOrigin.status, 403);
  await crossOrigin.body.cancel();
});
