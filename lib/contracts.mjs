import { getVerifier } from './verifiers.mjs';

export class RequestError extends Error {
  constructor(status, message, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function ensure(condition, status, message, code) {
  if (!condition) throw new RequestError(status, message, code);
}

export const taskStatuses = ['open', 'claimed', 'in_review', 'accepted'];

export function field(value, label, max, optional = false) {
  if (optional && value === undefined) return '';
  const normalized = typeof value === 'string' ? value.trim() : null;
  ensure(normalized !== null && (optional || normalized.length > 0) && normalized.length <= max,
    400, optional ? `${label} must be at most ${max} characters.` : `${label} must be 1–${max} characters.`);
  return normalized;
}

function object(value, label) {
  ensure(value && typeof value === 'object' && !Array.isArray(value), 400, `Provide ${label} as an object.`);
  return value;
}

const sourceFields = {
  repository: 500,
  revision: 160,
  input: 500,
  submitTo: 500,
  check: 2000,
  expectedArtifact: 1000,
  budget: 120,
};

function sourceFieldsFor(value) {
  if (value === undefined) return undefined;
  const source = object(value, 'task source');
  const normalized = {};
  for (const [name, input] of Object.entries(source)) {
    ensure(Object.hasOwn(sourceFields, name), 400, `Unknown task source field ${name}.`);
    const value = field(input, name, sourceFields[name]);
    if (name === 'repository') {
      const repo = URL.parse(value);
      ensure(repo?.protocol === 'https:' && !repo.username && !repo.password, 400, 'Use an HTTPS repository URL without credentials.');
    }
    normalized[name] = value;
  }
  return normalized;
}

function pinVerifier(value) {
  if (value === undefined) return undefined;
  const request = object(value, 'verifier selection');
  ensure(typeof request.id === 'string' && typeof request.version === 'string', 400, 'Choose a verifier ID and version.');
  const verifier = getVerifier(request.id, request.version);
  ensure(verifier && verifier.retired !== true, 400, 'Choose a version from the verifier registry.');
  ensure(request.inputDigest === undefined || request.inputDigest === verifier.inputDigest,
    400, 'The verifier input digest must match the registry.');
  ensure(request.autoAccept === undefined || typeof request.autoAccept === 'boolean',
    400, 'Verifier autoAccept must be true or false.');
  return { ...verifier, autoAccept: request.autoAccept === true };
}

export function normalizeTaskDraft(request) {
  const task = object(request, 'each task');
  const source = sourceFieldsFor(task.source);
  const verifier = pinVerifier(task.verifier);
  return {
    title: field(task.title, 'Task title', 120),
    description: field(task.description, 'Task description', 2000),
    criteria: field(task.criteria, 'Task success criteria', 2000),
    ...(source && { source }),
    ...(verifier && { verifier }),
  };
}

export function resultFields(body) {
  object(body, 'a result');
  const result = { summary: field(body.summary, 'Summary', 4000), evidence: field(body.evidence, 'Evidence', 4000) };
  if (Object.hasOwn(body, 'artifact')) result.artifact = object(body.artifact, 'artifact');
  return result;
}

export function swarmFields(body) {
  const status = body.status ?? 'idea';
  ensure(status === 'idea' || status === 'active', 400, 'Choose idea or active for the swarm status.');
  ensure(Array.isArray(body.tasks) && body.tasks.length >= 1 && body.tasks.length <= 8, 400, 'Provide 1–8 starter tasks.');
  const tasks = body.tasks.map(normalizeTaskDraft);
  ensure(body.exampleResult === undefined || !tasks[0].verifier, 400,
    'A verification task needs a checked submission before it can be accepted.');
  return {
    title: field(body.title, 'Title', 120),
    idea: field(body.idea, 'Idea', 1200),
    goal: field(body.goal, 'Goal', 2000),
    inputs: field(body.inputs, 'Inputs', 2000),
    criteria: field(body.criteria, 'Acceptance criteria', 2000),
    status: body.status ?? 'idea',
    tasks,
    exampleResult: body.exampleResult === undefined ? undefined : resultFields(body.exampleResult),
  };
}

// Explicit depth and finite numbers keep artifact comparisons deterministic.
export function canonicalArtifact(value, depth = 0) {
  ensure(depth <= 16, 400, 'Evidence artifact nesting is too deep.');
  if (typeof value === 'number') ensure(Number.isFinite(value), 400, 'Evidence numbers must be finite.');
  if (Array.isArray(value)) return `[${value.map(item => canonicalArtifact(item, depth + 1)).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map(key =>
      `${JSON.stringify(key)}:${canonicalArtifact(value[key], depth + 1)}`).join(',')}}`;
  }
  return JSON.stringify(value);
}
