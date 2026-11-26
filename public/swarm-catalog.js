import { pilotSwarm } from './pilot.js';

export const swarms = [pilotSwarm];
export const hubRepoUrl = 'https://github.com/gallak87/swarm-rally';

const patterns = {
  id: /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
  handle: /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/,
  repo: /^[A-Za-z0-9-]+\/[A-Za-z0-9_][A-Za-z0-9._-]*$/,
  revision: /^[a-f0-9]{40}$/,
  targetBranch: /^[A-Za-z0-9][A-Za-z0-9._/-]{0,159}$/,
};

export function taskRepo(swarm, task) {
  return task.repo ?? swarm.repo;
}

export function taskRevision(swarm, task) {
  return task.revision ?? (taskRepo(swarm, task) === swarm.repo ? swarm.revision : undefined);
}

export function taskIssue(swarm, task) {
  return `https://github.com/${taskRepo(swarm, task)}/issues/${task.number}`;
}

export function submitTarget(swarm, task) {
  return task.submitTo ?? taskIssue(swarm, task);
}

function requireField(valid, description) {
  if (!valid) throw new Error(`Invalid swarm catalog: ${description}.`);
}

function requireText(record, fields, context) {
  for (const field of fields) {
    requireField(typeof record?.[field] === 'string' && record[field].trim(), `${context} needs ${field}`);
  }
}

function requireIds(entries, context) {
  requireField(Array.isArray(entries), `${context} must be a list`);
  const ids = new Set();
  for (const entry of entries) {
    requireField(typeof entry?.id === 'string' && patterns.id.test(entry.id), `${context} needs a stable slug`);
    requireField(!ids.has(entry.id), `${context} duplicates ${entry.id}`);
    ids.add(entry.id);
  }
  return ids;
}

function evidenceLink(link) {
  const url = typeof link === 'string' && URL.parse(link);
  return url?.origin === 'https://github.com' && !url.username && !url.password &&
    /^\/[A-Za-z0-9-]+\/[A-Za-z0-9_][A-Za-z0-9._-]*\/(?:issues|pull)\/[1-9]\d*\/?$/.test(url.pathname);
}

export function validateCatalog(list = swarms) {
  requireIds(list, 'swarm list');
  for (const swarm of list) {
    const context = `swarm ${swarm.id}`;
    requireText(swarm, ['title', 'goal', 'owner', 'repo', 'claim'], context);
    requireField(patterns.handle.test(swarm.owner) && patterns.repo.test(swarm.repo), `${context} needs a GitHub owner and repo`);
    requireField(swarm.paused === undefined || typeof swarm.paused === 'boolean', `${context} has an invalid pause flag`);
    const taskIds = requireIds(swarm.tasks, `${context} tasks`);
    requireIds(swarm.results, `${context} results`);
    const issuePaths = new Set();
    for (const task of swarm.tasks) {
      const name = `task ${swarm.id}/${task.id}`;
      requireText(task, ['title', 'input', 'instructions', 'expectedArtifact', 'check', 'criteria'], name);
      requireField(typeof taskRepo(swarm, task) === 'string' && patterns.repo.test(taskRepo(swarm, task)), `${name} needs a GitHub repo`);
      requireField(typeof taskRevision(swarm, task) === 'string' && patterns.revision.test(taskRevision(swarm, task)), `${name} needs a pinned commit`);
      requireField(Number.isSafeInteger(task.number) && task.number >= 1, `${name} needs an issue number`);
      requireField(Number.isSafeInteger(task.minutes) && task.minutes > 0, `${name} needs a budget in minutes`);
      requireField(task.submitTo === undefined || evidenceLink(task.submitTo), `${name} needs a public GitHub submission link`);
      requireField(task.targetBranch === undefined || (typeof task.targetBranch === 'string' && patterns.targetBranch.test(task.targetBranch)),
        `${name} needs a target branch name`);
      const issue = taskIssue(swarm, task).toLowerCase();
      requireField(!issuePaths.has(issue), `${name} duplicates the source issue`);
      issuePaths.add(issue);
    }
    for (const result of swarm.results) {
      const name = `result ${swarm.id}/${result.id}`;
      requireText(result, ['taskId', 'contributor', 'checker', 'finding', 'url'], name);
      requireField(taskIds.has(result.taskId), `${name} refers to an unknown task`);
      requireField(patterns.handle.test(result.contributor) && patterns.handle.test(result.checker), `${name} needs contributor and verifier handles`);
      requireField(evidenceLink(result.url), `${name} needs a public GitHub issue or pull request link`);
    }
  }
}

export function taskHandoff(swarm, task) {
  return [
    'Swarm Rally task brief v1',
    task.title,
    '',
    `Claim: ${swarm.claim}`,
    `Issue: ${taskIssue(swarm, task)}`,
    `Repository: https://github.com/${taskRepo(swarm, task)}`,
    `Baseline commit: ${taskRevision(swarm, task)}`,
    ...(task.targetBranch ? [`Pull request target branch: ${task.targetBranch}`] : []),
    `Input: ${task.input}`,
    `Budget: ${task.minutes} minutes`,
    '',
    task.instructions,
    '',
    `Evidence: ${task.expectedArtifact}`,
    `Check: ${task.check}`,
    `Pass criteria: ${task.criteria}`,
    `Submit: Post the evidence to ${submitTarget(swarm, task)}. Link a pull request there if the work includes code changes.`,
    '',
    'Work in an approved local checkout after the project owner confirms the claim. Stop at the budget and summarize any blocker. Draft the result for me to approve before posting.',
  ].join('\n');
}
