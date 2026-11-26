#!/usr/bin/env node
import { readFile, stat } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { createRallyClient } from '../client/index.mjs';

const help = `Swarm Rally agent client

  rally-agent swarms list [--limit n] [--cursor id]
  rally-agent tasks list [--swarm id] [--status open] [--limit n] [--cursor id]
  rally-agent task pull <id>
  rally-agent verifiers list
  rally-agent verifier check --verifier id --version n --artifact table.json
  rally-agent brief validate --file draft.json
  rally-agent claim [--task id]
  rally-agent submit --result result.json [--artifact table.json] [--task id]
  rally-agent status [--task id]
  rally-agent release --reason "why the task is blocked" [--task id]

Run from a checkout with node scripts/rally-agent.mjs in place of rally-agent.
Commands print JSON. Use --origin for a different local port.
Set RALLY_TASK_TOKEN from your handoff for claim, submit, status, and release.
Keep the token private. Repeat a claim or resend identical evidence with the
same token if the response was interrupted.`;

async function readObject(path, label) {
  if (!path) throw new Error(`Supply ${label} as a JSON file.`);
  const info = await stat(path);
  if (!info.isFile() || info.size > 256 * 1024) {
    throw new Error(`${label} must be a regular JSON file no larger than 256 KiB.`);
  }
  const text = await readFile(path, 'utf8');
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error(`${label} must contain valid JSON.`);
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error(`${label} must contain a JSON object.`);
  }
  return data;
}

async function readResult(resultPath, artifactPath) {
  const { summary, evidence, artifact } = await readObject(resultPath, 'The result');
  if (![summary, evidence].every(value => typeof value === 'string' && value.trim() && value.trim().length <= 4000)) {
    throw new Error('The result needs summary and evidence strings of 1–4,000 characters each.');
  }
  if (artifactPath && artifact !== undefined) throw new Error('Supply the artifact in the result or with --artifact.');
  return {
    summary: summary.trim(),
    evidence: evidence.trim(),
    artifact: artifactPath ? await readObject(artifactPath, 'The artifact') : artifact,
  };
}

const common = new Set(['help', 'origin']);
const actions = {
  'swarms list': { options: ['limit', 'cursor'], run: (client, values) => client.listSwarms(values) },
  'tasks list': {
    options: ['swarm', 'status', 'limit', 'cursor'],
    run: (client, { swarm, ...values }) => client.listTasks({ swarmId: swarm, ...values }),
  },
  'task pull': { argument: true, run: (client, _, id) => client.getTask(id) },
  'verifiers list': { run: client => client.listVerifiers() },
  'verifier check': {
    options: ['verifier', 'version', 'artifact'],
    run: async (client, values) => {
      if (!values.verifier || !values.version) throw new Error('Check requires --verifier <id> and --version <version>.');
      return client.checkVerifier(values.verifier, values.version, await readObject(values.artifact, 'The artifact'));
    },
  },
  'brief validate': {
    options: ['file'],
    run: async (client, values) => client.validateBrief(await readObject(values.file, 'The draft')),
  },
  claim: { options: ['task'], run: (client, values) => client.claim(values.task) },
  submit: {
    options: ['result', 'artifact', 'task'],
    run: async (client, values) => {
      if (!values.result) throw new Error('Submit requires --result <file>.');
      return client.submit(await readResult(values.result, values.artifact), values.task);
    },
  },
  status: { options: ['task'], run: (client, values) => client.status(values.task) },
  release: {
    options: ['task', 'reason'],
    run: (client, values) => {
      if (!values.reason?.trim()) throw new Error('Release requires --reason <text>.');
      return client.release(values.reason, values.task);
    },
  },
};

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      help: { type: 'boolean', short: 'h' },
      origin: { type: 'string' },
      result: { type: 'string' },
      artifact: { type: 'string' },
      task: { type: 'string' },
      swarm: { type: 'string' },
      status: { type: 'string' },
      cursor: { type: 'string' },
      limit: { type: 'string' },
      file: { type: 'string' },
      reason: { type: 'string' },
      verifier: { type: 'string' },
      version: { type: 'string' },
    },
  });
  if (values.help || process.argv.length === 2) {
    console.log(help);
    return;
  }
  const [group, command, id] = positionals;
  const key = command ? `${group} ${command}` : group;
  const action = Object.hasOwn(actions, key) ? actions[key] : null;
  if (!action || (action.argument ? positionals.length !== 3 : Boolean(id))) {
    throw new Error('Choose a valid command. Run with --help for usage.');
  }
  const unexpected = Object.keys(values).find(key => !common.has(key) && !action.options?.includes(key));
  if (unexpected) throw new Error(`--${unexpected} is unavailable for ${key}.`);
  const client = createRallyClient({ origin: values.origin, token: process.env.RALLY_TASK_TOKEN });
  const data = await action.run(client, values, id);
  console.log(JSON.stringify(data, null, 2));
}

main().catch(error => {
  console.error(`rally-agent: ${error.message}`);
  process.exitCode = 1;
});
