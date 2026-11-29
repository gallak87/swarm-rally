import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const serverPath = fileURLToPath(new URL('../server.mjs', import.meta.url));
const figureTask = 'verify-figure-2-values';
const artifact = JSON.parse(await readFile(new URL('../demo/figure-2-values.v1.json', import.meta.url), 'utf8'));
const draft = {
  title: 'Verify an example',
  idea: 'Check an independent calculation.',
  goal: 'Reproduce a synthetic table.',
  inputs: 'Demo fixture',
  criteria: 'Match the vetted calculation.',
  tasks: [{
    title: 'Submit a table',
    description: 'Prepare the result for the verifier.',
    criteria: 'Provide all age groups and years.',
    source: { repository: 'https://github.com/example/project', revision: 'release-1', expectedArtifact: 'JSON table' },
    verifier: { id: 'figure-2-values', version: '1' },
  }],
};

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
  const origin = await new Promise((resolve, reject) => {
    let output = '';
    let errors = '';
    child.stderr.on('data', chunk => { errors += chunk.toString(); });
    child.stdout.on('data', chunk => {
      output += chunk.toString();
      const address = output.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
      if (address) resolve(address);
    });
    child.once('error', reject);
    child.once('close', code => reject(new Error(`Loopback server exited (${code}): ${errors.trim()}`)));
  });

  async function request(path, { body, token, user, expected = 200 } = {}) {
    const headers = {};
    if (token) headers.Authorization = `Bearer ${token}`;
    if (user) headers['X-Rally-User'] = user;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const response = await fetch(origin + path, {
      method: body === undefined ? 'GET' : 'POST',
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const data = await response.json();
    assert.equal(response.status, expected, `${path}: ${data.error ?? JSON.stringify(data)}`);
    return data;
  }
  async function invite(taskId, user = 'jules') {
    return (await request(`/api/tasks/${taskId}/invite`, {
      user, body: { agent: 'V1 contract test', budget: '15 minutes' }, expected: 201,
    })).token;
  }
  return { request, invite };
}

test('v1 discovery paginates and draft validation preserves the pinned contract without publishing', { timeout: 10000 }, async t => {
  const { request } = await startServer(t);
  const paths = (await request('/api/v1/openapi.json')).paths;
  assert.ok(paths['/agent/release'].post.responses[403]);
  assert.ok(paths['/verifiers/{id}/{version}/check'].post.requestBody);

  const first = await request('/api/v1/swarms?limit=1');
  const second = await request(`/api/v1/swarms?limit=1&cursor=${first.nextCursor}`);
  assert.equal(first.swarms.length, 1);
  assert.ok(first.swarms[0].id < second.swarms[0].id);
  const tasks = await request('/api/v1/tasks?swarmId=cancer-figures&status=open&limit=1');
  const next = await request(`/api/v1/tasks?swarmId=cancer-figures&status=open&limit=1&cursor=${tasks.nextCursor}`);
  assert.equal(next.nextCursor, null);
  assert.deepEqual([tasks.tasks[0].id, next.tasks[0].id], ['figure-2-trends', 'figure-3-sites']);
  const brief = await request(`/api/v1/tasks/${figureTask}`);
  assert.equal(brief.revision, 1);
  assert.equal(brief.schemaVersion, 1);
  assert.equal(brief.owner.id, 'maya');
  assert.equal(brief.verifier.autoAccept, true);
  assert.match(brief.verifier.inputDigest, /^sha256:[a-f0-9]{64}$/);
  assert.equal((await request('/api/v1/tasks?limit=51', { expected: 400 })).code, 'invalid_request');

  const before = await request('/api/state');
  const dryRun = await request('/api/v1/brief/validate', { body: draft });
  assert.equal(dryRun.valid, true);
  assert.equal(dryRun.brief.tasks[0].verifier.inputDigest, brief.verifier.inputDigest);
  assert.equal(dryRun.brief.tasks[0].verifier.autoAccept, false);
  assert.deepEqual(await request('/api/state'), before);
  const incorrectPin = structuredClone(draft);
  incorrectPin.tasks[0].verifier.inputDigest = 'wrong';
  assert.match((await request('/api/v1/brief/validate', { body: incorrectPin, expected: 400 })).error, /digest/i);
  const { id } = await request('/api/swarms', { body: draft, expected: 201 });
  assert.deepEqual(await request(`/api/v1/tasks?swarmId=${id}`), { tasks: [], nextCursor: null });
  await request(`/api/swarms/${id}/activate`, { body: {} });
  const published = (await request(`/api/v1/tasks?swarmId=${id}`)).tasks[0];
  assert.equal(published.source.repository, draft.tasks[0].source.repository);
  assert.equal(published.verifier.inputDigest, brief.verifier.inputDigest);
  assert.equal(published.verifier.autoAccept, false);
});

test('scoped claims and releases race safely and retries do not refresh or resurrect a lease', { timeout: 10000 }, async t => {
  const { request, invite } = await startServer(t);
  const taskId = 'figure-2-trends';
  const first = await invite(taskId, 'maya');
  const second = await invite(taskId);
  const failure = await request('/api/v1/agent/claim', {
    token: first, body: { taskId: 'figure-3-sites' }, expected: 403,
  });
  assert.equal(failure.code, 'wrong_task');
  assert.equal((await request(`/api/v1/tasks/${taskId}`)).status, 'open');
  const claim = await request('/api/v1/agent/claim', { token: first, body: { taskId } });
  assert.deepEqual(await request('/api/v1/agent/claim', { token: first, body: { taskId } }), claim);
  const competing = await request('/api/v1/agent/claim', { token: second, body: { taskId }, expected: 409 });
  assert.equal(competing.code, 'task_unavailable');
  const reason = 'Source data was unavailable on my machine.';
  const release = await request('/api/v1/agent/release', { token: first, body: { taskId, reason } });
  assert.deepEqual(release, { taskId, reason, status: 'released' });
  await request('/api/v1/agent/claim', { token: second, body: { taskId } });
  assert.deepEqual(await request('/api/v1/agent/release', { token: first, body: { reason } }), release);
  assert.equal((await request(`/api/v1/tasks/${taskId}`)).status, 'claimed');
  const noteFor = async user => (await request('/api/state', { user })).swarms
    .find(swarm => swarm.id === 'cancer-figures').tasks.find(task => task.id === taskId).lastRelease;
  assert.equal((await noteFor('maya')).reason, reason);
  assert.equal(await noteFor('jules'), undefined);
  assert.equal((await request(`/api/v1/tasks/${taskId}`)).lastRelease, undefined);
  assert.equal((await request('/api/v1/agent/claim', { token: first, body: {}, expected: 409 })).code, 'lease_released');
  await request('/api/v1/agent/submit', {
    token: first, body: { summary: 'Late', evidence: 'Late result' }, expected: 409,
  });
  const { activity } = await request('/api/state');
  assert.deepEqual(activity.map(event => event.kind), ['claim', 'reopen', 'claim']);

  const body = { summary: 'Second attempt', evidence: 'Fixture comparison from Node 22' };
  const { submissionId } = await request('/api/v1/agent/submit', { token: second, body });
  assert.equal((await request('/api/v1/agent/claim', { token: second, body: {}, expected: 409 })).code, 'claim_ended');
  const reviewNote = 'Check the denominator again.';
  await request(`/api/submissions/${submissionId}/review`, {
    user: 'maya', body: { decision: 'changes_requested', note: reviewNote },
  });
  const third = await invite(taskId);
  await request('/api/v1/agent/claim', { token: third, body: { taskId } });
  assert.equal((await request('/api/v1/agent/claim', { token: second, body: {}, expected: 409 })).code, 'claim_ended');
  const original = await request('/api/v1/agent/submit', { token: second, body });
  assert.deepEqual(original, { submissionId, status: 'changes_requested', reviewNote });
  assert.deepEqual(original, await request('/api/v1/agent/status', { token: second }));
});

test('a pinned verifier reopens a failed task and awards credit once for a passing artifact', { timeout: 10000 }, async t => {
  const { request, invite } = await startServer(t);
  const check = await request('/api/v1/verifiers/figure-2-values/1/check', { body: { artifact } });
  assert.equal(check.verdict, 'pass');
  const bad = structuredClone(artifact);
  const missing = bad.rows.pop();
  bad.rows[0].percent = 100;
  let token = await invite(figureTask, 'maya');
  await request('/api/v1/agent/claim', { token, body: { taskId: figureTask } });
  const failure = await request('/api/v1/agent/submit', {
    token, body: { summary: 'Private invalid values', evidence: 'Private bad evidence', artifact: bad },
  });
  assert.equal(failure.status, 'changes_requested');
  assert.equal(failure.verification.verdict, 'fail');
  assert.ok(failure.verification.checks.some(entry => entry.id === `${missing.ageGroup}/${missing.year}` && entry.verdict === 'fail'));
  assert.ok(failure.verification.checks.some(entry => entry.actualPercent === 100 && entry.verdict === 'fail'));
  assert.equal((await request(`/api/v1/tasks/${figureTask}`)).status, 'open');
  const publicState = await request('/api/state', { user: 'jules' });
  const task = publicState.swarms.find(swarm => swarm.id === 'verification-practice').tasks[0];
  assert.deepEqual(task.submissions, []);
  assert.equal((await request('/api/v1/agent/status', { token })).status, 'changes_requested');

  token = await invite(figureTask);
  await request('/api/v1/agent/claim', { token, body: { taskId: figureTask } });
  const body = { summary: 'Synthetic figure table', evidence: 'Recompute the provided counts.', artifact };
  const [first, second] = await Promise.all([
    request('/api/v1/agent/submit', { token, body }),
    request('/api/v1/agent/submit', { token, body }),
  ]);
  assert.deepEqual(second, first);
  assert.equal(first.status, 'accepted');
  assert.equal(first.verification.verdict, 'pass');
  assert.match(first.verification.artifactDigest, /^sha256:[a-f0-9]{64}$/);
  assert.equal(first.verification.taskRevision, 1);
  assert.deepEqual(await request('/api/v1/agent/status', { token }), first);
  const otherTask = await request('/api/v1/agent/status?taskId=figure-2-trends', { token, expected: 403 });
  assert.equal(otherTask.code, 'wrong_task');
  const changed = await request('/api/v1/agent/submit', { token, body: { ...body, artifact: bad }, expected: 409 });
  assert.equal(changed.code, 'submission_conflict');
  const state = await request('/api/state');
  const swarm = state.swarms.find(swarm => swarm.id === 'verification-practice');
  assert.deepEqual(swarm.leaderboard, [{ contributorId: 'jules', contributor: 'Jules Rivera', acceptedCount: 1 }]);
  assert.deepEqual(state.activity.map(event => event.kind), ['review', 'submit', 'claim', 'reopen', 'submit', 'claim']);
});

test('a creator can replace an open task without moving its position or rewriting old receipts', { timeout: 10000 }, async t => {
  const { request, invite } = await startServer(t);
  const path = `/api/tasks/${figureTask}/revise`;
  const proposed = { ...draft.tasks[0], title: 'Submit the revised proof table', verifier: { ...draft.tasks[0].verifier, autoAccept: true } };
  await request(path, { body: proposed, expected: 403 });
  const token = await invite(figureTask);
  await request('/api/v1/agent/claim', { token, body: {} });
  await request(path, { user: 'maya', body: proposed, expected: 409 });
  const failed = await request('/api/v1/agent/submit', {
    token, body: { summary: 'Missing table rows', evidence: 'Incomplete submission', artifact: { rows: [] } },
  });
  assert.equal(failed.verification.taskRevision, 1);
  const staleInvite = await invite(figureTask);
  const revised = await request(path, { user: 'maya', body: proposed, expected: 201 });
  assert.notEqual(revised.id, figureTask);
  assert.equal(revised.revision, 2);
  assert.equal(revised.supersedes, figureTask);
  await request(path, { user: 'maya', body: proposed, expected: 409 });

  const oldBrief = await request(`/api/v1/tasks/${figureTask}`);
  assert.equal(oldBrief.status, 'superseded');
  assert.equal(oldBrief.supersededBy, revised.id);
  assert.equal(oldBrief.revision, 1);
  assert.equal((await request('/api/v1/agent/claim', { token: staleInvite, body: {}, expected: 409 })).code, 'task_superseded');
  assert.deepEqual(await request('/api/v1/agent/status', { token }), failed);
  assert.deepEqual((await request('/api/v1/tasks?swarmId=verification-practice')).tasks.map(task => task.id), [revised.id]);
  const swarm = (await request('/api/state')).swarms.find(swarm => swarm.id === 'verification-practice');
  assert.equal(swarm.archivedTasks[0].supersededBy, revised.id);
  assert.equal(swarm.archivedTasks[0].submissions[0].verification.taskRevision, 1);

  const cancerRevision = await request('/api/tasks/figure-2-trends/revise', { user: 'maya', body: proposed, expected: 201 });
  const cancer = (await request('/api/state')).swarms.find(swarm => swarm.id === 'cancer-figures');
  assert.deepEqual(cancer.tasks.map(task => task.id), [cancerRevision.id, 'figure-3-sites', 'figure-1-flow']);
});
