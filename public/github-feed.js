import { swarms, taskIssue, taskRepo, validateCatalog } from './swarm-catalog.js';

function githubTimestamp(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(value)) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  const normalized = date.toISOString();
  return value === normalized || value === normalized.replace('.000Z', 'Z') ? normalized : null;
}

export async function syncGitHubIssues({
  projects = swarms, token, ownRepository, fetchIssue = fetch, checkedAt = new Date().toISOString(),
} = {}) {
  validateCatalog(projects);
  const repositories = new Map();
  for (const project of projects) {
    for (const task of project.tasks) {
      const repo = taskRepo(project, task);
      if (!repositories.has(repo)) repositories.set(repo, new Map());
      repositories.get(repo).set(task.number, taskIssue(project, task));
    }
  }
  const checked = await Promise.all([...repositories].map(async ([repo, tasks]) => {
    const headers = { Accept: 'application/vnd.github+json' };
    if (token && repo.toLowerCase() === ownRepository?.toLowerCase()) headers.Authorization = `Bearer ${token}`;
    const statuses = new Map();

    function record(issue) {
      const issueUrl = tasks.get(issue?.number);
      if (!issueUrl || issue.pull_request || (issue.state !== 'open' && issue.state !== 'closed')
        || typeof issue.html_url !== 'string' || issue.html_url.toLowerCase() !== issueUrl.toLowerCase()) return;
      const status = { state: issue.state, checkedAt };
      const createdAt = githubTimestamp(issue.created_at);
      const updatedAt = githubTimestamp(issue.updated_at);
      const closedAt = issue.state === 'closed' ? githubTimestamp(issue.closed_at) : null;
      if (createdAt) status.createdAt = createdAt;
      if (updatedAt) status.updatedAt = updatedAt;
      if (closedAt) status.closedAt = closedAt;
      statuses.set(issueUrl, status);
    }

    async function request(path) {
      try {
        const response = await fetchIssue(`https://api.github.com/repos/${repo}/issues${path}`, {
          headers, redirect: 'error', signal: AbortSignal.timeout(4500),
        });
        if (response.ok) return { data: await response.json(), link: response.headers?.get('Link') };
      } catch {
        return {};
      }
      return {};
    }

    const { data, link } = await request('?state=all&per_page=100');
    if (!Array.isArray(data)) return [];
    data.forEach(record);
    if (link?.includes('rel="next"')) {
      const missing = [...tasks].filter(([, url]) => !statuses.has(url));
      await Promise.all(missing.map(async ([number]) => {
        const issue = (await request(`/${number}`)).data;
        if (issue?.number === number) record(issue);
      }));
    }
    return [...statuses];
  }));
  return Object.fromEntries(checked.flat());
}

export function buildFeed(issueStatuses = {}) {
  const [project] = swarms;
  const tasks = project.tasks.map(task => {
    const url = taskIssue(project, task);
    const status = issueStatuses[url];
    const state = status?.state === 'open' || status?.state === 'closed' ? status.state : null;
    return {
      id: task.id,
      number: task.number,
      title: task.title,
      summary: task.instructions,
      url,
      state,
      checkedAt: state ? githubTimestamp(status.checkedAt) : null,
      createdAt: state ? githubTimestamp(status.createdAt) : null,
      updatedAt: state ? githubTimestamp(status.updatedAt) : null,
      closedAt: state === 'closed' ? githubTimestamp(status.closedAt) : null,
    };
  });
  const activity = tasks.flatMap(task => {
    const times = [['opened', task.createdAt], ['closed', task.closedAt]];
    if (task.updatedAt !== task.createdAt && task.updatedAt !== task.closedAt) times.push(['updated', task.updatedAt]);
    return times.filter(([, at]) => at).map(([kind, at]) => ({
      id: `${task.id}:${kind}:${at}`, taskId: task.id, number: task.number, title: task.title, url: task.url, kind, at,
    }));
  }).sort((first, second) => second.at.localeCompare(first.at));
  const checks = tasks.map(task => task.checkedAt).filter(Boolean).sort();
  return {
    repo: project.repo, repoUrl: `https://github.com/${project.repo}`,
    checkedAt: checks.at(-1) ?? null, checkedCount: checks.length, tasks, activity,
  };
}

export async function readGitHubFeed({ fallback, ...options } = {}) {
  const [project] = swarms;
  const statuses = {};
  if (fallback?.repo === project.repo && Array.isArray(fallback.tasks)) {
    for (const task of project.tasks) {
      const url = taskIssue(project, task);
      const previous = fallback.tasks.find(entry => entry?.url === url && entry.checkedAt);
      if (previous) statuses[url] = previous;
    }
  }
  return buildFeed({ ...statuses, ...await syncGitHubIssues({ ...options, projects: swarms }) });
}
