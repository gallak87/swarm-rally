import { readFile, stat } from 'node:fs/promises';
import { parseArgs } from 'node:util';

const defaultOrigin = 'http://127.0.0.1:4173';
const help = `Swarm Rally agent client

  node scripts/rally-agent.mjs claim [--origin ${defaultOrigin}]
  node scripts/rally-agent.mjs submit --result result.json [--origin ${defaultOrigin}]
  node scripts/rally-agent.mjs status [--origin ${defaultOrigin}]

Set RALLY_TASK_TOKEN from your task handoff. Claim prints the task brief and
budget. Give submit a JSON file with summary and evidence strings. Status
checks the review decision for that same submission. Commands print JSON.
You can repeat a claim or resend the same result with the same token.`;

function localOrigin(address) {
  const origin = URL.parse(address);
  if (!origin || origin.protocol !== 'http:' || !['127.0.0.1', 'localhost'].includes(origin.hostname)
      || origin.username || origin.password || origin.pathname !== '/' || origin.search || origin.hash) {
    throw new Error(`Use a local Swarm Rally origin, such as ${defaultOrigin}.`);
  }
  origin.hostname = '127.0.0.1';
  return origin;
}

async function readResult(path) {
  const info = await stat(path);
  if (!info.isFile() || info.size > 256 * 1024) {
    throw new Error('The result must be a regular JSON file no larger than 256 KiB.');
  }
  const contents = await readFile(path, 'utf8');
  let result;
  try {
    result = JSON.parse(contents);
  } catch {
    throw new Error('The result file must contain valid JSON.');
  }
  const { summary, evidence } = result ?? {};
  if (![summary, evidence].every(value => typeof value === 'string' && value.trim() && value.trim().length <= 4000)) {
    throw new Error('The result needs summary and evidence strings of 1–4,000 characters each.');
  }
  return { summary: summary.trim(), evidence: evidence.trim() };
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      help: { type: 'boolean', short: 'h' },
      origin: { type: 'string', default: defaultOrigin },
      result: { type: 'string' },
    },
  });
  if (values.help || process.argv.length === 2) {
    console.log(help);
    return;
  }
  const [action] = positionals;
  if (positionals.length !== 1 || !['claim', 'submit', 'status'].includes(action)) {
    throw new Error('Choose claim, submit, or status. Run with --help for usage.');
  }
  if (action === 'submit' && !values.result) throw new Error('Submit requires --result <file>.');
  if (action !== 'submit' && values.result !== undefined) throw new Error('--result is only used with submit.');

  const origin = localOrigin(values.origin);
  const token = process.env.RALLY_TASK_TOKEN;
  if (!/^[A-Za-z0-9_-]{43}$/.test(token ?? '')) {
    throw new Error('Set RALLY_TASK_TOKEN to the token from your task handoff.');
  }
  const headers = { Accept: 'application/json', Authorization: `Bearer ${token}` };
  const body = action === 'submit' ? JSON.stringify(await readResult(values.result)) : undefined;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const request = {
    method: action === 'status' ? 'GET' : 'POST',
    headers,
    body,
    redirect: 'error',
    signal: AbortSignal.timeout(10000),
  };
  let response;
  try {
    response = await fetch(new URL(`/api/agent/${action}`, origin), request);
  } catch {
    throw new Error(`Could not complete ${action} at ${origin.origin}. Check the local server and retry with the same token.`);
  }
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Error(data?.error || `Request failed (HTTP ${response.status}).`);
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error('The local server returned an invalid response.');
  }
  console.log(JSON.stringify(data, null, 2));
}

main().catch(error => {
  console.error(`rally-agent: ${error.message}`);
  process.exitCode = 1;
});
