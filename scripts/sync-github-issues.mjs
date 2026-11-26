import { swarms, taskIssue, taskRepo, validateCatalog } from '../public/swarm-catalog.js';

export async function syncGitHubIssues({
  projects = swarms, token, ownRepository, fetchIssue = fetch, checkedAt = new Date().toISOString(),
} = {}) {
  validateCatalog(projects);
  const requests = new Map();
  for (const project of projects) {
    for (const task of project.tasks) {
      requests.set(taskIssue(project, task), [taskRepo(project, task), task.number]);
    }
  }
  const checked = await Promise.all([...requests].map(async ([issueUrl, [repo, number]]) => {
    const headers = { Accept: 'application/vnd.github+json' };
    if (token && repo.toLowerCase() === ownRepository?.toLowerCase()) headers.Authorization = `Bearer ${token}`;
    try {
      const response = await fetchIssue(`https://api.github.com/repos/${repo}/issues/${number}`, {
        headers, redirect: 'error', signal: AbortSignal.timeout(4500),
      });
      if (!response.ok) return null;
      const issue = await response.json();
      if (issue.pull_request || issue.number !== number || (issue.state !== 'open' && issue.state !== 'closed')
        || issue.html_url?.toLowerCase() !== issueUrl.toLowerCase()) return null;
      return [issueUrl, { state: issue.state, checkedAt }];
    } catch {
      return null;
    }
  }));
  return Object.fromEntries(checked.filter(Boolean));
}
