import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { liveDemoSwarms } from './demo/live-seeds.mjs';
import { demoSwarm } from './demo/seed.mjs';
import { draftBrief } from './lib/brief.mjs';
import { field, normalizeTaskDraft, resultFields, swarmFields, taskStatuses } from './lib/contracts.mjs';
import { openapi } from './lib/openapi.mjs';
import { openStore, RequestError, users } from './lib/store.mjs';
import { verificationSwarm } from './lib/verification-seed.mjs';
import { getVerifier, verifierRegistry, verifyEvidence } from './lib/verifiers.mjs';
import { buildFeed, readGitHubFeed } from './public/github-feed.js';

const dbPath = process.env.RALLY_DB || fileURLToPath(new URL('./data/swarm-rally.sqlite', import.meta.url));
const demoEnabled = process.env.RALLY_DEMO === '1';
const fixtures = [demoSwarm, ...liveDemoSwarms, verificationSwarm];
const store = openStore(dbPath, demoEnabled ? fixtures : [], {
  hiddenSwarmIds: demoEnabled ? [] : fixtures.map(swarm => swarm.id),
});
const port = Number(process.env.PORT ?? 4173);
const publicTypes = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};
const demoTypes = {
  '.csv': 'text/csv; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.mjs': 'text/plain; charset=utf-8',
  '.py': 'text/plain; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
};

function reject(status, message, code) {
  throw new RequestError(status, message, code);
}

function userFor(request) {
  const id = request.headers['x-rally-user'] ?? 'jules';
  if (!Object.hasOwn(users, id)) reject(401, 'Choose a valid local account.');
  return users[id];
}

function tokenFor(request) {
  const match = request.headers.authorization?.match(/^Bearer ([A-Za-z0-9_-]{43})$/i);
  if (!match) reject(401, 'Send the agent token as Authorization: Bearer <token>.');
  return match[1];
}

async function readJson(request) {
  const limit = 256 * 1024;
  if (Number(request.headers['content-length']) > limit) reject(413, 'Request body is too large.');
  let received = 0;
  const chunks = [];
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    received += chunk.length;
    if (received > limit) {
      request.resume();
      reject(413, 'Request body is too large.');
    }
    chunks.push(chunk);
  }
  if (received === 0) return {};
  if (request.headers['content-type']?.split(';', 1)[0].trim().toLowerCase() !== 'application/json') {
    reject(415, 'Use Content-Type: application/json.');
  }

  let body;
  try {
    body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    reject(400, 'Send valid JSON.');
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) reject(400, 'Send a JSON object.');
  return body;
}

function json(response, status, data) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify(data));
}

const feedRefreshMs = 90_000;
let feed = buildFeed();
let feedRefreshTime = 0;
let feedRefresh;

async function serveFeed(request, response) {
  if (request.method !== 'GET' && request.method !== 'HEAD') reject(404, 'Page not found.');
  if (request.method === 'HEAD') {
    response.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    return response.end();
  }
  if (!feedRefresh && Date.now() >= feedRefreshTime) {
    const signal = AbortSignal.timeout(1800);
    feedRefresh = Promise.resolve()
      .then(() => readGitHubFeed({
        fallback: feed,
        fetchIssue: (resource, options) => fetch(resource, { ...options, signal }),
      }))
      .then(snapshot => { feed = snapshot; })
      .catch(() => { /* Keep the last checked snapshot or unchecked catalog when GitHub is unavailable. */ })
      .finally(() => {
        feedRefreshTime = Date.now() + feedRefreshMs;
        feedRefresh = null;
      });
  }
  await feedRefresh;
  return json(response, 200, feed);
}

function serveActivity(request, response, searchParams) {
  const cursor = request.headers['last-event-id'] ?? searchParams.get('after') ?? '0';
  if (!/^\d+$/.test(cursor) || !Number.isSafeInteger(Number(cursor))) {
    reject(400, 'Activity cursor must be a nonnegative integer.');
  }
  let after = Number(cursor);
  let lastSent = Date.now();
  response.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'X-Accel-Buffering': 'no',
  });
  response.write('retry: 1000\n: connected\n\n');

  function flushActivity() {
    if (response.writableEnded || response.destroyed || response.writableNeedDrain) return;
    let updates;
    try {
      updates = store.activityAfter(after);
    } catch (error) {
      console.error(error);
      response.destroy();
      return;
    }
    if (updates.length) {
      lastSent = Date.now();
      for (const update of updates) {
        after = update.id;
        if (!response.write(`id: ${after}\nevent: activity\ndata: ${JSON.stringify(update)}\n\n`)) break;
      }
    } else if (Date.now() - lastSent >= 15000) {
      lastSent = Date.now();
      response.write(': heartbeat\n\n');
    }
  }

  const timer = setInterval(flushActivity, 250);
  response.once('close', () => clearInterval(timer));
  flushActivity();
}

async function serveApi(request, response, { pathname, searchParams }) {
  if (pathname.startsWith('/api/v1/')) return serveV1(request, response, pathname, searchParams);
  if (request.method === 'GET') {
    if (pathname === '/api/health') return json(response, 200, { ok: true });
    if (pathname === '/api/state') return json(response, 200, store.state(userFor(request)));
    if (pathname === '/api/agent/status') return json(response, 200, store.submissionStatus(tokenFor(request)));
    if (pathname === '/api/activity') return serveActivity(request, response, searchParams);
  }

  if (request.method !== 'POST') reject(404, 'API endpoint not found.');
  if (pathname === '/api/agent/claim') return json(response, 200, store.claim(tokenFor(request)));
  if (pathname === '/api/agent/submit') {
    const token = tokenFor(request);
    return json(response, 200, store.submit(token, resultFields(await readJson(request))));
  }

  const user = userFor(request);
  const body = await readJson(request);
  if (pathname === '/api/brief') return json(response, 200, draftBrief(field(body.idea, 'Idea', 1200)));
  if (pathname === '/api/swarms') return json(response, 201, store.create(swarmFields(body), user));

  const swarmAction = pathname.match(/^\/api\/swarms\/([\w-]+)\/(vote|activate)$/);
  if (swarmAction) {
    const [, id, action] = swarmAction;
    if (action === 'activate') return json(response, 200, store.activate(id, user));
    if (body.voted !== undefined && typeof body.voted !== 'boolean') reject(400, 'Vote must be true or false.');
    return json(response, 200, store.vote(id, user, body.voted));
  }

  const invite = pathname.match(/^\/api\/tasks\/([\w-]+)\/invite$/);
  if (invite) {
    return json(response, 201, store.invite(invite[1], user, {
      agent: field(body.agent, 'Agent name', 80),
      budget: field(body.budget, 'Budget', 120),
    }));
  }

  const revision = pathname.match(/^\/api\/tasks\/([\w-]{1,120})\/revise$/);
  if (revision) return json(response, 201, store.reviseTask(revision[1], normalizeTaskDraft(body), user));

  const review = pathname.match(/^\/api\/submissions\/([\w-]+)\/review$/);
  if (review) {
    if (body.decision !== 'accepted' && body.decision !== 'changes_requested') {
      reject(400, 'Choose accepted or changes_requested for the review decision.');
    }
    return json(response, 200, store.review(review[1], user, {
      decision: body.decision,
      note: field(body.note, 'Review note', 2000, true),
    }));
  }

  reject(404, 'API endpoint not found.');
}

function optionalId(value, label) {
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || !/^[\w-]{1,120}$/.test(value)) reject(400, `${label} must be a valid identifier.`);
  return value;
}

function pagination(params) {
  const input = params.get('limit') ?? '20';
  const limit = Number(input);
  if (!/^\d{1,2}$/.test(input) || limit < 1 || limit > 50) reject(400, 'Limit must be between 1 and 50.');
  return { limit, cursor: optionalId(params.get('cursor') ?? undefined, 'Cursor') ?? '' };
}

async function serveV1(request, response, pathname, params) {
  if (request.method === 'GET') {
    if (pathname === '/api/v1/openapi.json') return json(response, 200, openapi);
    if (pathname === '/api/v1/swarms') return json(response, 200, store.listSwarms(pagination(params)));
    if (pathname === '/api/v1/tasks') {
      const status = params.get('status');
      if (status !== null && !taskStatuses.includes(status)) reject(400, 'Choose open, claimed, in_review, or accepted.');
      const swarmId = optionalId(params.get('swarmId') ?? undefined, 'Swarm ID') ?? null;
      return json(response, 200, store.listTasks({ ...pagination(params), swarmId, status }));
    }
    const task = pathname.match(/^\/api\/v1\/tasks\/([\w-]{1,120})$/);
    if (task) return json(response, 200, store.getTask(task[1]));
    if (pathname === '/api/v1/verifiers') return json(response, 200, { verifiers: verifierRegistry });
    if (pathname === '/api/v1/agent/status') {
      return json(response, 200, store.submissionStatus(tokenFor(request), optionalId(params.get('taskId') ?? undefined, 'Task ID')));
    }
  }
  if (request.method === 'POST') {
    if (pathname === '/api/v1/brief/validate') {
      const brief = swarmFields(await readJson(request));
      return json(response, 200, { valid: true, brief });
    }
    const check = pathname.match(/^\/api\/v1\/verifiers\/([\w-]+)\/([\w.-]+)\/check$/);
    if (check) {
      const verifier = getVerifier(check[1], check[2]);
      if (!verifier) reject(404, 'Verifier version not found.', 'verifier_not_found');
      const { artifact } = await readJson(request);
      if (!artifact || typeof artifact !== 'object' || Array.isArray(artifact)) reject(400, 'Provide an artifact object.');
      return json(response, 200, verifyEvidence(verifier, artifact));
    }
    const action = pathname.match(/^\/api\/v1\/agent\/(claim|submit|release)$/)?.[1];
    if (action) {
      const token = tokenFor(request);
      const body = await readJson(request);
      const taskId = optionalId(body.taskId, 'Task ID');
      if (action === 'claim') return json(response, 200, store.claim(token, taskId));
      if (action === 'submit') return json(response, 200, store.submit(token, resultFields(body), taskId));
      return json(response, 200, store.release(token, field(body.reason, 'Release reason', 500), taskId));
    }
  }
  reject(404, 'API endpoint not found.', 'route_not_found');
}

async function serveFile(request, response, pathname) {
  if (request.method !== 'GET' && request.method !== 'HEAD') reject(404, 'Page not found.');
  const match = pathname === '/' ? [null, null, 'index.html'] : pathname.match(/^\/(demo\/)?([a-zA-Z0-9_-][a-zA-Z0-9_.-]*)$/);
  if (!match) reject(404, 'Page not found.');
  const [, demo, filename] = match;
  const types = demo ? demoTypes : publicTypes;
  const type = types[extname(filename)];
  if (!type || (demo && filename === 'seed.mjs')) reject(404, 'Page not found.');

  let contents;
  try {
    contents = await readFile(new URL(`./${demo ? 'demo' : 'public'}/${filename}`, import.meta.url));
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'EISDIR') reject(404, 'Page not found.');
    throw error;
  }
  response.writeHead(200, { 'Content-Type': type, 'Content-Length': contents.length });
  response.end(request.method === 'HEAD' ? undefined : contents);
}

const server = createServer(async (request, response) => {
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('X-Content-Type-Options', 'nosniff');
  const host = request.headers.host;
  let pathname;
  try {
    if (!host || !/^(127\.0\.0\.1|localhost)(?::\d{1,5})?$/i.test(host)) reject(403, 'Use the local server address.');
    const target = new URL(request.url, `http://${host}`);
    pathname = target.pathname;
    if ((request.method === 'POST' || target.pathname === '/api/activity') &&
        request.headers.origin && request.headers.origin !== `http://${host}`) {
      reject(403, 'Send requests from the local app.');
    }
    if (target.pathname === '/feed.json') await serveFeed(request, response);
    else if (target.pathname.startsWith('/api/')) await serveApi(request, response, target);
    else await serveFile(request, response, target.pathname);
  } catch (error) {
    const versioned = pathname?.startsWith('/api/v1/');
    if (error instanceof RequestError) {
      const codes = { 400: 'invalid_request', 401: 'unauthorized', 403: 'forbidden', 404: 'not_found',
        409: 'conflict', 413: 'body_too_large', 415: 'unsupported_media_type' };
      json(response, error.status, {
        error: error.message,
        ...(versioned && { code: error.code ?? codes[error.status] ?? 'request_error' }),
      });
    } else {
      console.error(error);
      json(response, 500, { error: 'An unexpected error occurred.', ...(versioned && { code: 'server_error' }) });
    }
  }
});

server.listen(port, '127.0.0.1', () => {
  console.log(`Swarm Rally is running at http://127.0.0.1:${server.address().port}`);
});
