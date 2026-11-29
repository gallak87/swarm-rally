import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';

const serverPath = fileURLToPath(new URL('../server.mjs', import.meta.url));
const mcpPath = fileURLToPath(new URL('../scripts/rally-mcp.mjs', import.meta.url));

async function start(t) {
  const server = spawn(process.execPath, [serverPath], {
    env: { ...process.env, PORT: '0', RALLY_DB: ':memory:', RALLY_DEMO: '1' },
  });
  t.after(async () => {
    if (server.exitCode !== null || server.signalCode !== null) return;
    const closed = once(server, 'close');
    server.kill();
    await closed;
  });
  let stderr = '';
  return new Promise((resolve, reject) => {
    server.stderr.on('data', chunk => { stderr += chunk.toString(); });
    server.stdout.on('data', chunk => {
      const origin = chunk.toString().match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
      if (origin) resolve(origin);
    });
    server.once('error', reject);
    server.once('exit', code => reject(new Error(`Local server exited (${code}): ${stderr.trim()}`)));
  });
}

async function connect(t, origin, { token, writes = Boolean(token), mode = 'legacy' } = {}) {
  const mcp = new Client({ name: 'swarm-rally-test', version: '1.0.0' });
  await mcp.connect(new StdioClientTransport({
    command: process.execPath,
    args: [mcpPath, '--origin', origin, ...(writes ? ['--enable-writes'] : [])],
    env: token ? { RALLY_TASK_TOKEN: token } : {},
    stderr: 'inherit',
  }), { mode });
  t.after(() => mcp.close());
  return mcp;
}

async function use(mcp, name, args) {
  const result = await mcp.callTool({ name, arguments: args });
  assert.notEqual(result.isError, true, JSON.stringify(result.content));
  return result.structuredContent;
}

test('MCP stdio read tools discover the verification task with the modern protocol', { timeout: 10000 }, async t => {
  const origin = await start(t);
  const mcp = await connect(t, origin, { mode: 'modern' });
  const { tools } = await mcp.listTools();
  assert.deepEqual(tools.map(tool => tool.name).sort(), ['get_submission_status', 'get_task', 'list_tasks']);
  const { tasks } = await use(mcp, 'list_tasks', { swarmId: 'verification-practice', status: 'open', limit: 1 });
  assert.equal(tasks.length, 1);
  const brief = await use(mcp, 'get_task', { taskId: tasks[0].id });
  assert.equal(brief.verifier.id, 'figure-2-values');
  assert.equal(brief.verifier.version, '1');
  assert.equal(brief.status, 'open');
  assert.equal(brief.submissions, undefined);
});

test('MCP stdio honors task scope and returns the same accepted verification receipt on retry', { timeout: 10000 }, async t => {
  const origin = await start(t);
  const taskId = 'verify-figure-2-values';
  const invite = await fetch(origin + '/api/tasks/' + taskId + '/invite', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ agent: 'MCP fixture check', budget: '15 minutes' }),
  });
  const { token } = await invite.json();
  assert.equal(invite.status, 201);
  const mcp = await connect(t, origin, { token });
  const { tools } = await mcp.listTools();
  assert.ok(tools.find(tool => tool.name === 'claim_task'));
  const denied = await mcp.callTool({ name: 'claim_task', arguments: { taskId: 'figure-2-trends' } });
  assert.equal(denied.isError, true);
  assert.equal(JSON.parse(denied.content[0].text).code, 'wrong_task');
  const claim = await use(mcp, 'claim_task', { taskId });
  assert.equal(claim.task.id, taskId);
  assert.equal(claim.budget, '15 minutes');
  const artifact = JSON.parse(await readFile(new URL('../demo/figure-2-values.v1.json', import.meta.url), 'utf8'));
  const args = { taskId, summary: 'Synthetic table', evidence: 'Bundled table rerun', artifact };
  const receipt = await use(mcp, 'submit_result', args);
  assert.equal(receipt.status, 'accepted');
  assert.equal(receipt.verification.verdict, 'pass');
  assert.match(receipt.verification.artifactDigest, /^sha256:[a-f0-9]{64}$/);
  assert(!JSON.stringify(receipt).includes(token));
  assert.deepEqual(await use(mcp, 'submit_result', args), receipt);
  assert.deepEqual(await use(mcp, 'get_submission_status', { taskId }), receipt);
  const reader = await connect(t, origin, { token, writes: false, mode: 'modern' });
  const { tools: readTools } = await reader.listTools();
  assert.deepEqual(readTools.map(tool => tool.name).sort(), ['get_submission_status', 'get_task', 'list_tasks']);
  assert.deepEqual(await use(reader, 'get_submission_status', { taskId }), receipt);
  const wrongReceipt = await reader.callTool({ name: 'get_submission_status', arguments: { taskId: 'figure-2-trends' } });
  assert.equal(wrongReceipt.isError, true);
  assert.equal(JSON.parse(wrongReceipt.content[0].text).code, 'wrong_task');
  const state = await (await fetch(origin + '/api/state')).json();
  const swarm = state.swarms.find(swarm => swarm.id === 'verification-practice');
  assert.equal(swarm.leaderboard[0].acceptedCount, 1);
});
