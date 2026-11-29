import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildFeed, readGitHubFeed } from '../public/github-feed.js';
import { pilotSwarm } from '../public/pilot.js';
import { taskIssue } from '../public/swarm-catalog.js';
import { formatIssueBody, normalizeTaskBrief, parseIssueBody } from '../public/task-brief.js';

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
      if (url.endsWith('per_page=100')) return {
        ok: true, headers: new Headers({ Link: '<https://api.github.com/?page=2>; rel="next"' }), json: async () => [{
          number: first.number, state: 'closed', html_url: firstUrl,
          created_at: originalDate, updated_at: secondCheck, closed_at: secondCheck,
        }],
      };
      if (url.includes('&page=2')) return { ok: false };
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
    `https://api.github.com/repos/${pilotSwarm.repo}/issues?state=all&per_page=100&page=2`,
    `https://api.github.com/repos/${pilotSwarm.repo}/issues/${second.number}`,
    `https://api.github.com/repos/${pilotSwarm.repo}/issues/${third.number}`,
  ]);
});

const repoUrl = `https://github.com/${pilotSwarm.repo}`;
const issueUrl = number => `${repoUrl}/issues/${number}`;
const commentUrl = (number, id) => `${issueUrl(number)}#issuecomment-${id}`;
const maintainer = { type: 'User', login: pilotSwarm.owner, avatar_url: 'https://avatars.githubusercontent.com/u/7332016?v=4' };
const solver = { type: 'User', login: 'safe-solver', avatar_url: 'https://example.org/untrusted-avatar' };
const postTime = '2026-11-25T08:00:00Z';
const evidenceTime = '2026-11-25T09:00:00Z';
const decisionTime = '2026-11-25T10:00:00Z';

function issue(number, fields = {}) {
  return {
    number, html_url: issueUrl(number), state: 'open', title: `Live issue number ${number}`,
    created_at: postTime, updated_at: postTime, user: maintainer, ...fields,
  };
}

function comment(number, id, user, body, createdAt, fields = {}) {
  return {
    id, user, body, created_at: createdAt, updated_at: createdAt, html_url: commentUrl(number, id), ...fields,
  };
}

test('discovers eligible demo issues and keeps uncatalogued links on transient read failure', async () => {
  const feed = await readGitHubFeed({
    checkedAt: initialCheck,
    fetchIssue: async () => new Response(JSON.stringify([
      issue(1, { assignees: [solver, { type: 'Bot', login: 'dependabot' }] }),
      issue(2, { labels: [{ name: 'rally:in-review' }], assignees: [solver] }),
      issue(3, { state: 'closed', comments: 0 }),
      issue(4, { body: 'PRIVATE-NOT-EXPORTED' }),
      issue(5, { user: solver, labels: [{ name: 'rally:ready' }] }),
      issue(6, { user: solver }),
      issue(7, { pull_request: {} }),
      issue(8, { html_url: 'https://github.com/wrong/public/issues/8' }),
    ])),
  });
  assert.deepEqual(feed.tasks.map(task => [task.id, task.stage]), [
    [pilotSwarm.tasks[0].id, 'claimed'], [pilotSwarm.tasks[1].id, 'in_review'],
    [pilotSwarm.tasks[2].id, 'closed'], ['issue-4', 'open'], ['issue-5', 'open'],
  ]);
  assert.equal(feed.tasks[0].title, 'Live issue number 1');
  assert.deepEqual(feed.tasks[0].assignees, [{ login: solver.login }]);
  assert.deepEqual(feed.tasks[3].author, { login: maintainer.login, avatarUrl: maintainer.avatar_url });
  assert.equal(feed.tasks[3].summary, '');
  assert.doesNotMatch(JSON.stringify(feed), /PRIVATE-NOT-EXPORTED|untrusted-avatar/);
  assert.equal(feed.tasks[2].acceptance, null);

  const failed = await readGitHubFeed({ fallback: feed, checkedAt: secondCheck, fetchIssue: async () => new Response(null, { status: 503 }) });
  assert.deepEqual(failed, feed);
  const unlisted = await readGitHubFeed({
    fallback: feed, checkedAt: secondCheck,
    fetchIssue: async () => new Response(JSON.stringify([issue(5, { user: solver })])),
  });
  assert.deepEqual(unlisted.tasks, []);
  assert.deepEqual(unlisted.activity, []);
  assert.equal(unlisted.checkedCount, 0);
  assert.equal(unlisted.checkedAt, secondCheck);
});

test('credits one distinct contributor for an owner decision on the exact closed issue evidence', async () => {
  const issueNumber = 1;
  const submissions = [
    comment(issueNumber, 10, solver, 'The output of the work.', evidenceTime),
    comment(issueNumber, 11, maintainer, `Rally accepted: ${commentUrl(issueNumber, 10)}`, decisionTime, { author_association: 'OWNER' }),
    comment(issueNumber, 12, { type: 'User', login: 'other-solver' }, 'Other evidence.', evidenceTime),
    comment(issueNumber, 13, solver, `Rally accepted: ${commentUrl(issueNumber, 12)}`, decisionTime, { author_association: 'COLLABORATOR' }),
    comment(issueNumber, 14, maintainer, `Rally accepted: ${commentUrl(2, 12)}`, decisionTime, { author_association: 'OWNER' }),
  ];
  const calls = [];
  const fetchIssue = async url => {
    calls.push(url);
    return new Response(JSON.stringify(url.includes('/comments') ? submissions : [
      issue(issueNumber, { state: 'closed', comments: submissions.length, closed_at: decisionTime }),
      issue(2, { state: 'closed', comments: 1 }),
      issue(3, { comments: 9 }),
    ]));
  };
  const feed = await readGitHubFeed({ checkedAt: initialCheck, fetchIssue });
  assert.deepEqual(feed.tasks.map(task => task.stage), ['accepted', 'closed', 'open']);
  assert.deepEqual(feed.tasks[0].acceptance, {
    contributor: { login: solver.login },
    judge: { login: maintainer.login, avatarUrl: maintainer.avatar_url },
    evidenceUrl: commentUrl(1, 10), decisionUrl: commentUrl(1, 11),
    at: '2026-11-25T10:00:00.000Z', submittedAt: '2026-11-25T09:00:00.000Z',
  });
  assert.equal(feed.activity.filter(event => event.kind === 'accepted').length, 1);
  assert.doesNotMatch(JSON.stringify(feed), /The output of the work/);
  assert.equal(calls.filter(url => url.includes('/comments')).length, 1);
});

test('handles new evidence edits, author self-credit, and owner self-credit without treating closure as acceptance', async () => {
  const issueNumber = 1;
  const author = { type: 'User', login: 'task-author' };
  const editedAt = '2026-11-25T11:00:00Z';
  const ownerDecision = { author_association: 'OWNER' };
  const accept = (id, evidenceId, at = decisionTime) =>
    comment(issueNumber, id, maintainer, `Rally accepted: ${commentUrl(issueNumber, evidenceId)}`, at, ownerDecision);
  const submissions = [
    comment(issueNumber, 10, solver, 'Revised contribution.', evidenceTime, { updated_at: editedAt }),
    comment(issueNumber, 11, author, 'Task author evidence.', evidenceTime),
    comment(issueNumber, 12, maintainer, 'Maintainer evidence.', evidenceTime),
    accept(13, 10),
    accept(14, 11),
    accept(15, 12),
  ];
  const fetchIssue = async url => new Response(JSON.stringify(url.includes('/comments') ? submissions : [
    issue(issueNumber, { state: 'closed', user: author, comments: submissions.length }),
  ]));
  const unknown = await readGitHubFeed({ checkedAt: initialCheck, fetchIssue });
  assert.equal(unknown.tasks[0].stage, 'closed');
  assert.equal(unknown.tasks[0].acceptance, null);

  submissions.push(accept(16, 10, '2026-11-25T12:00:00Z'));
  const resolved = await readGitHubFeed({ checkedAt: secondCheck, fetchIssue });
  assert.equal(resolved.tasks[0].stage, 'accepted');
  assert.equal(resolved.tasks[0].acceptance.decisionUrl, commentUrl(issueNumber, 16));
  assert.equal(resolved.tasks[0].acceptance.submittedAt, '2026-11-25T11:00:00.000Z');
});

test('formats a task draft as Markdown and roundtrips literal content without adding headings', () => {
  const draft = normalizeTaskBrief({
    title: '  Check the new screen ',
    outcome: 'Read the public result.\r\n\r\n### Budget\nLiteral <script> & **stars** and \\slashes.',
    budget: '  10 minutes ',
    judge: '@maintainer or workflow CI',
    check: 'Looks the same at 320px.',
    evidence: 'Report the results for query + % (two values).',
  });
  assert.equal(draft.title, 'Check the new screen');
  assert.equal(draft.budget, '10 minutes');
  const { title, ...brief } = draft;
  const body = formatIssueBody(draft);
  assert.deepEqual(parseIssueBody(body), brief);
  assert.equal(body.split('\n').filter(line => line === '### Budget').length, 1);
  assert.match(body, /^<!-- swarm-rally-task:v1 -->\n\n### Outcome/);
  assert.equal(parseIssueBody(body.replace('### Judge', '### Unknown')), null);
  assert.equal(parseIssueBody(body.replace('> 10 minutes', 'Unquoted text')), null);
  assert.equal(parseIssueBody(body.replace('> 10 minutes', '> ' + 'x'.repeat(80))), null);
  assert.throws(() => normalizeTaskBrief({ ...draft, evidence: '   ' }), /Expected evidence is required/);
  assert.throws(() => normalizeTaskBrief({ ...draft, budget: '10 minutes\nanother line' }), /Budget must be on one line/);
});

test('publishes only the recognized draft fields and preserves curated issue links', async () => {
  const draft = {
    title: 'Compare the issue status',
    outcome: 'Keep the issue state accurate.',
    budget: '10 minutes',
    judge: '@maintainer',
    check: 'Compare the view with the issue.',
    evidence: 'Post a screenshot of the source.',
  };
  const feed = await readGitHubFeed({
    checkedAt: initialCheck,
    fetchIssue: async () => new Response(JSON.stringify([
      issue(1, { body: 'Legacy body remains on GitHub.' }),
      issue(4, { title: draft.title, body: formatIssueBody(draft) }),
      issue(5, { body: 'Unstructured text remains on GitHub.' }),
    ])),
  });
  assert.equal(feed.tasks[0].id, pilotSwarm.tasks[0].id);
  assert.equal(feed.tasks[0].summary, pilotSwarm.tasks[0].instructions);
  assert.equal(feed.tasks[0].brief, null);
  const { title, ...brief } = draft;
  assert.equal(feed.tasks[1].title, title);
  assert.equal(feed.tasks[1].summary, brief.outcome);
  assert.deepEqual(feed.tasks[1].brief, brief);
  assert.equal(feed.tasks[2].brief, null);
  assert.doesNotMatch(JSON.stringify(feed), /swarm-rally-task:v1|remains on GitHub/);
});

test('links to the latest evidence from an assignee during review and keeps thread fallback available', async () => {
  const labels = [{ name: 'rally:in-review' }];
  const comments = [
    comment(1, 10, solver, 'Rally evidence:\nFirst result.', evidenceTime),
    comment(1, 11, solver, 'Rally evidence:\nReview this result.', decisionTime),
    comment(1, 12, maintainer, 'Rally evidence:\nNot the assigned contributor.', decisionTime),
    comment(1, 13, solver, 'Rally evidence:\n    ', decisionTime),
    comment(1, 14, solver, 'Rally evidence:\nAnother issue.', decisionTime, { html_url: commentUrl(2, 14) }),
    comment(1, 15, solver, 'An ordinary discussion comment.', decisionTime),
  ];
  const fetched = [];
  const feed = await readGitHubFeed({
    checkedAt: initialCheck,
    fetchIssue: async url => {
      fetched.push(url);
      if (url.includes('/issues/1/comments')) return new Response(JSON.stringify(comments));
      if (url.includes('/issues/2/comments')) return new Response(null, { status: 503 });
      return new Response(JSON.stringify([
        issue(1, { labels, assignees: [solver], comments: comments.length }),
        issue(2, { labels, assignees: [solver], comments: 1 }),
        issue(3, { assignees: [solver], comments: 1 }),
        issue(4, { labels, comments: 1 }),
      ]));
    },
  });
  assert.equal(feed.tasks[0].stage, 'in_review');
  assert.equal(feed.tasks[0].reviewEvidenceUrl, commentUrl(1, 11));
  assert.equal(feed.tasks[1].stage, 'in_review');
  assert.equal(feed.tasks[1].url, issueUrl(2));
  assert.equal(feed.tasks[1].reviewEvidenceUrl, null);
  assert.equal(feed.tasks[2].reviewEvidenceUrl, null);
  assert.equal(feed.tasks[3].reviewEvidenceUrl, null);
  assert.equal(fetched.filter(url => url.includes('/comments')).length, 2);
  assert.doesNotMatch(JSON.stringify(feed), /Review this result/);
});
