import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { liveDemoSwarms } from './demo/live-seeds.mjs';
import { demoSwarm } from './demo/seed.mjs';
import { draftBrief } from './lib/brief.mjs';
import { openStore, RequestError, users } from './lib/store.mjs';

const dbPath = process.env.RALLY_DB || fileURLToPath(new URL('./data/swarm-rally.sqlite', import.meta.url));
const store = openStore(dbPath, [demoSwarm, ...liveDemoSwarms]);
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

function reject(status, message) {
  throw new RequestError(status, message);
}

function userFor(request) {
  const id = request.headers['x-rally-user'] ?? 'jules';
  if (!Object.hasOwn(users, id)) reject(401, 'Choose a valid demo account.');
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

function field(value, label, max, optional = false) {
  if (optional && value === undefined) return '';
  if (typeof value !== 'string' || (!optional && !value.trim()) || value.trim().length > max) {
    reject(400, optional ? `${label} must be at most ${max} characters.` : `${label} must be 1–${max} characters.`);
  }
  return value.trim();
}

function resultFields(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) reject(400, 'Provide a result object.');
  return { summary: field(body.summary, 'Summary', 4000), evidence: field(body.evidence, 'Evidence', 4000) };
}

function swarmFields(body) {
  const status = body.status ?? 'idea';
  if (status !== 'idea' && status !== 'active') reject(400, 'Choose idea or active for the swarm status.');
  if (!Array.isArray(body.tasks) || body.tasks.length < 1 || body.tasks.length > 8) {
    reject(400, 'Provide 1–8 starter tasks.');
  }
  return {
    title: field(body.title, 'Title', 120),
    idea: field(body.idea, 'Idea', 1200),
    goal: field(body.goal, 'Goal', 2000),
    inputs: field(body.inputs, 'Inputs', 2000),
    criteria: field(body.criteria, 'Acceptance criteria', 2000),
    status,
    tasks: body.tasks.map((task) => {
      if (!task || typeof task !== 'object' || Array.isArray(task)) reject(400, 'Provide each task as an object.');
      return {
        title: field(task.title, 'Task title', 120),
        description: field(task.description, 'Task description', 2000),
        criteria: field(task.criteria, 'Task success criteria', 2000),
      };
    }),
    exampleResult: body.exampleResult === undefined ? undefined : resultFields(body.exampleResult),
  };
}

function json(response, status, data) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify(data));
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
  try {
    if (!host || !/^(127\.0\.0\.1|localhost)(?::\d{1,5})?$/i.test(host)) reject(403, 'Use the local server address.');
    const target = new URL(request.url, `http://${host}`);
    if ((request.method === 'POST' || target.pathname === '/api/activity') &&
        request.headers.origin && request.headers.origin !== `http://${host}`) {
      reject(403, 'Send requests from the local app.');
    }
    if (target.pathname.startsWith('/api/')) await serveApi(request, response, target);
    else await serveFile(request, response, target.pathname);
  } catch (error) {
    if (error instanceof RequestError) {
      json(response, error.status, { error: error.message });
    } else {
      console.error(error);
      json(response, 500, { error: 'An unexpected error occurred.' });
    }
  }
});

server.listen(port, '127.0.0.1', () => {
  console.log(`Swarm Rally is running at http://127.0.0.1:${server.address().port}`);
});
