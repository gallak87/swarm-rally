import { swarms, taskIssue, taskRepo, validateCatalog } from './swarm-catalog.js';
import { parseIssueBody } from './task-brief.js';

const loginPattern = /^[a-z0-9][a-z0-9-]{0,38}$/i;
const avatarPattern = /^https:\/\/avatars\.githubusercontent\.com\/u\/[1-9]\d*(?:\?v=\d+)?$/;
const pageSize = 100;
const maxPages = 3;

function githubTimestamp(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(value)) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  const normalized = date.toISOString();
  return value === normalized || value === normalized.replace('.000Z', 'Z') ? normalized : null;
}

function account(user) {
  if (user?.type !== 'User' || typeof user.login !== 'string' || !loginPattern.test(user.login)) return null;
  return { login: user.login, ...(typeof user.avatar_url === 'string' && avatarPattern.test(user.avatar_url) && { avatarUrl: user.avatar_url }) };
}

function issueNumber(url, repo) {
  const prefix = `https://github.com/${repo}/issues/`.toLowerCase();
  if (typeof url !== 'string' || !url.toLowerCase().startsWith(prefix)) return null;
  const suffix = url.slice(prefix.length);
  const number = Number(suffix);
  return /^[1-9]\d*$/.test(suffix) && Number.isSafeInteger(number) ? number : null;
}

function issueComments(comments, url, issue) {
  const records = new Map();
  for (const comment of comments) {
    if (!Number.isSafeInteger(comment?.id) || comment.id < 1 || typeof comment.body !== 'string') continue;
    const link = `${url}#issuecomment-${comment.id}`;
    if (typeof comment.html_url !== 'string' || comment.html_url.toLowerCase() !== link.toLowerCase()) continue;
    const person = account(comment.user);
    const at = githubTimestamp(comment.created_at);
    const edit = githubTimestamp(comment.updated_at);
    if (person && at && (!issue.createdAt || issue.createdAt <= at)) {
      const updatedAt = edit && edit >= at ? edit : at;
      records.set(link.toLowerCase(), { link, id: comment.id, person, at, updatedAt, body: comment.body, association: comment.author_association });
    }
  }
  return records;
}

function acceptedResult(records, owner, issue) {
  const ownerLogin = owner.toLowerCase();
  const authorLogin = issue.author?.login.toLowerCase();
  const decisions = [...records.values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || b.id - a.id);
  for (const decision of decisions) {
    if (decision.person.login.toLowerCase() !== ownerLogin || decision.association !== 'OWNER') continue;
    const target = decision.body.split(/\r?\n/, 1)[0].trim().match(/^Rally accepted: (\S+)$/)?.[1];
    const evidence = target && records.get(target.toLowerCase());
    const contributorLogin = evidence?.person.login.toLowerCase();
    if (!evidence || !evidence.body.trim() || evidence.id >= decision.id || evidence.at > decision.at || evidence.updatedAt > decision.updatedAt ||
        contributorLogin === ownerLogin || contributorLogin === authorLogin) continue;
    return {
      contributor: evidence.person,
      judge: decision.person,
      evidenceUrl: evidence.link,
      decisionUrl: decision.link,
      at: decision.updatedAt,
      submittedAt: evidence.updatedAt,
    };
  }
  return null;
}

function reviewEvidence(records, assignees) {
  const assigned = new Set(assignees.map(person => person.login.toLowerCase()));
  const submissions = [...records.values()].sort((a, b) => b.at.localeCompare(a.at) || b.id - a.id);
  for (const { person, body, link } of submissions) {
    if (!assigned.has(person.login.toLowerCase())) continue;
    const [marker, ...evidence] = body.split(/\r?\n/);
    if (marker.trim() === 'Rally evidence:' && evidence.some(line => line.trim())) return link;
  }
  return null;
}

async function fetchGitHubIssues({
  projects = swarms, token, ownRepository, fetchIssue = fetch, checkedAt = new Date().toISOString(),
  includeUncatalogued = false,
} = {}) {
  validateCatalog(projects);
  const repositories = new Map();

  function repository(repo) {
    if (!repositories.has(repo)) repositories.set(repo, { tasks: new Map() });
    return repositories.get(repo);
  }

  for (const project of projects) {
    repository(project.repo).owner = project.owner;
    for (const task of project.tasks) {
      repository(taskRepo(project, task)).tasks.set(task.number, taskIssue(project, task));
    }
  }

  const checked = await Promise.all([...repositories].map(async ([repo, { tasks, owner }]) => {
    const headers = { Accept: 'application/vnd.github+json' };
    if (token && repo.toLowerCase() === ownRepository?.toLowerCase()) headers.Authorization = `Bearer ${token}`;
    const statuses = new Map();
    const reviewCandidates = new Map();

    function record(issue) {
      const number = issueNumber(issue?.html_url, repo);
      if (!number || issue.number !== number || issue.pull_request || (issue.state !== 'open' && issue.state !== 'closed')) return;
      const author = account(issue.user);
      const labels = Array.isArray(issue.labels) ? issue.labels.map(label => typeof label === 'string' ? label : label?.name) : [];
      const autoListed = includeUncatalogued && owner &&
        (author?.login.toLowerCase() === owner.toLowerCase() || labels.includes('rally:ready'));
      const issueUrl = tasks.get(number) ?? (autoListed ? `https://github.com/${repo}/issues/${number}` : null);
      if (!issueUrl) return;
      const status = { state: issue.state, checkedAt };
      const createdAt = githubTimestamp(issue.created_at);
      const updatedAt = githubTimestamp(issue.updated_at);
      const closedAt = issue.state === 'closed' ? githubTimestamp(issue.closed_at) : null;
      if (createdAt) status.createdAt = createdAt;
      if (updatedAt) status.updatedAt = updatedAt;
      if (closedAt) status.closedAt = closedAt;
      if (typeof issue.title === 'string' && issue.title.trim()) status.title = issue.title.trim().slice(0, 256);
      const brief = parseIssueBody(issue.body);
      if (brief) status.brief = brief;
      if (author) status.author = author;
      if (Array.isArray(issue.assignees)) status.assignees = issue.assignees.map(account).filter(Boolean);
      if (labels.includes('rally:in-review')) status.inReview = true;
      const closed = status.state === 'closed';
      const canReadReview = !closed && status.inReview && status.assignees?.length > 0;
      if (owner && Number.isInteger(issue.comments) &&
          ((closed && issue.comments >= 2) || (canReadReview && issue.comments >= 1))) {
        reviewCandidates.set(issueUrl, { number, status, closed });
      } else if (owner && closed) status.acceptance = null;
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

    async function pages(path, visit, paginate = true) {
      for (let page = 1; page <= maxPages; page++) {
        const { data, link } = await request(page === 1 ? path : `${path}&page=${page}`);
        if (!Array.isArray(data)) return false;
        visit(data);
        if (!link?.includes('rel="next"')) return true;
        if (!paginate) return false;
      }
      return false;
    }

    let checkedIssues = false;
    const complete = await pages(`?state=all&per_page=${pageSize}`, issues => {
      checkedIssues = true;
      issues.forEach(record);
    }, includeUncatalogued);
    if (!complete && checkedIssues) {
      const missing = [...tasks].filter(([, url]) => !statuses.has(url));
      await Promise.all(missing.map(async ([number]) => {
        const issue = (await request(`/${number}`)).data;
        if (issue?.number === number) record(issue);
      }));
    }

    for (const [url, { number, status, closed }] of reviewCandidates) {
      const comments = [];
      const finished = await pages(`/${number}/comments?per_page=${pageSize}`, entries => comments.push(...entries));
      if (!finished) continue;
      const records = issueComments(comments, url, status);
      if (closed) status.acceptance = acceptedResult(records, owner, status);
      else status.reviewEvidenceUrl = reviewEvidence(records, status.assignees);
    }
    return { repo, complete, statuses: [...statuses] };
  }));

  return {
    issueStatuses: Object.fromEntries(checked.flatMap(entry => entry.statuses)),
    completeRepos: new Set(checked.filter(entry => entry.complete).map(entry => entry.repo)),
    checkedAt,
  };
}

export async function syncGitHubIssues(options) {
  return (await fetchGitHubIssues(options)).issueStatuses;
}

export function buildFeed(issueStatuses = {}, { checkedAt, complete = false } = {}) {
  const [project] = swarms;
  const repoUrl = `https://github.com/${project.repo}`;
  const templates = new Map(project.tasks.map(task => [taskIssue(project, task), task]));
  const urls = new Set([
    ...(complete ? [] : templates.keys()),
    ...Object.keys(issueStatuses).filter(url => issueNumber(url, project.repo)),
  ]);
  const tasks = [...urls].map(url => {
    const task = templates.get(url);
    const status = issueStatuses[url];
    const state = status?.state === 'open' || status?.state === 'closed' ? status.state : null;
    const number = task?.number ?? issueNumber(url, project.repo);
    const assignees = status?.assignees ?? [];
    const inReview = status?.inReview === true || status?.stage === 'in_review';
    const acceptance = state === 'closed' ? status.acceptance ?? null : null;
    let stage = state;
    if (acceptance) stage = 'accepted';
    else if (state === 'open' && inReview) stage = 'in_review';
    else if (state === 'open' && assignees.length) stage = 'claimed';
    return {
      id: task?.id ?? `issue-${number}`,
      number,
      title: status?.title ?? task?.title ?? `Issue #${number}`,
      summary: status?.brief?.outcome ?? task?.instructions ?? '',
      brief: status?.brief ?? null,
      url,
      state,
      stage,
      author: status?.author ?? null,
      assignees,
      acceptance,
      reviewEvidenceUrl: stage === 'in_review' ? status.reviewEvidenceUrl ?? null : null,
      checkedAt: state ? githubTimestamp(status.checkedAt) : null,
      createdAt: state ? githubTimestamp(status.createdAt) : null,
      updatedAt: state ? githubTimestamp(status.updatedAt) : null,
      closedAt: state === 'closed' ? githubTimestamp(status.closedAt) : null,
    };
  }).sort((first, second) => first.number - second.number);
  const activity = tasks.flatMap(task => {
    const acceptedAt = task.acceptance?.at;
    const times = [['opened', task.createdAt], ['accepted', acceptedAt], ['closed', task.closedAt]];
    if (![task.createdAt, task.closedAt, acceptedAt].includes(task.updatedAt)) times.push(['updated', task.updatedAt]);
    return times.filter(([, at]) => at).map(([kind, at]) => ({
      id: `${task.id}:${kind}:${at}`, taskId: task.id, number: task.number, title: task.title, url: task.url, kind, at,
    }));
  }).sort((first, second) => second.at.localeCompare(first.at));
  const checks = tasks.map(task => task.checkedAt).filter(Boolean);
  return {
    repo: project.repo, repoUrl,
    checkedAt: [...checks, githubTimestamp(checkedAt)].filter(Boolean).sort().at(-1) ?? null,
    checkedCount: checks.length, tasks, activity,
  };
}

export async function readGitHubFeed({ fallback, ...options } = {}) {
  const [project] = swarms;
  const { issueStatuses, completeRepos, checkedAt } = await fetchGitHubIssues({ ...options, projects: swarms, includeUncatalogued: true });
  const complete = completeRepos.has(project.repo);
  const previousFeed = fallback?.repo === project.repo ? fallback : null;
  if (Array.isArray(previousFeed?.tasks)) {
    for (const previous of previousFeed.tasks) {
      if (!issueNumber(previous?.url, project.repo) || !previous.checkedAt) continue;
      const current = issueStatuses[previous.url];
      if (!current && !complete) issueStatuses[previous.url] = previous;
      else if (previous.acceptance && current?.state === 'closed' && !Object.hasOwn(current, 'acceptance') &&
          current.updatedAt === previous.updatedAt && current.closedAt === previous.closedAt) {
        current.acceptance = previous.acceptance;
      }
    }
  }
  return buildFeed(issueStatuses, { complete, checkedAt: complete ? checkedAt : previousFeed?.checkedAt });
}
