import assert from 'node:assert/strict';
import { test } from 'node:test';
import { syncGitHubIssues } from '../scripts/sync-github-issues.mjs';
import { pilotSwarm } from '../public/pilot.js';
import { taskHandoff, taskIssue, validateCatalog } from '../public/swarm-catalog.js';

function crossRepoSwarm() {
  const swarm = structuredClone(pilotSwarm);
  swarm.tasks[0].repo = 'contributor/catalog-fixture';
  swarm.tasks[0].revision = 'a'.repeat(40);
  swarm.tasks[0].submitTo = 'https://github.com/contributor/catalog-fixture/pull/42';
  swarm.tasks[0].targetBranch = 'qa/next';
  return swarm;
}

test('a cross-repository task pins its own revision and points at its submission', () => {
  const swarm = crossRepoSwarm();
  const task = swarm.tasks[0];
  validateCatalog([swarm]);
  const handoff = taskHandoff(swarm, task);
  assert.match(handoff, /Issue: https:\/\/github\.com\/contributor\/catalog-fixture\/issues\/1/);
  assert.match(handoff, /Baseline commit: a{40}/);
  assert.match(handoff, /Pull request target branch: qa\/next/);
  assert.match(handoff, /Submit: Post the evidence to https:\/\/github\.com\/contributor\/catalog-fixture\/pull\/42/);
  assert.match(handoff, /Draft the result for me to approve before posting/);
  delete task.revision;
  assert.throws(() => validateCatalog([swarm]), /pinned commit/);
  task.revision = 'a'.repeat(40);
  task.submitTo = 'javascript:alert(1)';
  assert.throws(() => validateCatalog([swarm]), /public GitHub submission link/);
});

test('catalog rejects ambiguous sources and invalid accepted work links', () => {
  const swarm = structuredClone(pilotSwarm);
  swarm.results = [{
    id: 'sample-result', taskId: swarm.tasks[0].id, contributor: 'volunteer',
    checker: 'maintainer', finding: 'Reproduced the failure in a clean checkout.',
    url: 'https://github.com/gallak87/swarm-rally/issues/1#issuecomment-123',
  }];
  validateCatalog([swarm]);
  swarm.results[0].url = 'https://github.com.evil.example/gallak87/swarm-rally/issues/1#issuecomment-123';
  assert.throws(() => validateCatalog([swarm]), /public GitHub issue or pull request link/);
  swarm.results[0].url = 'https://github.com/gallak87/swarm-rally/issues/1#issuecomment-123';
  swarm.tasks[1].number = swarm.tasks[0].number;
  assert.throws(() => validateCatalog([swarm]), /duplicates the source issue/);
});

test('issue snapshot dates a verified state, omits unavailable issues, and scopes the token to the hub repo', async () => {
  const swarm = crossRepoSwarm();
  const checkedAt = '2026-11-26T12:00:00.000Z';
  const calls = [];
  const snapshot = await syncGitHubIssues({
    projects: [swarm], token: 'sample-build-token', ownRepository: 'gallak87/swarm-rally', checkedAt,
    fetchIssue: async (url, options) => {
      calls.push({ url, ...options });
      const number = Number(url.split('/').at(-1));
      if (number === 2) throw new Error('request timed out');
      if (number === 3) return { ok: true, json: async () => ({ number, state: 'open', html_url: 'https://github.com/wrong/issue/issues/3' }) };
      return {
        ok: true,
        json: async () => ({ number, state: 'closed', html_url: taskIssue(swarm, swarm.tasks[0]) }),
      };
    },
  });
  assert.deepEqual(snapshot, { [taskIssue(swarm, swarm.tasks[0])]: { state: 'closed', checkedAt } });
  assert.equal(calls[0].headers.Authorization, undefined);
  assert.equal(calls[1].headers.Authorization, 'Bearer sample-build-token');
  assert.ok(calls.every(call => call.url.startsWith('https://api.github.com/repos/') && call.redirect === 'error'));
  assert.ok(!JSON.stringify(snapshot).includes('sample-build-token'));
});
