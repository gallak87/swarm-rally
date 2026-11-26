const defaultOrigin = 'http://127.0.0.1:4173';
const taskToken = /^[A-Za-z0-9_-]{43}$/;
const identifier = /^[a-zA-Z0-9_-]{1,120}$/;

export class RallyError extends Error {
  constructor(message, { status, code, cause } = {}) {
    super(message, { cause });
    this.name = 'RallyError';
    this.status = status;
    this.code = code;
  }
}

export function localOrigin(address = defaultOrigin) {
  const origin = URL.parse(address);
  if (!origin || origin.protocol !== 'http:' || !['127.0.0.1', 'localhost'].includes(origin.hostname)
      || origin.username || origin.password || origin.pathname !== '/' || origin.search || origin.hash) {
    throw new RallyError(`Use a local Swarm Rally origin, such as ${defaultOrigin}.`, { code: 'invalid_origin' });
  }
  origin.hostname = '127.0.0.1';
  return origin.origin;
}

function idSegment(id) {
  if (typeof id !== 'string' || !identifier.test(id)) {
    throw new RallyError('Supply a valid task ID.', { code: 'invalid_task_id' });
  }
  return id;
}

function verifierVersion(version) {
  if (typeof version !== 'string' || !/^[a-zA-Z0-9_.-]{1,120}$/.test(version) || ['.', '..'].includes(version)) {
    throw new RallyError('Supply a valid verifier version.', { code: 'invalid_verifier_version' });
  }
  return version;
}

export function createRallyClient({ origin: address, token, timeoutMs = 10000, fetch: send = globalThis.fetch } = {}) {
  const origin = localOrigin(address);

  async function request(path, { method = 'GET', query, body, scoped = false } = {}) {
    const url = new URL('/api/v1/' + path, origin);
    for (const [key, value] of Object.entries(query ?? {})) {
      if (value !== undefined) url.searchParams.set(key, value);
    }
    const headers = { Accept: 'application/json' };
    if (scoped) {
      if (!taskToken.test(token ?? '')) {
        throw new RallyError('Set RALLY_TASK_TOKEN to the token from your task handoff.', { code: 'token_required' });
      }
      headers.Authorization = `Bearer ${token}`;
    }
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    let response;
    try {
      response = await send(url, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        redirect: 'error',
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (cause) {
      throw new RallyError(`Could not reach Swarm Rally at ${origin}. Check the local server and retry.`, {
        code: 'network_error', cause,
      });
    }
    const data = await response.json().catch(() => null);
    if (!response.ok) {
      const message = data?.detail ?? data?.error ?? `Request failed (HTTP ${response.status}).`;
      throw new RallyError(message, { status: response.status, code: data?.code });
    }
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      throw new RallyError('The local server returned an invalid response.', { code: 'invalid_response' });
    }
    return data;
  }

  return Object.freeze({
    origin,
    listSwarms: ({ limit, cursor } = {}) => request('swarms', { query: { limit, cursor } }),
    listTasks: ({ swarmId, status, limit, cursor } = {}) => request('tasks', { query: { swarmId, status, limit, cursor } }),
    getTask: id => request('tasks/' + idSegment(id)),
    listVerifiers: () => request('verifiers'),
    checkVerifier: (id, version, artifact) => request(`verifiers/${idSegment(id)}/${verifierVersion(version)}/check`, {
      method: 'POST', body: { artifact },
    }),
    validateBrief: brief => request('brief/validate', { method: 'POST', body: brief }),
    claim: taskId => request('agent/claim', { method: 'POST', scoped: true, body: { taskId } }),
    submit: (result, taskId) => request('agent/submit', { method: 'POST', scoped: true, body: { ...result, taskId } }),
    status: taskId => request('agent/status', { scoped: true, query: { taskId } }),
    release: (reason, taskId) => request('agent/release', { method: 'POST', scoped: true, body: { taskId, reason } }),
  });
}
