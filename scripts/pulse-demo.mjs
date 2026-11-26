import { setTimeout as wait } from 'node:timers/promises';
import { liveDemoSwarms, runLiveDemoTask } from '../demo/live-seeds.mjs';

const agentName = 'Swarm Rally sample runner';
const review = { decision: 'accepted', note: 'Confirmed by the local sample checks.' };
const fixtureCount = liveDemoSwarms.reduce((count, swarm) => count + swarm.tasks.length, 0);
const usage = 'Usage: node scripts/pulse-demo.mjs [--origin http://127.0.0.1:4173] [--delay-ms 1200] [--limit 6]';

function options(args) {
  const opts = { '--origin': 'http://127.0.0.1:4173', '--delay-ms': '1200', '--limit': '6' };
  for (let index = 0; index < args.length; index += 2) {
    const [name, value] = args.slice(index, index + 2);
    if (!Object.hasOwn(opts, name) || !value || value.startsWith('--')) throw new Error(usage);
    opts[name] = value;
  }
  const origin = new URL(opts['--origin']);
  if (origin.protocol !== 'http:' || !['127.0.0.1', 'localhost'].includes(origin.hostname) ||
      origin.username || origin.password || origin.pathname !== '/' || origin.search || origin.hash) {
    throw new Error('Use a local HTTP origin such as http://127.0.0.1:4173.');
  }
  origin.hostname = '127.0.0.1';
  const delay = Number(opts['--delay-ms']);
  const limit = Number(opts['--limit']);
  if (!Number.isInteger(delay) || delay < 0 || delay > 60000 || !Number.isInteger(limit) || limit < 1 || limit > fixtureCount) {
    throw new Error(`Use --delay-ms from 0 through 60000 and --limit from 1 through ${fixtureCount}.`);
  }
  return { origin, delay, limit };
}

class RallyError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

async function request(origin, path, { user, token, body } = {}) {
  const headers = {};
  if (user) headers['X-Rally-User'] = user;
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const response = await fetch(new URL(path, origin), {
    method: body === undefined ? 'GET' : 'POST',
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: 'error',
    signal: AbortSignal.timeout(10000),
  });
  const data = await response.json();
  if (!response.ok) throw new RallyError(data.error || `Request failed (${response.status}).`, response.status);
  return data;
}

async function jobsFrom(origin) {
  const snapshots = new Map(await Promise.all(['maya', 'jules'].map(async user => [user, await request(origin, '/api/state', { user })])));
  const batches = liveDemoSwarms.map(swarm => {
    const live = snapshots.get(swarm.createdBy).swarms.find(item => item.id === swarm.id && item.isSample && item.createdBy === swarm.createdBy);
    if (!live || live.status !== 'active') return [];
    const volunteer = swarm.createdBy === 'maya' ? 'jules' : 'maya';
    return swarm.tasks.flatMap(fixture => {
      const task = live.tasks.find(item => item.id === fixture.id);
      if (!task) return [];
      const result = runLiveDemoTask(task.id);
      const pending = task.submissions.find(item => item.status === 'pending' && item.agent === agentName &&
        item.contributorId === volunteer && item.summary === result.summary && item.evidence === result.evidence);
      if (task.status !== 'open' && !pending) return [];
      return [{ swarm, task, volunteer, result, pending }];
    });
  });

  const ordered = [];
  const batchSize = Math.max(...batches.map(batch => batch.length));
  for (let index = 0; index < batchSize; index++) {
    for (const batch of batches) if (batch[index]) ordered.push(batch[index]);
  }
  return ordered;
}

async function runJob(job, index, { origin, delay }) {
  await wait(index * delay);
  const { task, swarm, volunteer, result, pending } = job;
  let submissionId = pending?.id;

  if (!submissionId) {
    let token;
    try {
      ({ token } = await request(origin, `/api/tasks/${task.id}/invite`, {
        user: volunteer,
        body: { agent: agentName, budget: `${Math.max(30, Math.ceil(2 * delay / 1000) + 5)} seconds` },
      }));
      await request(origin, '/api/agent/claim', { token, body: {} });
    } catch (error) {
      if (error.status !== 409) throw error;
      console.log(`Skipped ${task.title}. The task was already taken.`);
      return false;
    }
    console.log(`Claimed  ${task.title}`);
    await wait(2 * delay);
    ({ submissionId } = await request(origin, '/api/agent/submit', { token, body: result }));
    console.log(`Submitted  ${task.title}`);
    await wait(delay);
  }

  await request(origin, `/api/submissions/${submissionId}/review`, { user: swarm.createdBy, body: review });
  console.log(`Accepted  ${task.title}`);
  return true;
}

async function main(args) {
  if (args.length === 1 && args[0] === '--help') {
    console.log(usage);
    return;
  }
  const opts = options(args);
  const jobs = (await jobsFrom(opts.origin)).slice(0, opts.limit);
  if (!jobs.length) {
    console.log('No open tasks or pending sample submissions found in the demo swarms. Use a fresh database to replay the full demo.');
    return;
  }
  console.log(`Sample run for ${jobs.length} ${jobs.length === 1 ? 'task' : 'tasks'} at ${opts.origin.origin}`);
  const runs = await Promise.allSettled(jobs.map((job, index) => runJob(job, index, opts)));
  for (const [index, result] of runs.entries()) {
    if (result.status === 'rejected') {
      console.error(`${jobs[index].task.title}: ${result.reason.message}`);
      process.exitCode = 1;
    }
  }
  const accepted = runs.filter(result => result.status === 'fulfilled' && result.value).length;
  console.log(`Accepted ${accepted} of ${jobs.length} sample ${jobs.length === 1 ? 'task' : 'tasks'}.`);
}

main(process.argv.slice(2)).catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
