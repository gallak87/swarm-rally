import { taskStatuses } from './contracts.mjs';

const text = { type: 'string' };
const id = { ...text, pattern: '^[A-Za-z0-9_-]{1,120}$' };
const timestamp = { ...text, format: 'date-time' };
const artifact = { type: 'object', additionalProperties: true };
const ref = name => ({ $ref: '#/components/schemas/' + name });
const object = (properties, required = Object.keys(properties)) => ({ type: 'object', properties, required });
const array = items => ({ type: 'array', items });
const body = (schema, required = true) => ({
  required,
  content: { 'application/json': { schema } },
});
const response = (schema, description = 'Success') => ({
  description,
  content: { 'application/json': { schema } },
});
const errorDescriptions = {
  400: 'Invalid request',
  401: 'Missing, invalid, or expired task token',
  403: 'Outside the task token scope',
  404: 'Task, verifier, or receipt unavailable',
  409: 'Claim unavailable, released, or conflicting retry',
  413: 'Request body exceeds 256 KiB',
  415: 'Use JSON for request bodies',
};
const errors = (...statuses) => Object.fromEntries(statuses.map(status => [
  status, response(ref('Error'), errorDescriptions[status]),
]));
const query = (name, schema) => ({ name, in: 'query', schema });
const path = (name, schema) => ({ name, in: 'path', required: true, schema });
const pagination = [
  query('limit', { type: 'integer', minimum: 1, maximum: 50, default: 20 }),
  { ...query('cursor', id), description: 'Use nextCursor from the previous page with the same filters.' },
];
const authorization = [{ taskToken: [] }];
const verdict = { type: 'string', enum: ['pass', 'fail', 'inconclusive'] };
const verificationOutput = {
  verdict,
  summary: text,
  checks: array(object({ id: text, verdict, detail: text })),
};
const sourceFields = {
  repository: { ...text, format: 'uri', maxLength: 500, description: 'HTTPS URL without credentials.' },
  revision: { ...text, maxLength: 160 },
  input: { ...text, maxLength: 500 },
  submitTo: { ...text, maxLength: 500 },
  check: { ...text, maxLength: 2000 },
  expectedArtifact: { ...text, maxLength: 1000 },
  budget: { ...text, maxLength: 120 },
};
const verifierSelection = object({
  id,
  version: text,
  inputDigest: text,
  autoAccept: { type: 'boolean', default: false },
}, ['id', 'version']);
const taskStatus = { type: 'string', enum: taskStatuses };
const taskDraft = object({
  title: { ...text, minLength: 1, maxLength: 120 },
  description: { ...text, minLength: 1, maxLength: 2000 },
  criteria: { ...text, minLength: 1, maxLength: 2000 },
  source: ref('TaskSource'),
  verifier: verifierSelection,
}, ['title', 'description', 'criteria']);
const taskRef = object({ taskId: id }, []);
const resultFields = {
  summary: { ...text, minLength: 1, maxLength: 4000 },
  evidence: { ...text, minLength: 1, maxLength: 4000 },
  artifact,
};

export const openapi = {
  openapi: '3.1.0',
  info: { title: 'Swarm Rally local agent API', version: '1.0.0',
    description: 'Loopback-only prototype. Request a scoped task token through the workspace handoff. Agent mutations deduplicate by that token.' },
  servers: [{ url: '/api/v1' }],
  paths: {
    '/openapi.json': {
      get: { operationId: 'getOpenApi', responses: { 200: response({ type: 'object' }) } },
    },
    '/swarms': {
      get: {
        operationId: 'listSwarms',
        parameters: pagination,
        responses: {
          200: response(object({ swarms: array(ref('SwarmSummary')), nextCursor: { type: ['string', 'null'] } })),
          ...errors(400),
        },
      },
    },
    '/tasks': {
      get: {
        operationId: 'listTasks',
        description: 'Discover tasks in active swarms. Filter by swarm and effective status.',
        parameters: [...pagination, query('swarmId', id), query('status', taskStatus)],
        responses: {
          200: response(object({ tasks: array(ref('TaskBrief')), nextCursor: { type: ['string', 'null'] } })),
          ...errors(400),
        },
      },
    },
    '/tasks/{taskId}': {
      get: {
        operationId: 'getTask',
        parameters: [path('taskId', id)],
        responses: { 200: response(ref('TaskBrief')), ...errors(404) },
      },
    },
    '/brief/validate': {
      post: {
        operationId: 'validateBrief',
        description: 'Normalize a draft without publishing it. Use the local workspace to publish the reviewed brief.',
        requestBody: body(ref('SwarmDraft')),
        responses: { 200: response(object({ valid: { const: true }, brief: { type: 'object' } })), ...errors(400, 413, 415) },
      },
    },
    '/verifiers': {
      get: {
        operationId: 'listVerifiers',
        responses: { 200: response(object({ verifiers: array(ref('VerifierManifest')) })) },
      },
    },
    '/verifiers/{id}/{version}/check': {
      post: {
        operationId: 'dryRunVerifier',
        description: 'Run the registered check without touching a task or awarding credit.',
        parameters: [path('id', id), path('version', text)],
        requestBody: body(object({ artifact })),
        responses: { 200: response(ref('VerificationOutput')), ...errors(400, 404, 413, 415) },
      },
    },
    '/agent/claim': {
      post: {
        operationId: 'claimTask',
        security: authorization,
        description: 'Repeat an active claim with the same token to retrieve the original lease without extending it. A finished claim returns a conflict.',
        requestBody: body(taskRef, false),
        responses: {
          200: response(object({ task: ref('TaskBrief'), budget: text, claimExpiresAt: timestamp })),
          ...errors(400, 401, 403, 409, 413, 415),
        },
      },
    },
    '/agent/submit': {
      post: {
        operationId: 'submitResult',
        security: authorization,
        description: 'Send identical evidence under the same token while its lease is valid to receive the same submission ID and current decision. Different evidence under that token conflicts.',
        requestBody: body(object({ taskId: id, ...resultFields }, ['summary', 'evidence'])),
        responses: { 200: response(ref('Receipt')), ...errors(400, 401, 403, 409, 413, 415) },
      },
    },
    '/agent/status': {
      get: {
        operationId: 'getSubmissionStatus',
        security: authorization,
        description: 'Read the token’s submission receipt, including its review decision, for seven days after submission.',
        parameters: [query('taskId', id)],
        responses: { 200: response(ref('Receipt')), ...errors(400, 401, 403, 404) },
      },
    },
    '/agent/release': {
      post: {
        operationId: 'releaseTask',
        security: authorization,
        description: 'Return an actively claimed task to the board. Identical release retries return the same receipt until the original lease expires.',
        requestBody: body(object({
          taskId: id,
          reason: { ...text, minLength: 1, maxLength: 500 },
        }, ['reason'])),
        responses: {
          200: response(object({ taskId: id, status: { const: 'released' }, reason: text })),
          ...errors(400, 401, 403, 409, 413, 415),
        },
      },
    },
  },
  components: {
    securitySchemes: { taskToken: { type: 'http', scheme: 'bearer' } },
    schemas: {
      Owner: object({ id, name: text }),
      Error: object({ error: text, code: text }),
      SwarmSummary: object({ id, title: text, goal: text, owner: ref('Owner'), isSample: { type: 'boolean' } }),
      TaskSource: { ...object(sourceFields, []), additionalProperties: false },
      TaskBrief: object({
        schemaVersion: { const: 1 }, revision: { type: 'integer', minimum: 1 },
        id, title: text, description: text, criteria: text, status: { type: 'string', enum: [...taskStatuses, 'superseded'] },
        swarmId: id, swarmTitle: text, goal: text, inputs: text, acceptanceCriteria: text,
        owner: ref('Owner'), isSample: { type: 'boolean' },
        source: ref('TaskSource'), verifier: ref('VerifierManifest'), supersedes: id, supersededBy: id,
      }, ['schemaVersion', 'revision', 'id', 'title', 'description', 'criteria', 'status', 'swarmId',
        'swarmTitle', 'goal', 'inputs', 'acceptanceCriteria', 'owner', 'isSample']),
      SwarmDraft: object({
        title: { ...text, maxLength: 120 }, idea: { ...text, maxLength: 1200 },
        goal: { ...text, maxLength: 2000 }, inputs: { ...text, maxLength: 2000 },
        criteria: { ...text, maxLength: 2000 },
        tasks: { ...array(taskDraft), minItems: 1, maxItems: 8 },
        status: { type: 'string', enum: ['idea', 'active'], default: 'idea' },
        exampleResult: object(resultFields, ['summary', 'evidence']),
      }, ['title', 'idea', 'goal', 'inputs', 'criteria', 'tasks']),
      VerifierManifest: object({
        id, version: text, name: text, claim: text, inputUrl: text, inputDigest: text,
        artifactSchema: { type: 'object' },
        exampleArtifactUrl: text, generateCommand: text,
        examples: array(object({ verdict, detail: text })),
        autoAccept: { type: 'boolean' },
      }, ['id', 'version', 'name', 'claim', 'inputUrl', 'inputDigest', 'artifactSchema']),
      VerificationOutput: object(verificationOutput),
      VerificationReceipt: object({
        ...verificationOutput,
        verifierId: id,
        verifierVersion: text,
        inputDigest: text,
        taskRevision: { type: 'integer' },
        artifactDigest: { type: ['string', 'null'] },
        checkedAt: timestamp,
      }),
      Receipt: object({
        submissionId: id,
        status: { type: 'string', enum: ['pending', 'accepted', 'changes_requested'] },
        reviewNote: text,
        verification: ref('VerificationReceipt'),
      }, ['submissionId', 'status']),
    },
  },
};
