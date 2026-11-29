import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildFeed, readGitHubFeed } from '../public/github-feed.js';
import { pilotSwarm } from '../public/pilot.js';
import { taskIssue } from '../public/swarm-catalog.js';

const initialCheck = '2026-11-26T12:00:00.000Z';
const secondCheck = '2026-11-26T12:05:00.000Z';

test('without a GitHub check the task links remain available and state and activity are unknown', () => {
  const feed = buildFeed();
  assert.equal(feed.repo, pilotSwarm.repo);
  assert.equal(feed.repoUrl, `https://github.com/${pilotSwarm.repo}`);
  assert.equal(feed.checkedCount, 0);
  assert.equal(feed.checkedAt, null);
  assert.deepEqual(feed.activity, []);
  assert.deepEqual(feed.tasks.map(task => task.url), pilotSwarm.tasks.map(task => taskIssue(pilotSwarm, task)));
  for (const { state, checkedAt, createdAt, updatedAt, closedAt } of feed.tasks) {
    assert.deepEqual([state, checkedAt, createdAt, updatedAt, closedAt], Array(5).fill(null));
  }
});

test('GitHub dates produce ordered activity without inventing updates or accepting invalid dates', async () => {
  const [first, second, third] = pilotSwarm.tasks;
  const feed = await readGitHubFeed({
    checkedAt: initialCheck,
    fetchIssue: async () => ({ ok: true, json: async () => [
      {
        number: first.number, state: 'closed', html_url: taskIssue(pilotSwarm, first),
        created_at: '2026-11-25T07:13:00Z', updated_at: '2026-11-26T10:00:00Z', closed_at: '2026-11-26T10:00:00Z',
      },
      {
        number: second.number, state: 'open', html_url: taskIssue(pilotSwarm, second),
        created_at: '2026-11-25T08:03:00Z', updated_at: '2026-11-26T10:10:00Z',
      },
      {
        number: third.number, state: 'open', html_url: taskIssue(pilotSwarm, third),
        created_at: '2026-02-30T09:20:00Z', updated_at: 'never', closed_at: '2026-11-26T11:45:00Z',
      },
    ] }),
  });
  assert.equal(feed.checkedCount, 3);
  assert.equal(feed.checkedAt, initialCheck);
  assert.equal(feed.tasks[0].closedAt, '2026-11-26T10:00:00.000Z');
  assert.equal(feed.tasks[2].state, 'open');
  assert.equal(feed.tasks[2].closedAt, null);
  assert.deepEqual(feed.activity.map(({ taskId, kind }) => [taskId, kind]), [
    [second.id, 'updated'], [first.id, 'closed'], [second.id, 'opened'], [first.id, 'opened'],
  ]);
});

test('refresh updates valid reads and preserves their previous state and dates on partial failure', async () => {
  const [first, second, third] = pilotSwarm.tasks;
  const firstUrl = taskIssue(pilotSwarm, first);
  const secondUrl = taskIssue(pilotSwarm, second);
  const originalDate = '2026-11-25T09:20:00.000Z';
  const fallback = buildFeed({
    [firstUrl]: { state: 'open', checkedAt: initialCheck, createdAt: originalDate, updatedAt: originalDate },
    [secondUrl]: { state: 'open', checkedAt: initialCheck, createdAt: originalDate, updatedAt: originalDate },
  });
  const requests = [];
  const feed = await readGitHubFeed({
    fallback,
    checkedAt: secondCheck,
    fetchIssue: async url => {
      requests.push(url);
      if (url.includes('?')) return {
        ok: true, headers: new Headers({ Link: '<https://api.github.com/?page=2>; rel="next"' }), json: async () => [{
          number: first.number, state: 'closed', html_url: firstUrl,
          created_at: originalDate, updated_at: secondCheck, closed_at: secondCheck,
        }],
      };
      const number = Number(url.split('/').at(-1));
      if (number === second.number) throw new Error('request timed out');
      if (number === third.number) return { ok: false };
      throw new Error(`Unexpected second request for #${number}`);
    },
  });
  assert.equal(feed.checkedCount, 2);
  assert.equal(feed.checkedAt, secondCheck);
  assert.equal(feed.tasks[0].state, 'closed');
  assert.deepEqual(feed.tasks[1], fallback.tasks[1]);
  assert.equal(feed.tasks[2].state, null);
  assert.equal(feed.activity[0].kind, 'closed');
  assert.equal(feed.activity.filter(event => event.taskId === second.id).length, 1);
  assert.equal(feed.activity.filter(event => event.taskId === third.id).length, 0);
  assert.deepEqual(requests, [
    `https://api.github.com/repos/${pilotSwarm.repo}/issues?state=all&per_page=100`,
    `https://api.github.com/repos/${pilotSwarm.repo}/issues/${second.number}`,
    `https://api.github.com/repos/${pilotSwarm.repo}/issues/${third.number}`,
  ]);
});
