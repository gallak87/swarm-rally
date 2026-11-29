import { bucketTransitions, timelineRanges, transitionLabels } from './timeline.js';
import { buildFeed, readGitHubFeed } from './github-feed.js';
import { swarms as catalog, taskRepo, taskRevision } from './swarm-catalog.js';
import { formatIssueBody, normalizeTaskBrief, taskBriefFields } from './task-brief.js';

(() => {
  const app = document.querySelector('#app');
  const dialog = document.querySelector('#dialog');
  const toast = document.querySelector('#toast');
  const isPreview = document.documentElement.dataset.mode === 'preview';
  const showDeveloperHandoff = !isPreview && new URLSearchParams(location.search).get('dev') === '1';
  const people = { jules: 'Jules Rivera', maya: 'Maya Chen' };
  const storedUser = localStorage.getItem('rally-user');
  let user = Object.hasOwn(people, storedUser) ? storedUser : 'jules';
  let state;
  let startingWorkspace = !isPreview;
  let renderedState;
  let newEvents = [];
  let refreshId = 0;
  let pendingRefreshes = 0;
  let syncedAt;
  let connected = false;
  let stream;
  let streamOpen = false;
  let liveRefreshTimer;
  let timelineRange = 'minute';
  let toastTimer;
  let draft;
  let localVerifiers = [];
  let roughIdea = '';
  let discoverFilter = 'all';
  let sortBy = 'votes';
  let dialogContext;
  let dialogTrigger;
  let feed = buildFeed();
  let feedRequest;
  let feedUnavailable = false;
  let feedQuery = '';
  let feedFilter = 'all';
  let lastFeedCheck = 0;
  let checkingFeed = true;
  let newestFeedUpdate;
  let taskDraft = {};
  let taskIssueDraftUrl;
  const feedFilters = { all: 'All', open: 'Open', in_progress: 'In progress', accepted: 'Accepted', closed: 'Closed' };
  const feedStates = { open: 'Open', claimed: 'Assigned', in_review: 'In review', accepted: 'Accepted', closed: 'Closed' };
  const feedPollMs = 95000;
  const [publicSwarm] = catalog;
  const publicRepoUrl = `https://github.com/${publicSwarm.repo}`;
  const catalogTasks = new Map(publicSwarm.tasks.map(task => [task.id, task]));
  const githubHandle = /^[A-Za-z0-9][A-Za-z0-9-]{0,38}$/;

  const shapes = {
    sun: 'M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10ZM12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5',
    moon: 'M21 13A9 9 0 1 1 11 3a7 7 0 0 0 10 10Z',
    compass: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0ZM15.5 8.5l-2 5-5 2 2-5 5-2Z',
    board: 'M3 4h18v16H3zM3 9h18M9 9v11',
    plus: 'M12 5v14M5 12h14',
    help: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0ZM9.2 8.8a2.8 2.8 0 1 1 4.5 2.2c-1 .7-1.7 1.2-1.7 2.5M12 17h.01',
    chevron: 'm9 6 6 6-6 6',
    refresh: 'M20 8a8 8 0 0 0-14-2L3 9m0-5v5h5m-4 7a8 8 0 0 0 14 2l3-3m0 5v-5h-5',
    up: 'M12 19V5m-5 5 5-5 5 5',
    launch: 'M7 17 17 7M8 7h9v9',
    results: 'M6 3h9l4 4v14H5V3h1Zm8 0v5h5M8 12h8m-8 4h6',
    award: 'M8 3h8v6a4 4 0 1 1-8 0V3Zm0 2H4v2a4 4 0 0 0 4 4m8-6h4v2a4 4 0 0 1-4 4m-4 2v6m-4 2h8',
    target: 'M21 12a9 9 0 1 1-9-9m5 9a5 5 0 1 1-5-5m0 5 7-7m-1-2v3h3',
    check: 'M21 11v1a9 9 0 1 1-5-8m-8 7 4 4 9-9',
    bolt: 'm13 2-9 12h7l-1 8 10-12h-7l1-8Z',
    close: 'm6 6 12 12M18 6 6 18',
    copy: 'M8 8h12v13H8zM16 8V3H3v13h5',
    inbox: 'M4 4h16l2 10v6H2v-6L4 4Zm-2 10h6l2 3h4l2-3h6',
    search: 'M16 10a6 6 0 1 1-12 0 6 6 0 0 1 12 0Zm-1.5 4.5L20 20',
    people: 'M15 21v-2a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v2m4-12a3 3 0 1 0 6 0 3 3 0 0 0-6 0m10-3a3 3 0 0 1 0 6m1 3a4 4 0 0 1 3 4v2',
  };

  const labels = {
    active: 'Active swarm', idea: 'Idea', open: 'Open', claimed: 'Claimed',
    in_review: 'In review', pending: 'Awaiting review', accepted: 'Accepted',
    changes_requested: 'Changes requested', sample: 'Sample data',
  };
  const taskStates = ['open', 'claimed', 'in_review', 'accepted'];
  const taskSourceFields = [
    ['repository', 'Repository URL', 500], ['revision', 'Pinned revision', 160], ['input', 'Required input', 500],
    ['budget', 'Suggested budget', 120], ['expectedArtifact', 'Expected artifact', 1000],
    ['submitTo', 'Submission destination', 500], ['check', 'Check to run', 2000],
  ];
  const syncTime = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit', second: '2-digit' });
  const eventDate = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });
  const relativeTime = new Intl.RelativeTimeFormat(undefined, { numeric: 'always', style: 'short' });
  const cellPositions = [1, 9, 10, 4, 5, 13, 16, 24, 25, 21, 22, 30];

  function activityAge(date, now = Date.now()) {
    const seconds = Math.max(0, Math.floor((now - Date.parse(date)) / 1000));
    if (seconds < 5) return 'just now';
    if (seconds < 60) return relativeTime.format(-seconds, 'second');
    if (seconds < 3600) return relativeTime.format(-Math.floor(seconds / 60), 'minute');
    if (seconds < 86400) return relativeTime.format(-Math.floor(seconds / 3600), 'hour');
    return relativeTime.format(-Math.floor(seconds / 86400), 'day');
  }

  function icon(name) {
    return `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="${shapes[name]}"/></svg>`;
  }

  function escape(value = '') {
    return String(value).replace(/[&<>"']/g, char => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    })[char]);
  }

  function pill(kind, label = labels[kind]) {
    return `<span class="pill ${kind}">${kind === 'active' ? '<i class="dot" aria-hidden="true"></i>' : ''}${escape(label)}</span>`;
  }

  function swarmHref(swarm, tab = 'tasks', task) {
    return `#swarm/${encodeURIComponent(swarm.id)}/${tab}${task ? `/${encodeURIComponent(task.id)}` : ''}`;
  }

  function route() {
    const parts = location.hash.slice(1).split('/').map(part => {
      try { return decodeURIComponent(part); } catch { return ''; }
    });
    const [page = '', swarmId, tab, taskId] = parts;
    if (['hub', 'pilot'].includes(page)) {
      const id = page === 'pilot' ? publicSwarm.id : swarmId;
      if (!id || (page === 'pilot' && !tab)) return { page: 'feed' };
      const project = id === publicSwarm.id ? publicSwarm : null;
      const entry = project && feed.tasks.find(task => task.id === taskId);
      const task = tab === 'task' && entry;
      const result = tab === 'result' && entry?.acceptance && entry;
      const missing = !project || Boolean(tab && !task && !result);
      return { page: 'hub', project, task, result, missing };
    }
    if (page === 'leaderboards' || (page === 'people' && !swarmId)) {
      return { page: 'leaderboards', role: swarmId === 'solvers' ? 'solvers' : 'seekers' };
    }
    if (page === 'people') return { page: 'profile', handle: githubHandle.test(swarmId) ? swarmId : '' };
    if (!isPreview && page === 'swarm') {
      const swarm = state?.swarms.find(candidate => candidate.id === swarmId);
      if (!swarm) return { page: 'discover' };
      return { page: 'swarm', swarm, tab: ['results', 'leaderboard', 'brief'].includes(tab) ? tab : 'tasks', taskId };
    }
    if (page === 'guide' || page === 'post-task') return { page };
    if (!isPreview && ['active', 'leaderboard', 'new'].includes(page)) return { page };
    return { page: !isPreview && ['workspace', 'discover'].includes(page) ? 'discover' : 'feed' };
  }

  async function refreshFeed(manual = false) {
    if (feedRequest) return feedRequest;
    const previous = feed;
    const hadFeedCheck = lastFeedCheck > 0;
    lastFeedCheck = Date.now();
    feedRequest = (async () => {
      try {
        if (manual && isPreview) {
          feed = await readGitHubFeed({ fallback: previous });
          feedUnavailable = feed.checkedAt === previous.checkedAt;
        } else {
          const response = await fetch('./feed.json', { cache: 'no-cache', signal: AbortSignal.timeout(10000) });
          if (!response.ok) throw new Error('Could not check GitHub.');
          feed = await response.json();
          feedUnavailable = false;
        }
        const latest = feed.activity[0];
        if (hadFeedCheck && previous.activity[0] && latest?.id !== previous.activity[0].id) newestFeedUpdate = latest?.id;
      } catch {
        feedUnavailable = true;
      } finally {
        checkingFeed = false;
        if (route().page === 'feed') {
          const focus = document.activeElement;
          const current = document.querySelector('.feed-status');
          if (current) current.outerHTML = feedStatus();
          const activity = document.querySelector('#feed-activity');
          if (activity && JSON.stringify(previous.activity) !== JSON.stringify(feed.activity)) activity.outerHTML = feedActivity();
          if (JSON.stringify(previous.tasks) !== JSON.stringify(feed.tasks)) updateFeedList();
          if (focus && !focus.isConnected) restoreFocus(focus);
        } else if (['hub', 'leaderboards', 'profile'].includes(route().page) && !dialog.open) render(true);
      }
    })();
    try {
      await feedRequest;
    } finally {
      feedRequest = undefined;
    }
  }

  async function api(path, body) {
    const options = { headers: { 'X-Rally-User': user }, signal: AbortSignal.timeout(10000) };
    if (body !== undefined) {
      options.method = 'POST';
      options.headers['Content-Type'] = 'application/json';
      options.body = JSON.stringify(body);
    }
    const response = await fetch(path, options);
    const data = await response.json();
    if (!response.ok) throw new Error(data.detail || data.error || `Request failed (${response.status}).`);
    return data;
  }

  async function refresh() {
    const id = ++refreshId;
    pendingRefreshes++;
    try {
      const next = await api('/api/state');
      if (id !== refreshId) return;
      if (JSON.stringify(next) !== JSON.stringify(state)) state = next;
      connected = true;
      syncedAt = new Date();
    } catch (error) {
      if (id === refreshId) connected = false;
      throw error;
    } finally {
      pendingRefreshes--;
      updateSyncIndicator();
    }
  }

  function syncLabel() {
    return connected ? `${streamOpen ? 'Live' : 'Synced'} · ${syncTime.format(syncedAt)}` : 'Sync unavailable';
  }

  function updateSyncIndicator() {
    const indicator = document.querySelector('.live-indicator');
    if (!indicator) return;
    indicator.classList.toggle('offline', !connected);
    indicator.classList.toggle('streaming', streamOpen && connected);
    indicator.querySelector('span').textContent = syncLabel();
  }

  function connectActivity() {
    if (stream || !('EventSource' in window)) return;
    const cursor = state.activity?.[0]?.id ?? 0;
    stream = new EventSource(`/api/activity?after=${cursor}`);
    stream.onopen = () => {
      streamOpen = true;
      updateSyncIndicator();
      scheduleLiveRefresh();
    };
    stream.onerror = () => {
      streamOpen = false;
      updateSyncIndicator();
    };
    stream.addEventListener('activity', scheduleLiveRefresh);
  }

  function scheduleLiveRefresh() {
    if (liveRefreshTimer || document.hidden) return;
    liveRefreshTimer = setTimeout(() => {
      liveRefreshTimer = undefined;
      if (pendingRefreshes) scheduleLiveRefresh();
      else checkForActivity();
    }, 120);
  }

  function themeButton(button) {
    const light = document.documentElement.dataset.theme === 'light';
    const label = light ? 'Switch to dark mode' : 'Switch to light mode';
    if (button) {
      button.setAttribute('aria-label', label);
      button.title = label;
      button.innerHTML = icon(light ? 'moon' : 'sun');
      return '';
    }
    return `<button type="button" class="icon-button" data-action="theme" title="${label}" aria-label="${label}">${icon(light ? 'moon' : 'sun')}</button>`;
  }

  function announce(message) {
    clearTimeout(toastTimer);
    toast.textContent = message;
    toast.hidden = false;
    toastTimer = setTimeout(() => { toast.hidden = true; }, 4200);
  }

  function navItem(name, target, glyph, active) {
    return `<a href="${target}" class="${active ? 'active' : ''}" ${active ? 'aria-current="page"' : ''}>${icon(glyph)}${name}</a>`;
  }

  function isWorkspace(view = route()) {
    return !['feed', 'hub', 'guide', 'leaderboards', 'profile', 'post-task'].includes(view.page);
  }

  function render(preserveFocus = false) {
    const focus = preserveFocus ? document.activeElement : null;
    const lastEvent = renderedState?.activity?.[0]?.id ?? 0;
    newEvents = renderedState ? (state?.activity ?? []).filter(event => event.id > lastEvent) : [];
    const view = route();
    const workspace = isWorkspace(view);
    const isMine = view.swarm?.createdBy === user;
    const section = { discover: 'Overview', active: 'Active swarms', swarm: view.swarm?.status === 'idea' ? 'Idea' : 'Active swarms', leaderboard: 'Leaderboard', new: 'New swarm', guide: 'How it works', hub: 'Swarm feed', feed: 'Swarm feed', leaderboards: 'Leaderboards', profile: 'Profile', 'post-task': 'Post a task' }[view.page];
    const initials = people[user].split(' ').map(part => part[0]).join('');
    const views = {
      discover: () => discoverPage(),
      active: () => discoverPage(true),
      leaderboard: () => globalLeaderboard(),
      swarm: () => swarmPage(view, isMine),
      new: () => createPage(),
      guide: () => guidePage(),
      hub: () => hubPage(view),
      feed: () => feedPage(),
      leaderboards: () => publicLeaderboards(view.role),
      profile: () => publicProfile(view.handle),
      'post-task': () => postTaskPage(),
    };
    const content = workspace && !state
      ? empty(startingWorkspace || pendingRefreshes ? 'Opening the local workspace…' : 'The local workspace is unavailable. Try refreshing.')
      : views[view.page]();
    document.title = `${view.task?.title ?? view.result?.title ?? view.project?.title ?? view.swarm?.title ?? (view.handle ? `@${view.handle}` : section)} · Swarm Rally`;
    app.innerHTML = `
      <div class="shell${workspace ? '' : ' public-chrome'}">
        <aside class="rail">
          <a class="brand" href="#feed"><span class="brand-icon"><img src="./rally.svg" alt="" width="40" height="40"></span>Swarm Rally</a>
          <nav class="nav" aria-label="Site">
            ${navItem('Feed', '#feed', 'compass', ['feed', 'hub', 'post-task'].includes(view.page))}
            ${navItem('Leaderboards', '#leaderboards/seekers', 'award', ['leaderboards', 'profile'].includes(view.page))}
            ${navItem('How it works', '#guide', 'help', view.page === 'guide')}
            ${isPreview ? '' : navItem('Local workspace', '#workspace', 'board', view.page === 'discover' || view.swarm?.status === 'idea')}
            ${workspace ? `
            ${navItem('Active swarms', '#active', 'board', view.page === 'active' || view.swarm?.status === 'active')}
            ${navItem('Workspace leaderboard', '#leaderboard', 'award', view.page === 'leaderboard')}
            ${navItem('New swarm', '#new', 'plus', view.page === 'new')}
            ` : ''}
          </nav>
          ${workspace ? '' : `<div class="rail-theme">${themeButton()}</div>`}
        </aside>
        <div>
          ${workspace ? `<header class="topbar">
            <div class="breadcrumb"><span>Workspace</span>${icon('chevron')}<strong>${section}</strong></div>
            <div class="top-actions">
              <div class="live-indicator ${connected ? (streamOpen ? 'streaming' : '') : 'offline'}" title="Latest successful sync from the local workspace"><i class="dot" aria-hidden="true"></i><span>${syncLabel()}</span></div>
              <button type="button" class="icon-button" data-action="refresh" title="Refresh activity" aria-label="Refresh activity">${icon('refresh')}</button>
              ${themeButton()}
              <div class="account"><span class="avatar" aria-hidden="true">${initials}</span><label><small>LOCAL IDENTITY</small>
                <select id="identity" aria-label="Local identity">${Object.entries(people).map(([id, name]) => `<option value="${id}" ${id === user ? 'selected' : ''}>${name}</option>`).join('')}</select>
              </label></div>
            </div>
          </header>` : ''}
          <main id="main" class="main" tabindex="-1">${content}</main>
        </div>
      </div>`;
    renderedState = state;
    if (focus && !focus.isConnected) restoreFocus(focus);
  }

  function restoreFocus(previous) {
    const list = [...app.querySelectorAll('a, button, input, textarea, select, summary, [tabindex]')];
    const match = list.find(item => {
      if (previous.id) return item.id === previous.id;
      if (previous.matches('a[href]')) return item.matches('a[href]') && item.href === previous.href;
      if (previous.name) return previous.name === item.name && previous.form?.id === item.form?.id;
      return previous.dataset.action && item.dataset.action === previous.dataset.action && item.dataset.id === previous.dataset.id;
    });
    (match ?? document.querySelector('#main')).focus({ preventScroll: true });
  }

  function voteButton(swarm) {
    const countLabel = `${swarm.votes} ${swarm.votes === 1 ? 'vote' : 'votes'}`;
    if (isPreview) return `<span class="metadata">${countLabel}</span>`;
    return `<button type="button" class="button ${swarm.votedByMe ? 'voted' : ''}" data-action="vote" data-id="${escape(swarm.id)}" aria-pressed="${swarm.votedByMe}" aria-label="Upvote ${escape(swarm.title)}, ${countLabel}">${icon('up')} ${swarm.votes} <span>${swarm.votedByMe ? 'Upvoted' : 'Upvote'}</span></button>`;
  }

  function discoverPage(activeOnly = false) {
    const active = state.swarms.filter(swarm => swarm.status === 'active');
    const counts = taskCounts(active.flatMap(swarm => swarm.tasks));
    const records = state.swarms.map(swarm => ({ swarm, counts: taskCounts(swarm.tasks) }));
    const filter = activeOnly ? 'active' : discoverFilter;
    const sorted = records.filter(({ swarm }) => filter === 'all' || swarm.status === filter);
    const sorters = {
      votes: (a, b) => b.swarm.votes - a.swarm.votes,
      open: (a, b) => (b.swarm.status === 'active' ? b.counts.open : 0) - (a.swarm.status === 'active' ? a.counts.open : 0),
      newest: () => 0,
    };
    sorted.sort((a, b) => sorters[sortBy](a, b) || b.swarm.createdAt.localeCompare(a.swarm.createdAt));
    const rankings = contributorRanks(state.swarms);
    const credited = rankings.reduce((total, row) => total + row.acceptedCount, 0);
    const metrics = [
      ['Active swarms', active.length, 'board'],
      ['Open tasks', counts.open, 'inbox'],
      ['In review', counts.in_review, 'results'],
      ['Credited results', credited, 'award'],
    ];
    return `<header class="dashboard-head">
        <div class="page-head"><h1>${activeOnly ? 'Active swarms' : 'Swarm overview'}</h1><p>${activeOnly ? 'Browse open tasks and their success criteria.' : 'Find open work and follow it from claim to accepted evidence.'}</p></div>
        <div class="dashboard-actions"><a class="button primary" href="#new">${icon('plus')} New swarm</a></div>
      </header>
      ${rallyLive(active)}
      <section class="metric-grid" aria-label="Workspace totals">${metrics.map(([label, value, glyph]) => `
        <article class="panel metric">${icon(glyph)}<span class="metric-label">${label}</span><strong class="metric-value">${value}</strong></article>`).join('')}
      </section>
      ${signalPanels()}
      <div class="dashboard-grid">
        <section class="panel dashboard-card" aria-labelledby="swarm-list-title">
          <div class="dashboard-list-head">
            <h2 id="swarm-list-title">Swarms <span class="count">${sorted.length}</span></h2>
            <label class="sort-control">Sort by <select id="swarm-sort" aria-label="Sort swarms">
              ${Object.entries({ votes: 'Most votes', open: 'Most open tasks', newest: 'Newest' }).map(([value, label]) => `<option value="${value}" ${sortBy === value ? 'selected' : ''}>${label}</option>`).join('')}
            </select></label>
          </div>
          ${activeOnly ? '' : `<div class="discover-filter" role="group" aria-label="Filter swarms">
            ${Object.entries({ all: 'All', active: 'Active', idea: 'Ideas' }).map(([value, text]) => `<button type="button" class="button ${filter === value ? 'active' : ''}" data-action="filter" data-id="${value}" aria-pressed="${filter === value}">${text}</button>`).join('')}
          </div>`}
          <div class="discover-list">${sorted.length ? sorted.map(record => swarmCard(record)).join('') : empty('No swarms in this view yet.')}</div>
        </section>
        <aside class="dashboard-aside" aria-label="Workspace activity">
          ${workloadCard(counts)}
          <section class="panel dashboard-card">
            <div class="dashboard-list-head"><h2>Leaderboard</h2><a class="subtle-link" href="#leaderboard">Full rankings ${icon('chevron')}</a></div>
            ${rankTable(rankings.slice(0, 3), true)}
          </section>
          ${recentResultsCard()}
        </aside>
      </div>`;
  }

  function hubHref(project, segment = '', item) {
    return `#hub/${encodeURIComponent(project.id)}${item ? `/${segment}/${encodeURIComponent(item.id)}` : ''}`;
  }

  function personKey(person) {
    return typeof person?.login === 'string' && githubHandle.test(person.login) ? person.login.toLowerCase() : '';
  }

  function personHref(person) {
    return `#people/${encodeURIComponent(personKey(person))}`;
  }

  function personAvatar(person) {
    const url = /^https:\/\/avatars\.githubusercontent\.com\/u\/[1-9]\d*(?:\?v=\d+)?$/.test(person.avatarUrl) ? person.avatarUrl : '';
    return `<span class="public-avatar" aria-hidden="true">${escape(person.login[0].toUpperCase())}${url ? `<img src="${escape(url)}" alt="" referrerpolicy="no-referrer" loading="lazy">` : ''}</span>`;
  }

  function personLink(person, withAvatar = false) {
    if (!personKey(person)) return '';
    return `<a class="person-link" href="${personHref(person)}">${withAvatar ? personAvatar(person) : ''}<span>@${escape(person.login)}</span></a>`;
  }

  function taskStage(entry) {
    if (entry.acceptance) return 'accepted';
    if (entry.state === 'closed') return 'closed';
    if (entry.state !== 'open') return 'unknown';
    return ['in_review', 'claimed'].includes(entry.stage) ? entry.stage : 'open';
  }

  function taskStatus(entry) {
    const status = taskStage(entry);
    return `<span class="feed-task-state" data-status="${status}"><i class="dot" aria-hidden="true"></i>${feedStates[status] ?? 'Status unknown'}</span>`;
  }

  function matchesTaskStatus(entry, filter) {
    const status = taskStage(entry);
    return filter === 'all' || status === filter || (filter === 'in_progress' && ['claimed', 'in_review'].includes(status));
  }

  function issueHref(entry) {
    return `${publicRepoUrl}/issues/${entry.number}`;
  }

  function canClaim(entry) {
    return !publicSwarm.paused && Number.isSafeInteger(entry.number) && entry.number > 0 && taskStage(entry) === 'open';
  }

  function issueCommentLink(entry, url) {
    const issue = issueHref(entry);
    return typeof url === 'string' && url.startsWith(issue) && /^#issuecomment-[1-9]\d*$/.test(url.slice(issue.length)) ? url : null;
  }

  function acceptedLink(entry, field) {
    return issueCommentLink(entry, entry.acceptance?.[field]) ?? issueHref(entry);
  }

  function taskAction(entry, detail = false) {
    const issue = issueHref(entry);
    const buttonClass = detail ? 'button primary' : 'button';
    const issueLink = `<a class="subtle-link" href="${issue}">View issue #${entry.number} ${icon('launch')}</a>`;
    if (canClaim(entry)) {
      const claim = `<button class="${buttonClass}" type="button" data-action="copy-claim" data-id="${escape(entry.id)}" aria-label="${escape(`Copy claim for ${entry.title}`)}">${icon('copy')} Copy claim</button>`;
      return claim + (detail ? issueLink : '');
    }
    let url = issue;
    let label = detail ? `View issue #${entry.number}` : 'View issue';
    switch (taskStage(entry)) {
      case 'claimed': label = 'Post evidence'; break;
      case 'in_review': {
        const submission = issueCommentLink(entry, entry.reviewEvidenceUrl);
        url = submission ?? issue;
        label = submission ? 'View submission' : 'Open review thread';
        break;
      }
      case 'accepted': {
        const decision = issueCommentLink(entry, entry.acceptance?.decisionUrl);
        if (decision) {
          url = decision;
          label = 'View decision';
        }
        break;
      }
    }
    return `<a class="${buttonClass}" href="${escape(url)}">${label} ${icon('launch')}</a>` + (detail && url !== issue ? issueLink : '');
  }

  function isActivePublicTask(entry) {
    return ['open', 'claimed', 'in_review'].includes(taskStage(entry));
  }

  function publicPeople() {
    const profiles = new Map();
    function register(person) {
      const key = personKey(person);
      if (!key) return null;
      const current = profiles.get(key);
      if (current) {
        if (!current.avatarUrl && person.avatarUrl) current.avatarUrl = person.avatarUrl;
        return current;
      }
      const profile = { login: person.login, avatarUrl: person.avatarUrl, posted: [], assigned: [], accepted: [], received: [] };
      profiles.set(key, profile);
      return profile;
    }
    register({ login: publicSwarm.owner });
    for (const entry of feed.tasks) {
      const seeker = register(entry.author);
      seeker?.posted.push(entry);
      if (entry.state === 'open') {
        for (const assignee of entry.assignees ?? []) register(assignee)?.assigned.push(entry);
      }
      if (!entry.acceptance) continue;
      register(entry.acceptance.judge);
      const solver = register(entry.acceptance.contributor);
      if (!solver || solver === seeker) continue;
      solver.accepted.push(entry);
      seeker?.received.push(entry);
    }
    return profiles;
  }

  function distinctSolvers(profile) {
    return new Set(profile.received.map(entry => personKey(entry.acceptance.contributor))).size;
  }

  function reviewTime(profile) {
    const times = profile.received.map(({ acceptance }) => Date.parse(acceptance.at) - Date.parse(acceptance.submittedAt))
      .filter(time => Number.isFinite(time) && time >= 0).sort((a, b) => a - b);
    if (!times.length) return '—';
    const middle = Math.floor(times.length / 2);
    const minutes = (times[middle] + times[Math.ceil(times.length / 2) - 1]) / 120000;
    if (minutes < 1) return '<1 min';
    if (minutes < 60) return `${Math.round(minutes)} min`;
    if (minutes < 1440) return `${Number((minutes / 60).toFixed(1))} hr`;
    return `${Number((minutes / 1440).toFixed(1))} d`;
  }

  function metric(label, value) {
    return `<div><dt>${label}</dt><dd>${escape(value)}</dd></div>`;
  }

  function publicLeaderboards(role) {
    const seekers = role === 'seekers';
    const profiles = [...publicPeople().values()];
    const entries = profiles.filter(profile => seekers ? profile.posted.length : profile.accepted.length || profile.assigned.length)
      .sort((a, b) => seekers
        ? b.received.length - a.received.length || distinctSolvers(b) - distinctSolvers(a) || a.login.localeCompare(b.login)
        : b.accepted.length - a.accepted.length || a.login.localeCompare(b.login));
    const rows = entries.map((profile, index) => {
      const credit = seekers ? profile.received.length : profile.accepted.length;
      return `<li class="panel public-board-row">
        <div class="public-board-identity"><span class="public-rank">${credit ? `#${index + 1}` : 'Unranked'}</span>${personLink(profile, true)}</div>
        <dl class="public-board-metrics">${seekers
          ? metric('Posted', profile.posted.length) + metric('Accepted', credit) + metric('Solvers', distinctSolvers(profile)) + metric('Median review', reviewTime(profile))
          : metric('Accepted', credit) + metric('Assigned', profile.assigned.length)}</dl>
      </li>`;
    });
    const emptyBoard = seekers ? 'No seekers have posted a task yet.' : 'No solvers have an assignment or an accepted contribution yet.';
    return `<div class="public-people">
      <header class="page-head"><h1>Leaderboards</h1><p>See who shares work, contributes, and follows through.</p></header>
      <nav class="public-board-tabs" aria-label="Leaderboard">
        ${[['seekers', 'Seekers'], ['solvers', 'Solvers']].map(([id, label]) => `<a class="button" href="#leaderboards/${id}"${role === id ? ' aria-current="page"' : ''}>${label}</a>`).join('')}
      </nav>
      <section aria-labelledby="public-board-title">
        <div class="section-header"><h2 id="public-board-title">${seekers ? 'Seekers' : 'Solvers'}</h2></div>
        <p class="public-section-note">${seekers ? 'Ranked by accepted work from others, with distinct solvers as the tiebreaker.' : 'Ranked by accepted contributions.'}</p>
        ${rows.length ? `<ol class="public-board-list">${rows.join('')}</ol>` : empty(checkingFeed ? 'Checking GitHub…' : !feed.checkedAt ? 'GitHub activity is unavailable.' : emptyBoard)}
      </section>
      <p class="public-source-note">Source <a href="${publicRepoUrl}">${escape(publicSwarm.repo)}</a></p>
    </div>`;
  }

  function profileTask(entry, activity) {
    const isAccepted = activity === 'accepted' || activity === 'received';
    const date = isAccepted ? entry.acceptance.at : activity === 'assigned' ? entry.updatedAt : entry.createdAt;
    const summary = activity === 'received'
      ? `Solved by ${personLink(entry.acceptance.contributor)}`
      : activity === 'accepted' && entry.author ? `Posted by ${personLink(entry.author)}` : '';
    return `<li class="public-profile-item">
      <div class="public-profile-item-head">
        <a href="${hubHref(publicSwarm, isAccepted ? 'result' : 'task', entry)}">${escape(entry.title)}</a>
        ${taskStatus(entry)}
      </div>
      <div class="public-profile-item-meta">
        <a href="${issueHref(entry)}">#${entry.number}</a>
        ${date ? `<time data-feed-age datetime="${escape(date)}">${escape(activityAge(date))}</time>` : ''}
        ${summary ? `<span>${summary}</span>` : ''}
        ${isAccepted ? `<a href="${escape(acceptedLink(entry, 'evidenceUrl'))}">Evidence ${icon('launch')}</a>` : ''}
        ${isAccepted && issueCommentLink(entry, entry.acceptance.decisionUrl) ? `<a href="${escape(entry.acceptance.decisionUrl)}">View decision ${icon('launch')}</a>` : ''}
      </div>
    </li>`;
  }

  function profileActivity(title, id, tasks, activity, fallback) {
    const at = item => activity === 'posted' ? item.createdAt : activity === 'assigned' ? item.updatedAt : item.acceptance.at;
    const sorted = [...tasks].sort((a, b) => (at(b) ?? '').localeCompare(at(a) ?? '') || b.number - a.number);
    return `<section aria-labelledby="${id}">
      <div class="section-header"><h2 id="${id}">${title}</h2></div>
      ${sorted.length ? `<ul class="public-profile-list">${sorted.map(entry => profileTask(entry, activity)).join('')}</ul>` : empty(fallback)}
    </section>`;
  }

  function publicProfile(handle) {
    const profile = publicPeople().get(handle.toLowerCase());
    if (!profile) {
      return `<div class="page-head"><h1>${checkingFeed && handle ? 'Looking up profile' : 'Profile unavailable'}</h1>
        <p>${checkingFeed && handle ? 'Checking GitHub activity…' : 'Profiles appear after a person has a role in a public task.'}</p>
        <a class="subtle-link" href="#leaderboards/seekers">Back to the leaderboards</a></div>`;
    }
    const roles = [profile.posted.length ? 'Seeker' : '', profile.accepted.length || profile.assigned.length ? 'Solver' : ''].filter(Boolean);
    const openPosts = profile.posted.filter(isActivePublicTask);
    const closedPosts = profile.posted.filter(entry => taskStage(entry) === 'closed');
    return `<div class="public-people public-profile">
      <a class="subtle-link public-profile-back" href="#leaderboards/seekers">Leaderboards</a>
      <header class="public-profile-head">
        ${personAvatar(profile)}
        <div><h1>@${escape(profile.login)}</h1>
          <p>${roles.length ? roles.join(' · ') : 'Repository maintainer'}</p></div>
        <a class="button" href="https://github.com/${encodeURIComponent(profile.login)}">GitHub ${icon('launch')}</a>
      </header>
      ${feed.checkedAt ? `
        <dl class="panel public-profile-metrics">${metric('Tasks posted', profile.posted.length)}
          ${metric('Accepted contributions', profile.accepted.length)}
          ${profile.posted.length ? metric('Distinct solvers', distinctSolvers(profile)) + metric('Median review', reviewTime(profile)) : ''}</dl>
        ${profile.assigned.length ? profileActivity('Active assignments', 'profile-assigned', profile.assigned, 'assigned') : ''}
        ${openPosts.length ? profileActivity('Open posts', 'profile-posted', openPosts, 'posted') : ''}
        ${!profile.assigned.length && !openPosts.length ? profileActivity('Active work', 'profile-active', [], 'posted', 'No active assignments or open posts.') : ''}
        ${profile.received.length ? profileActivity('Work received', 'profile-received', profile.received, 'received') : ''}
        ${profileActivity('Accepted contributions', 'profile-accepted', profile.accepted, 'accepted', 'No accepted contributions yet.')}
        ${closedPosts.length ? profileActivity('Closed posts', 'profile-closed', closedPosts, 'posted') : ''}
      ` : empty(checkingFeed ? 'Checking GitHub activity…' : 'GitHub activity is unavailable.')}
    </div>`;
  }

  function feedStatus() {
    const checked = feed.checkedAt && Number.isFinite(Date.parse(feed.checkedAt));
    const stale = checked && !isPreview && Date.now() - Date.parse(feed.checkedAt) > 150000;
    const count = filter => feed.tasks.filter(entry => matchesTaskStatus(entry, filter)).length;
    const refreshLabel = isPreview ? 'Check GitHub now' : 'Refresh task status';
    let source = 'GitHub status unavailable';
    if (checkingFeed) source = 'Checking GitHub…';
    else if (checked) {
      if (feedUnavailable || stale) source = 'Last known GitHub status';
      else source = isPreview ? 'GitHub snapshot' : 'GitHub · refreshes automatically';
    }
    return `<aside class="panel feed-status" aria-labelledby="feed-status-title">
      <div class="feed-status-head">
        <h2 id="feed-status-title">Live status</h2>
        <button class="icon-button" type="button" data-action="feed-refresh" title="${refreshLabel}" aria-label="${refreshLabel}">${icon('refresh')}</button>
      </div>
      <p class="feed-source"><i class="dot" aria-hidden="true" data-available="${Boolean(checked && !stale && !feedUnavailable)}"></i>${source}</p>
      ${checked ? `<p class="feed-freshness">Checked <time data-feed-age datetime="${escape(feed.checkedAt)}" title="${escape(new Date(feed.checkedAt).toLocaleString())}">${escape(activityAge(feed.checkedAt))}</time>${feed.checkedCount < feed.tasks.length ? ` · ${feed.checkedCount} of ${feed.tasks.length} tasks` : ''}</p>` : ''}
      <dl class="feed-counts">
        ${Object.entries(feedFilters).filter(([filter]) => filter !== 'all').map(([filter, label]) => metric(label, checked ? count(filter) : '—')).join('')}
        ${checked && count('unknown') ? metric('Unknown', count('unknown')) : ''}
      </dl>
      <a class="subtle-link" href="${publicRepoUrl}">${escape(publicSwarm.repo)} ${icon('launch')}</a>
    </aside>`;
  }

  function feedActivity() {
    const kinds = { opened: 'Opened', updated: 'Updated', closed: 'Closed', accepted: 'Accepted' };
    const tasks = new Map(feed.tasks.map(task => [task.id, task]));
    const events = feed.activity.filter(event => tasks.has(event.taskId) && Object.hasOwn(kinds, event.kind)).slice(0, 5);
    return `<section class="feed-ticker" id="feed-activity" aria-labelledby="feed-activity-title">
      <h2 id="feed-activity-title">Activity</h2>
      ${events.length ? `<div class="feed-ticker-scroll" id="feed-ticker-scroll" tabindex="0" role="region" aria-label="Recent GitHub issue activity">
        <ul>${events.map(event => {
          const task = tasks.get(event.taskId);
          const segment = event.kind === 'accepted' && task.acceptance ? 'result' : 'task';
          return `<li class="${event.id === newestFeedUpdate ? 'new-update' : ''}"><a href="${hubHref(publicSwarm, segment, task)}" aria-label="${escape(`${kinds[event.kind]} issue #${event.number}, ${task.title}`)}">
            <span>${kinds[event.kind]} #${event.number}</span> <time data-feed-age datetime="${escape(event.at)}" title="${escape(new Date(event.at).toLocaleString())}">${escape(activityAge(event.at))}</time>
          </a></li>`;
        }).join('')}</ul>
      </div>` : '<p>GitHub issue updates will appear here.</p>'}
    </section>`;
  }

  function matchingFeedTasks() {
    const terms = feedQuery.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return feed.tasks.filter(entry => {
      if (!matchesTaskStatus(entry, feedFilter)) return false;
      const task = catalogTasks.get(entry.id);
      const keywords = [entry.title, entry.summary, task?.criteria, ...Object.values(entry.brief ?? {}),
        entry.author?.login ? `@${entry.author.login}` : '', publicSwarm.repo, `#${entry.number}`].join(' ').toLowerCase();
      return terms.every(term => keywords.includes(term));
    }).sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? '') || b.number - a.number);
  }

  function feedTask(entry, showRally = true) {
    const task = catalogTasks.get(entry.id);
    const brief = entry.brief;
    const outcome = brief?.outcome ?? entry.summary;
    const budget = brief?.budget ?? (task ? `${task.minutes} min` : '');
    return `<article class="panel feed-task">
      <div class="feed-task-meta">
        ${personLink(entry.author, true)}
        <a href="${issueHref(entry)}" aria-label="${escape(`GitHub issue #${entry.number}, ${entry.title}`)}">#${entry.number}</a>
        ${budget ? `<span class="rich-text">${escape(budget)}</span>` : ''}
        ${taskStatus(entry)}
      </div>
      <h3><a id="feed-task-${escape(entry.id)}" href="${hubHref(publicSwarm, 'task', entry)}">${escape(entry.title)} ${icon('chevron')}</a></h3>
      ${outcome ? `<p class="rich-text">${escape(outcome)}</p>` : ''}
      ${brief ? `<details class="feed-task-brief" id="feed-brief-${escape(entry.id)}">
        <summary id="feed-brief-toggle-${escape(entry.id)}">Acceptance details</summary>
        <dl class="hub-details">
          <div><dt>Judge</dt><dd class="rich-text">${escape(brief.judge)}</dd></div>
          <div><dt>Acceptance check</dt><dd class="rich-text">${escape(brief.check)}</dd></div>
          <div><dt>Expected evidence</dt><dd class="rich-text">${escape(brief.evidence)}</dd></div>
        </dl>
      </details>` : ''}
      <div class="feed-task-actions">
        ${showRally ? `<a class="subtle-link" href="${hubHref(publicSwarm)}">View rally ${icon('chevron')}</a>` : ''}
        ${taskAction(entry)}
      </div>
    </article>`;
  }

  function feedList(entries) {
    if (entries.length) return entries.map(entry => feedTask(entry)).join('');
    return empty(feedFilter !== 'all' && !feed.checkedAt ? 'Check GitHub for current task status.' : 'No tasks match these filters.');
  }

  function updateFeedList() {
    const entries = matchingFeedTasks();
    const list = document.querySelector('#feed-list');
    const expanded = Array.from(list.querySelectorAll('details[open]'), details => details.id);
    list.innerHTML = feedList(entries);
    for (const id of expanded) document.getElementById(id)?.setAttribute('open', '');
    document.querySelector('#feed-count').textContent = `${entries.length} ${entries.length === 1 ? 'task' : 'tasks'}`;
  }

  function feedPage() {
    const entries = matchingFeedTasks();
    return `<div class="feed-grid">
      <header class="feed-head"><div><h1>Swarm feed</h1><p>Find a small task and bring your own agent.</p></div>
        <a class="button primary" href="#post-task">${icon('plus')} Post a task</a></header>
      ${feedStatus()}
      ${feedActivity()}
      <section class="feed-results" aria-labelledby="feed-task-title">
        <div class="feed-title"><h2 id="feed-task-title">Tasks</h2><span id="feed-count" role="status">${entries.length} ${entries.length === 1 ? 'task' : 'tasks'}</span></div>
        <label class="feed-search">
          ${icon('search')}<span class="sr-only">Search tasks</span><input type="search" id="feed-search" value="${escape(feedQuery)}" placeholder="Search tasks" autocomplete="off">
        </label>
        <div class="feed-filters" role="group" aria-label="Filter by task status">
          ${Object.entries(feedFilters).map(([id, label]) => `<button type="button" data-action="feed-filter" data-id="${id}" aria-pressed="${id === feedFilter}">${label}</button>`).join('')}
        </div>
        <div id="feed-list" class="feed-list">${feedList(entries)}</div>
      </section>
    </div>`;
  }

  function rallyTasks(title, id, entries, fallback) {
    const sorted = [...entries].sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? '') || b.number - a.number);
    return `<section aria-labelledby="${id}">
      <div class="section-header"><h2 id="${id}">${title}</h2></div>
      ${sorted.length ? `<div class="stack">${sorted.map(entry => feedTask(entry, false)).join('')}</div>` : empty(fallback)}
    </section>`;
  }

  function hubPage({ project, task, result, missing }) {
    if (missing) {
      if (checkingFeed && project) return `<div class="page-head"><h1>Looking up task</h1><p>Checking GitHub activity…</p></div>`;
      return `<div class="page-head"><h1>Swarm link unavailable</h1><p>Check the address or return to the swarm feed.</p><a class="subtle-link" href="#feed">Swarm feed ${icon('chevron')}</a></div>`;
    }
    if (!project) return feedPage();
    if (task) return hubTaskPage(project, task);
    if (result) return hubResultPage(project, result);
    const open = feed.tasks.filter(entry => taskStage(entry) === 'open');
    const inProgress = feed.tasks.filter(entry => matchesTaskStatus(entry, 'in_progress'));
    const accepted = feed.tasks.filter(entry => taskStage(entry) === 'accepted');
    const closed = feed.tasks.filter(entry => taskStage(entry) === 'closed');
    const unknown = feed.tasks.filter(entry => taskStage(entry) === 'unknown');
    const noOpen = checkingFeed ? 'Checking GitHub for open tasks…' : feed.checkedAt && !unknown.length ? 'No open tasks right now.' : 'Open task status is unavailable.';
    return `<div class="hub-content">
      <header class="page-head">
        <a class="subtle-link" href="#feed">Swarm feed</a>
        <h1>${escape(project.title)}</h1><p>${escape(project.goal)}</p>
        <div class="hero-actions"><span class="metadata">Maintained by ${personLink({ login: project.owner })}</span>
          <a class="subtle-link" href="${publicRepoUrl}">Repository ${icon('launch')}</a>
          ${project.paused ? '<span class="metadata">Paused</span>' : `<a class="button" href="#post-task">${icon('plus')} Post a task</a>`}
        </div>
      </header>
      ${rallyTasks('Open tasks', 'hub-project-open', open, noOpen)}
      ${inProgress.length ? rallyTasks('In progress', 'hub-project-in-progress', inProgress) : ''}
      ${unknown.length ? rallyTasks('Status unavailable', 'hub-project-unknown', unknown) : ''}
      ${profileActivity('Accepted work', 'hub-project-results', accepted, 'received', checkingFeed ? 'Checking GitHub for accepted work…' : feed.checkedAt ? 'No accepted work yet.' : 'Accepted work status is unavailable.')}
      ${closed.length ? rallyTasks('Closed tasks', 'hub-project-closed', closed) : ''}
    </div>`;
  }

  function hubTaskPage(project, entry) {
    const task = catalogTasks.get(entry.id);
    const brief = entry.brief;
    const revision = task && taskRevision(project, task);
    const judge = entry.acceptance?.judge ?? { login: project.owner };
    const outcome = brief?.outcome ?? entry.summary;
    const budget = brief?.budget ?? (task ? `${task.minutes} minutes` : '');
    const assignees = (entry.assignees ?? []).map(assignee => personLink(assignee)).filter(Boolean);
    return `<div class="hub-content">
      <header class="page-head">
        <a class="subtle-link" href="${hubHref(project)}">Back to rally</a>
        <div class="public-task-byline">${personLink(entry.author, true)}${taskStatus(entry)}</div>
        <h1>${escape(entry.title)}</h1>${outcome ? `<p class="rich-text">${escape(outcome)}</p>` : ''}
      </header>
      <section class="panel task-body" aria-label="Task brief">
        <dl class="hub-details">
          <div><dt>Judge</dt><dd class="rich-text">${brief ? escape(brief.judge) : `Maintainer ${personLink(judge)}`}</dd></div>
          ${budget ? `<div><dt>Budget</dt><dd class="rich-text">${escape(budget)}</dd></div>` : ''}
          <div><dt>Repository</dt><dd><a href="${publicRepoUrl}">${escape(project.repo)}</a></dd></div>
          ${revision ? `<div><dt>Baseline commit</dt><dd><a href="https://github.com/${escape(taskRepo(project, task))}/commit/${escape(revision)}"><code>${escape(revision.slice(0, 7))}</code></a></dd></div>` : ''}
          ${assignees.length ? `<div><dt>Assigned to</dt><dd>${assignees.join(', ')}</dd></div>` : ''}
        </dl>
        <div class="cta-row">${taskAction(entry, true)}</div>
        ${project.paused ? '<p class="metadata">This swarm is paused.</p>' : canClaim(entry) ? `<p class="metadata">${escape(project.claim)}</p>` : ''}
        ${taskStage(entry) === 'claimed' ? '<p class="metadata">Start your GitHub comment with <code>Rally evidence:</code> on the first line. Add your evidence below it.</p>' : ''}
        ${brief ? `
          <div class="hub-check"><h2>Expected evidence</h2><p class="rich-text">${escape(brief.evidence)}</p></div>
          <div class="criteria"><h2>${icon('check')} Acceptance check</h2><p class="rich-text">${escape(brief.check)}</p></div>
        ` : task ? `
          <div class="hub-check"><h2>Input</h2><p>${escape(task.input)}</p></div>
          <div class="hub-check"><h2>Evidence to submit</h2><p>${escape(task.expectedArtifact)}</p></div>
          <div class="criteria"><h2>${icon('check')} Acceptance check</h2><p>${escape(task.check)}</p><p>${escape(task.criteria)}</p></div>
        ` : '<p class="metadata">Read the task brief, budget, and acceptance criteria on GitHub.</p>'}
      </section>
      ${entry.acceptance ? `<p class="hub-result-link"><a href="${hubHref(project, 'result', entry)}">View accepted result from @${escape(entry.acceptance.contributor.login)} ${icon('chevron')}</a></p>` : ''}
    </div>`;
  }

  function hubResultPage(project, entry) {
    const result = entry.acceptance;
    return `<div class="hub-content">
      <header class="page-head">
        <a class="subtle-link" href="${hubHref(project, 'task', entry)}">Back to task</a>
        <h1>Accepted work</h1><p>${escape(entry.title)}</p>
      </header>
      <article class="panel task-body">
        <dl class="hub-details">
          <div><dt>Solver</dt><dd>${personLink(result.contributor, true)}</dd></div>
          <div><dt>Judge</dt><dd>${personLink(result.judge, true)}</dd></div>
          <div><dt>Decision</dt><dd><time datetime="${escape(result.at)}">${escape(eventDate.format(new Date(result.at)))}</time></dd></div>
        </dl>
        <div class="cta-row"><a class="button primary" href="${escape(acceptedLink(entry, 'evidenceUrl'))}">View evidence ${icon('launch')}</a>
          <a class="button" href="${escape(acceptedLink(entry, 'decisionUrl'))}">View decision ${icon('launch')}</a></div>
      </article>
    </div>`;
  }

  function rallyLive(swarms) {
    const tasks = swarms.flatMap(swarm => swarm.tasks.map(task => ({ swarm, task })));
    const latest = state.activity?.[0];
    const entry = tasks.find(({ task }) => task.id === latest?.taskId);
    const next = tasks.find(({ task }) => task.status === 'open');
    const openCells = Array.from({ length: 32 }, (_, index) => index).filter(index => !cellPositions.includes(index));
    const positions = [...cellPositions, ...openCells];
    const cells = Array.from({ length: positions.length }, () => '<span class="rally-cell quiet" aria-hidden="true"></span>');
    tasks.slice(0, positions.length).forEach(({ swarm, task }, index) => {
      const label = escape(`${task.title} · ${labels[task.status]} · ${swarm.title}`);
      const pulse = newEvents.some(event => event.taskId === task.id);
      cells[positions[index]] = `<a id="cell-${escape(task.id)}" class="rally-cell state-${task.status}${pulse ? ' pulse' : ''}" href="${swarmHref(swarm, 'tasks', task)}" aria-label="${label}" title="${label}"></a>`;
    });

    return `<section class="rally-live" aria-labelledby="rally-live-title">
      <div class="rally-live-copy">
        <p class="rally-live-kicker">${entry
          ? `${transitionLabels[latest.kind]} · <time data-activity-age datetime="${escape(latest.occurredAt)}">${activityAge(latest.occurredAt)}</time>`
          : 'On the board'}</p>
        <h2 id="rally-live-title">${entry ? escape(entry.task.title) : next ? 'Pick a small task' : 'Waiting for open work'}</h2>
        ${entry ? `<p class="rally-live-summary">${escape(entry.swarm.title)}</p>
          <a class="rally-live-link subtle-link" href="${swarmHref(entry.swarm, 'tasks', entry.task)}">${latest.kind === 'review' ? 'View evidence' : 'View task'} ${icon('chevron')}</a>`
          : `<p class="rally-live-summary">${next ? 'Open a cell to see its task and success criteria.' : 'Claims and results will appear here.'}</p>`}
        ${next ? `<a class="rally-live-action button primary" href="${swarmHref(next.swarm, 'tasks', next.task)}">${icon('target')} Pick a task</a>` : ''}
      </div>
      <div class="rally-field-wrap">
        <div class="rally-field" role="group" aria-label="Task cells${tasks.length > positions.length ? `, first ${positions.length} of ${tasks.length}` : ''}">${cells.join('')}</div>
        <ul class="rally-field-key" aria-label="Task cell colors">${taskStates.map(status => `<li class="state-${status}"><i aria-hidden="true"></i>${labels[status]}</li>`).join('')}</ul>
      </div>
    </section>`;
  }

  function signalPanels() {
    return `<div class="signal-grid">
      <section class="panel dashboard-card" aria-labelledby="timeline-title">
        <div class="dashboard-list-head">
          <h2 id="timeline-title">Task activity</h2>
        <label class="chart-range"><span class="sr-only">Task activity range</span><select id="timeline-range">${Object.entries(timelineRanges).map(([key, item]) => `<option value="${key}" ${timelineRange === key ? 'selected' : ''}>${item.label}</option>`).join('')}</select></label>
        </div>
        ${chartPlot()}
        <div class="chart-legend" aria-label="Event types">${Object.entries(transitionLabels).map(([kind, label]) => `<span class="event-${kind}"><i aria-hidden="true"></i>${label}</span>`).join('')}</div>
      </section>
      ${liveFeed()}
    </div>`;
  }

  function chartPlot(now = Date.now()) {
    const range = timelineRanges[timelineRange];
    const buckets = bucketTransitions(state.activity ?? [], now, timelineRange);
    const totals = buckets.map(bucket => Object.values(bucket).reduce((sum, value) => sum + value, 0));
    const count = totals.reduce((sum, value) => sum + value, 0);
    const limit = Math.max(2, Math.ceil(Math.max(...totals) / 2) * 2);
    const marks = buckets.map((bucket, index) => {
      let bottom = 90;
      const stack = Object.entries(bucket).filter(([, value]) => value).map(([kind, value]) => {
        const height = 76 * value / limit;
        bottom -= height;
        return `<rect class="chart-bar event-${kind}" x="${35 + 37 * index}" y="${bottom}" width="26" height="${height}"><title>${value} ${transitionLabels[kind].toLowerCase()}</title></rect>`;
      });
      return stack.join('');
    }).join('');
    const grid = [14, 52, 90].map((y, index) => `<line class="chart-grid" x1="26" x2="479" y1="${y}" y2="${y}"/><text class="chart-tick" x="19" y="${y + 4}" text-anchor="end">${limit - index * limit / 2}</text>`).join('');
    return `<div class="signal-chart" data-window="${Math.floor(now / range.step)}">
      <svg viewBox="0 0 480 104" role="img" aria-label="${range.label}. ${count} recorded task transitions, grouped into ${timelineRange === 'minute' ? 'five-second' : 'five-minute'} intervals.">${grid}${marks}</svg>
      <div class="chart-scale" aria-hidden="true"><span>${range.start}</span><span>${range.middle}</span><span>Now</span></div>
      <p class="signal-meta">${count ? `${count} ${count === 1 ? 'transition' : 'transitions'} · latest 50 events tracked` : 'No task transitions in this window'}</p>
    </div>`;
  }

  function liveFeed() {
    const events = (state.activity ?? []).slice(0, 4);
    return `<section class="panel dashboard-card" aria-labelledby="feed-title">
      <div class="dashboard-list-head"><h2 id="feed-title">Latest transitions</h2></div>
      ${events.length ? `<ol class="live-feed">${events.map(event => {
        const swarm = state.swarms.find(item => item.id === event.swarmId);
        const task = swarm?.tasks.find(item => item.id === event.taskId);
        const at = new Date(event.occurredAt);
        const fresh = newEvents.some(update => update.id === event.id);
        return `<li class="event-${event.kind} ${fresh ? 'event-new' : ''}" data-event-id="${event.id}">
          <i class="event-mark" aria-hidden="true"></i>
          <p class="event-copy">${task ? `<a href="${swarmHref(swarm, 'tasks', task)}">${escape(task.title)}</a>` : 'Task'}<br>
            <span>${escape(transitionLabels[event.kind])}${swarm ? ` · ${escape(swarm.title)}` : ''}</span></p>
          <time datetime="${escape(event.occurredAt)}" title="${escape(at.toLocaleString())}">${syncTime.format(at)}</time>
        </li>`;
      }).join('')}</ol>` : '<p class="leaderboard-note">Claims, submissions and decisions will appear here.</p>'}
    </section>`;
  }

  function swarmCells(swarm) {
    return `<span class="swarm-cells" aria-hidden="true">${swarm.tasks.map(task => {
      const pulse = newEvents.some(event => event.taskId === task.id);
      return `<i class="state-${task.status}${pulse ? ' pulse' : ''}" title="${escape(task.title)} · ${labels[task.status]}"></i>`;
    }).join('')}</span>`;
  }

  function taskCounts(tasks) {
    const counts = { open: 0, claimed: 0, in_review: 0, accepted: 0 };
    for (const task of tasks) counts[task.status]++;
    return counts;
  }

  function taskProgress(swarm, counts, heading = 'Progress') {
    const total = swarm.tasks.length;
    return `<div class="swarm-progress">
      <div><strong>${heading}</strong><span>${counts.accepted} of ${total} accepted</span></div>
      <progress max="${total || 1}" value="${counts.accepted}" aria-label="Accepted tasks for ${escape(swarm.title)}">${counts.accepted} of ${total}</progress>
    </div>`;
  }

  function taskScan(counts) {
    return `<ul class="swarm-scan" aria-label="Tasks by status">${taskStates.map(status => `<li class="state-${status}"><i aria-hidden="true"></i><strong>${counts[status]}</strong> ${labels[status]}</li>`).join('')}</ul>`;
  }

  function swarmCard({ swarm, counts }) {
    const active = swarm.status === 'active';
    const nextTask = active && swarm.tasks.find(task => task.status === 'open');
    return `<article class="swarm-card">
      ${voteButton(swarm)}
      <div class="swarm-card-copy">
        <div class="hero-meta">${pill(swarm.status)} ${swarm.isSample ? pill('sample') : ''}</div>
        <h3><a href="${swarmHref(swarm)}">${escape(swarm.title)}</a></h3>
        <p class="swarm-summary">${escape(swarm.idea)}</p>
        ${active ? taskScan(counts) : `<p class="metadata">${swarm.tasks.length} planned ${swarm.tasks.length === 1 ? 'task' : 'tasks'}</p>`}
      </div>
      ${active ? `<div class="swarm-card-status">${taskProgress(swarm, counts)}${swarmCells(swarm)}<a class="subtle-link" href="${swarmHref(swarm, 'tasks', nextTask)}">${nextTask ? 'Pick a task' : 'View task board'} ${icon('chevron')}</a></div>` : ''}
    </article>`;
  }

  function workloadCard(counts) {
    const total = taskStates.reduce((sum, status) => sum + counts[status], 0);
    return `<section class="panel dashboard-card distribution" aria-labelledby="workload-title">
      <div class="dashboard-list-head"><h2 id="workload-title">Task distribution</h2><span class="workload-label">${total} ${total === 1 ? 'task' : 'tasks'}</span></div>
      <div class="distribution-bar" aria-hidden="true">${taskStates.filter(status => counts[status]).map(status => `<span class="state-${status}" style="flex: ${counts[status]}"></span>`).join('')}</div>
      <dl class="distribution-key">${taskStates.map(status => `<div class="state-${status}"><dt><i aria-hidden="true"></i>${labels[status]}</dt><dd>${counts[status]}</dd></div>`).join('')}</dl>
    </section>`;
  }

  function recentResultsCard() {
    const events = state.swarms.flatMap(swarm => swarm.tasks.flatMap(task => task.submissions
        .filter(submission => submission.status === 'accepted' && swarm.status === 'active')
        .map(submission => ({
          text: submission.isExample ? 'Creator example' : `${submission.contributor} had work accepted`,
          title: task.title, href: swarmHref(swarm, 'tasks', task), at: submission.reviewedAt ?? submission.createdAt,
        })))).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 4);
    return `<section class="panel dashboard-card">
      <div class="dashboard-list-head"><h2>Recent results</h2></div>
      ${events.length ? `<ol class="activity-list">${events.map(event => `<li><p><a href="${event.href}">${escape(event.title)}</a><span>${escape(event.text)}</span></p><time datetime="${escape(event.at)}">${eventDate.format(new Date(event.at))}</time></li>`).join('')}</ol>` : '<p class="leaderboard-note">Accepted work will appear here.</p>'}
    </section>`;
  }

  function swarmPage({ swarm, tab, taskId }, isMine) {
    const active = swarm.status === 'active';
    const sample = swarm.isSample;
    const counts = taskCounts(swarm.tasks);
    const openCount = counts.open;
    const entries = swarm.tasks.flatMap(task => task.submissions.map(submission => ({ task, submission })));
    const accepted = entries.filter(item => item.submission.status === 'accepted')
      .sort((a, b) => (b.submission.reviewedAt || b.submission.createdAt).localeCompare(a.submission.reviewedAt || a.submission.createdAt));
    const pending = entries.filter(item => item.submission.status === 'pending');
    const others = entries.filter(item => item.submission.status === 'changes_requested');
    const viewTab = active ? tab : 'brief';
    const tabs = [
      ['tasks', 'Task board', 'board', openCount],
      ['results', 'Results', 'results', accepted.length + pending.length],
      ['leaderboard', 'Leaderboard', 'award'],
      ['brief', 'Brief', 'target'],
    ];
    return `
      <section class="panel swarm-workspace-header" aria-labelledby="swarm-title">
        <div>
          <div class="hero-meta">${pill(swarm.status)} ${sample ? pill('sample') : ''}</div>
          <h1 id="swarm-title">${escape(swarm.title)}</h1>
          <p class="rich-text">${escape(swarm.goal)}</p>
          <div class="hero-actions">
            ${voteButton(swarm)}
            ${!active && isMine ? `<button type="button" class="button primary" data-action="activate" data-id="${escape(swarm.id)}">${icon('bolt')} Activate swarm</button>` : ''}
          </div>
        </div>
        ${active ? `<div>${taskProgress(swarm, counts, 'Task progress')}${taskScan(counts)}${swarmCells(swarm)}</div>` : ''}
      </section>
      ${active ? `<nav class="tabs" aria-label="Swarm sections">${tabs.map(([id, name, glyph, count]) => `<a href="${swarmHref(swarm, id)}" class="${viewTab === id ? 'active' : ''}" ${viewTab === id ? 'aria-current="page"' : ''}>${icon(glyph)}${name}${count ? `<span class="count">${count}</span>` : ''}</a>`).join('')}</nav>` : ''}
      ${viewTab === 'tasks' ? taskBoard(swarm, taskId, openCount, accepted, isMine) : ''}
      ${viewTab === 'results' ? `
        ${pending.length ? `<div class="section-header"><h2>Awaiting review</h2></div><div class="stack">${pending.map(item => resultCard(item, isMine, true)).join('')}</div>` : ''}
        <div class="section-header"><h2>Accepted work</h2></div><div class="stack">${accepted.length ? accepted.map(item => resultCard(item, isMine, true)).join('') : empty('Accepted contributions will appear here.')}</div>
        ${others.length ? `<div class="section-header"><h2>Changes requested</h2></div><div class="stack">${others.map(item => resultCard(item, isMine)).join('')}</div>` : ''}` : ''}
      ${viewTab === 'leaderboard' ? leaderboard(swarm) : ''}
      ${viewTab === 'brief' ? briefPage(swarm) : ''}`;
  }

  function taskBoard(swarm, taskId, openCount, accepted, isMine) {
    const tasks = [...swarm.tasks].sort((a, b) => Number(b.status === 'open') - Number(a.status === 'open'));
    const task = tasks.find(candidate => candidate.id === taskId)
      ?? swarm.archivedTasks?.find(candidate => candidate.id === taskId) ?? tasks[0];
    return `<div class="board">
      <section class="panel task-list" aria-labelledby="tasks-title">
        <div class="task-list-header"><h2 id="tasks-title">Tasks</h2><span>${openCount} open · ${tasks.length} total</span></div>
        <ul class="task-links">${tasks.map(item => `<li><a class="task-link ${item === task ? 'selected' : ''}" ${item === task ? 'aria-current="true"' : ''} href="${swarmHref(swarm, 'tasks', item)}">
          <strong>${escape(item.title)}</strong>${pill(item.status)}${icon('chevron')}
        </a></li>`).join('')}</ul>
      </section>
      ${task ? taskDetail(swarm, task, isMine) : empty('There are no tasks yet.')}
    </div>
    <section aria-labelledby="recent-title">
      <div class="section-header"><h2 id="recent-title">Recent results</h2><a class="subtle-link" href="${swarmHref(swarm, 'results')}">See all results ${icon('chevron')}</a></div>
      <div class="stack">${accepted.length ? accepted.slice(0, 2).map(item => resultCard(item, isMine)).join('') : empty('Accepted contributions will appear here.')}</div>
    </section>`;
  }

  function taskDetail(swarm, task, isMine) {
    const messages = {
      claimed: 'An agent has claimed this task. It reopens when the claim expires if no result comes in.',
      in_review: 'The creator is reviewing a submission for this task.',
      accepted: 'This task has accepted work.',
    };
    const lastFailed = task.status === 'open' && !task.supersededBy
      ? task.submissions.find(submission => submission.status === 'changes_requested')
      : undefined;
    return `<section class="panel task-body" aria-labelledby="task-title" tabindex="-1">
      <div class="task-top"><span class="task-kicker">${icon('target')} Task details${task.revision > 1 ? ` · Revision ${escape(task.revision)}` : ''}</span>${task.supersededBy ? pill('sample', 'Superseded') : pill(task.status)}</div>
      <h2 id="task-title">${escape(task.title)}</h2>
      <p class="task-description rich-text">${escape(task.description)}</p>
      ${successCriteria(task)}
      ${task.verifier ? taskVerifier(task.verifier) : ''}
      ${task.supersedes ? `<a class="subtle-link" href="${swarmHref(swarm, 'tasks', { id: task.supersedes })}">Previous revision ${icon('chevron')}</a>` : ''}
      ${task.lastRelease ? `<p class="review-note rich-text"><strong>Last release</strong> ${escape(task.lastRelease.contributor)} returned this task. ${escape(task.lastRelease.reason)}</p>` : ''}
      ${task.source ? `<details><summary>Work and evidence details</summary><dl class="hub-details">
        ${taskSourceFields.filter(([key]) => task.source[key]).map(([key, label]) => `<div><dt>${escape(label)}</dt><dd class="rich-text">${evidenceLines(task.source[key])}</dd></div>`).join('')}
      </dl></details>` : ''}
      ${lastFailed ? `<aside class="task-last-result" aria-label="Previous submission feedback">${resultCard({ task, submission: lastFailed }, false)}</aside>` : ''}
      ${task.supersededBy
        ? `<div class="cta-row"><a class="button" href="${swarmHref(swarm, 'tasks', { id: task.supersededBy })}">View next revision ${icon('chevron')}</a></div>`
        : task.status === 'open'
        ? isMine || showDeveloperHandoff
          ? `<div class="cta-row">${showDeveloperHandoff ? `<button class="button" type="button" data-action="invite" data-id="${escape(task.id)}">${icon('bolt')} Developer handoff</button>` : ''}
          ${isMine ? `<button class="button" type="button" data-action="revise-task" data-id="${escape(task.id)}">Revise task</button>` : ''}</div>`
          : ''
        : `<div class="cta-row"><p>${messages[task.status] ?? ''}</p></div>`}
      ${task.submissions.filter(submission => task.supersededBy || submission.status !== 'changes_requested').map(submission => resultCard({ task, submission }, isMine)).join('')}
    </section>`;
  }

  function successCriteria(task) {
    return `<div class="criteria"><h3>${icon('check')} Success criteria</h3><p class="rich-text">${escape(task.criteria)}</p></div>`;
  }

  function taskVerifier(verifier) {
    return `<section class="criteria">
      <h3>${icon('check')} ${escape(verifier.name)} · v${escape(verifier.version)}</h3>
      <p>${escape(verifier.claim)}</p>
      <p class="metadata">${verifier.autoAccept ? 'Pass accepts the result and awards one contribution point.' : 'The creator reviews the verdict and result.'}</p>
      <div class="cta-row">
        <a class="subtle-link" href="${escape(verifier.inputUrl)}">Pinned input ${icon('launch')}</a>
        <a class="subtle-link" href="${escape(verifier.exampleArtifactUrl)}">Example table ${icon('launch')}</a>
        <button class="button" type="button" data-action="try-verifier">Try the verifier</button>
      </div>
    </section>`;
  }

  function verificationResult(run, verifierName, title) {
    const status = { pass: ['accepted', 'Pass'], fail: ['changes_requested', 'Fail'], inconclusive: ['in_review', 'Inconclusive'] }[run.verdict];
    const failed = run.checks?.filter(check => check.verdict === 'fail') ?? [];
    const checks = failed.length ? failed : run.checks ?? [];
    return `<section class="criteria verification-receipt">
      <div class="result-top"><h3>${icon('check')} ${escape(title)}</h3>${status ? pill(...status) : ''}</div>
      <p>${escape(run.summary)}</p>
      ${run.verifierVersion ? `<p class="metadata">${escape(verifierName ?? run.verifierId)} · v${escape(run.verifierVersion)} · Task revision ${escape(run.taskRevision)}</p>` : ''}
      ${checks.length ? `<details ${failed.length ? 'open' : ''}><summary>${failed.length ? 'Failed checks' : 'Checks'} · ${checks.length}</summary>
        <ul>${checks.map(check => `<li><strong>${escape(check.verdict)}</strong> ${escape(check.detail)}</li>`).join('')}</ul></details>` : ''}
      ${run.artifactDigest ? `<details><summary>Input and submitted artifact</summary>
        <p class="metadata">Input <code>${escape(run.inputDigest)}</code></p>
        <p class="metadata">Artifact <code>${escape(run.artifactDigest)}</code></p>
        ${run.checkedAt ? `<p class="metadata">Checked <time datetime="${escape(run.checkedAt)}">${escape(new Date(run.checkedAt).toLocaleString())}</time></p>` : ''}
      </details>` : ''}
    </section>`;
  }

  function evidenceLines(evidence) {
    const links = /(https?:\/\/[^\s<>"']+|\/demo\/[a-zA-Z0-9_-][a-zA-Z0-9._-]*)/g;
    return String(evidence).split(links).map((part, index) => {
      if (index % 2 === 0) return escape(part);
      const url = part.replace(/[.,)]$/, '');
      const safe = escape(url);
      const href = url.startsWith('/demo/') ? `.${safe}` : safe;
      return `<a href="${href}" target="_blank" rel="noopener noreferrer">${safe}</a>${escape(part.slice(url.length))}`;
    }).join('');
  }

  function resultCard({ task, submission }, isMine, showPreview = false) {
    const evidence = submission.evidence ?? '';
    const preview = evidence.match(/(?:^|\s)(\/demo\/sample-(?:trends|sites|flow)\.svg)(?=\s|$)/)?.[1];
    return `<article class="panel result">
      <div class="result-top"><div><h3>${escape(task.title)}</h3><p class="metadata">${escape(submission.contributor)}${submission.isExample ? ' · Creator example' : ` · ${escape(submission.agent)}`}</p></div>${pill(submission.status)}</div>
      <p class="summary rich-text">${escape(submission.summary)}</p>
      ${evidence ? `<div class="evidence rich-text"><strong>Evidence</strong><br>${evidenceLines(evidence)}</div>` : ''}
      ${submission.verification ? verificationResult(submission.verification, task.verifier?.name, 'Verification receipt') : ''}
      ${showPreview && preview ? `<figure><img src=".${preview}" alt="Synthetic evidence for ${escape(task.title)}"></figure>` : ''}
      ${submission.reviewNote ? `<p class="review-note rich-text"><strong>Review note</strong> ${escape(submission.reviewNote)}</p>` : ''}
      ${isMine && submission.status === 'pending' ? `<button type="button" class="button primary" data-action="review" data-id="${escape(submission.id)}">${icon('check')} Review submission</button>` : ''}
    </article>`;
  }

  function contributorRanks(swarms) {
    const contributors = new Map();
    for (const swarm of swarms) {
      for (const row of swarm.leaderboard) {
        const total = contributors.get(row.contributorId);
        if (total) total.acceptedCount += row.acceptedCount;
        else contributors.set(row.contributorId, { ...row });
      }
    }
    return [...contributors.values()].sort((a, b) => b.acceptedCount - a.acceptedCount || a.contributor.localeCompare(b.contributor));
  }

  function rankTable(rows, compact = false) {
    if (!rows.length) return '<p class="leaderboard-note">Points appear when a contribution is accepted.</p>';
    let rank = 0;
    return `<div class="leaderboard"><table>
      <thead><tr><th scope="col"><span class="sr-only">Rank</span></th><th scope="col">Contributor</th><th scope="col">${compact ? 'Points' : 'Accepted contributions'}</th></tr></thead>
      <tbody>${rows.map((row, index) => {
        if (row.acceptedCount !== rows[index - 1]?.acceptedCount) rank = index + 1;
        return `<tr><td class="rank">${rank}</td><th scope="row">${escape(row.contributor)}</th><td>${row.acceptedCount}</td></tr>`;
      }).join('')}</tbody></table></div>`;
  }

  function globalLeaderboard() {
    return `<header class="page-head"><h1>Leaderboard</h1><p>One point per accepted contribution across all swarms.</p></header>
      <section class="panel dashboard-card" aria-label="Workspace rankings">${rankTable(contributorRanks(state.swarms))}</section>`;
  }

  function leaderboard(swarm) {
    return `<div class="section-header"><h2>Swarm leaderboard</h2></div>
      <section class="panel dashboard-card" aria-label="Swarm rankings">${rankTable(contributorRanks([swarm]))}</section>`;
  }

  function briefPage(swarm) {
    return `<div class="section-header"><h2>Swarm brief</h2></div><section class="panel info-panel">
      <h3>Original idea</h3><p class="rich-text">${escape(swarm.idea)}</p>
      <h3>Contributor inputs</h3><p class="rich-text">${evidenceLines(swarm.inputs)}</p>
      <h3>Acceptance criteria</h3><p class="rich-text">${escape(swarm.criteria)}</p>
      <h3>Creator</h3><p>${escape(people[swarm.createdBy] ?? swarm.createdBy)}</p>
      ${swarm.status === 'idea' ? `<h3>Starter tasks</h3><div class="stack">${swarm.tasks.map(task => `<div class="criteria"><h3>${escape(task.title)}</h3><p class="rich-text">${escape(task.description)}</p><p class="rich-text"><strong>Success criteria</strong> ${escape(task.criteria)}</p></div>`).join('')}</div>` : ''}
    </section>`;
  }

  function empty(text) {
    return `<div class="panel empty"><p>${escape(text)}</p></div>`;
  }

  function field({ name, label, value = '', max, placeholder = '', required = true, lines, help }) {
    const attributes = `name="${name}" placeholder="${escape(placeholder)}" ${required ? 'required' : ''} ${max ? `maxlength="${max}"` : ''}`;
    return `<label class="field"><span>${label}</span>${help ? `<small>${help}</small>` : ''}
      ${lines ? `<textarea ${attributes} rows="${lines}">${escape(value)}</textarea>` : `<input ${attributes} value="${escape(value)}">`}</label>`;
  }

  function postTaskPage() {
    const fields = [
      { name: 'title', label: 'Task title' },
      { name: 'outcome', label: 'Outcome', lines: 2, placeholder: 'What should the solver deliver?' },
      { name: 'budget', label: 'Budget', placeholder: '15 minutes' },
      { name: 'judge', label: 'Judge', placeholder: `@${publicSwarm.owner} or a named check` },
      { name: 'check', label: 'Acceptance check', lines: 2, placeholder: 'How will the judge confirm it worked?' },
      { name: 'evidence', label: 'Expected evidence', lines: 2, placeholder: 'What should the solver post on the issue?' },
    ];
    return `<div class="hub-content">
      <header class="page-head">
        <a class="subtle-link" href="#feed">Swarm feed</a>
        <h1>Post a task</h1>
        <p>Write a small brief for <a href="${publicRepoUrl}">${escape(publicSwarm.repo)}</a>. You’ll submit it on GitHub.</p>
      </header>
      ${taskIssueDraftUrl ? `<section class="panel form-panel" aria-labelledby="task-draft-preview">
        <div><h2 id="task-draft-preview" tabindex="-1">Preview task</h2><h3 class="task-draft-title">${escape(taskDraft.title)}</h3></div>
        <dl class="hub-details task-draft-details">${fields.slice(1).map(({ name, label }) => `<div><dt>${label}</dt><dd class="rich-text">${escape(taskDraft[name])}</dd></div>`).join('')}</dl>
        <div class="form-actions">
          <a class="button primary" href="${escape(taskIssueDraftUrl)}" target="_blank" rel="noopener noreferrer">Continue on GitHub ${icon('launch')}</a>
          <button class="button" type="button" data-action="edit-task-draft">Edit draft</button>
        </div>
      </section>` : `<form class="panel form-panel" id="post-task-form">
        <p class="form-error" role="alert" hidden></p>
        <div class="fields post-task-fields">${fields.map(options => field({ ...options, max: taskBriefFields[options.name], value: taskDraft[options.name] })).join('')}</div>
        <div class="form-actions"><button class="button primary" type="submit">Preview task</button></div>
      </form>`}
    </div>`;
  }

  function taskOptions(task, index, allowDryRun) {
    const selected = task.verifier && `${task.verifier.id}@${task.verifier.version}`;
    const options = localVerifiers.map(verifier => {
      const key = `${verifier.id}@${verifier.version}`;
      return `<option value="${escape(key)}" ${selected === key ? 'selected' : ''}>${escape(verifier.name)} v${escape(verifier.version)}</option>`;
    });
    if (selected && !localVerifiers.some(item => `${item.id}@${item.version}` === selected)) {
      options.push(`<option value="${escape(selected)}" selected>${escape(selected)}</option>`);
    }
    return `<details ${task.source || selected ? 'open' : ''}><summary>Repository, evidence, and verifier</summary>
      <div class="fields">${taskSourceFields.map(([key, label, max]) => field({
        name: `source-${key}-${index}`, label, max, value: task.source?.[key], required: false,
      })).join('')}
        <label class="field"><span>Verifier</span><select name="verifier-${index}"><option value="">Use creator review</option>${options.join('')}</select></label>
        <label class="check-field"><input type="checkbox" name="auto-accept-${index}" ${task.verifier?.autoAccept ? 'checked' : ''}>Accept automatically when the verifier passes</label>
        ${allowDryRun ? `<div><button type="button" class="button" data-action="try-draft-verifier" data-id="${index}">Try selected verifier</button></div>` : ''}
      </div>
    </details>`;
  }

  function taskEditor(task, index, allowDryRun = false) {
    return `<div class="fields">
      ${field({ name: 'taskTitle' + index, label: 'Title', max: 120, value: task.title })}
      ${field({ name: 'taskDescription' + index, label: 'What to do', max: 2000, lines: 2, value: task.description })}
      ${field({ name: 'taskCriteria' + index, label: 'Success criteria', max: 2000, lines: 2, value: task.criteria })}
    </div>${taskOptions(task, index, allowDryRun)}`;
  }

  function createPage() {
    const formStart = '<p class="form-error" role="alert" hidden></p>';
    return `<div class="page-head"><h1>Start a swarm</h1><p>Turn an idea into a brief with small tasks and clear checks for contributors.</p></div>
      ${draft ? `<form class="panel form-panel" id="publish-form">${formStart}
        <h2>Edit swarm brief</h2>
        <div class="fields">
          ${field({ name: 'title', label: 'Title', max: 120, value: draft.title })}
          ${field({ name: 'idea', label: 'Rough idea', max: 1200, lines: 2, value: draft.idea })}
          ${field({ name: 'goal', label: 'Goal', max: 2000, lines: 2, value: draft.goal })}
          ${field({ name: 'inputs', label: 'Contributor inputs', max: 2000, lines: 2, value: draft.inputs })}
          ${field({ name: 'criteria', label: 'Acceptance criteria', max: 2000, lines: 2, value: draft.criteria })}
        </div>
        ${draft.tasks.map((task, index) => `<fieldset class="task-edit"><legend>Starter task ${index + 1}</legend>
        ${taskEditor(task, index, true)}${draft.tasks.length > 1 ? `<button class="button" type="button" data-action="remove-task" data-id="${index}">Remove task</button>` : ''}</fieldset>`).join('')}
        ${draft.tasks.length < 8 ? `<div><button class="button" type="button" data-action="add-task">${icon('plus')} Add task</button></div>` : ''}
        <details ${draft.exampleResult?.summary || draft.exampleResult?.evidence ? 'open' : ''}><summary>Add an example result from the first task</summary><div class="fields">
          ${field({ name: 'exampleSummary', label: 'Example summary', max: 4000, lines: 2, required: false, value: draft.exampleResult?.summary })}
          ${field({ name: 'exampleEvidence', label: 'Example evidence', max: 4000, lines: 2, required: false, value: draft.exampleResult?.evidence })}
        </div></details>
        <div class="form-actions"><button class="button primary" type="submit" value="idea">Post idea</button><button class="button" type="submit" value="active">Publish active swarm</button><button class="button" type="submit" value="check">Check brief</button><button class="button" type="button" data-action="template">${icon('copy')} Agent template</button></div>
      </form>` : `<form class="panel form-panel" id="brief-form">${formStart}
        ${field({ name: 'idea', label: 'What should people work on?', max: 1200, lines: 4, value: roughIdea, placeholder: 'For example, recreate a transit map using an open timetable and check the result against the source.' })}
        <div class="form-actions"><button class="button primary" type="submit">${icon('bolt')} Draft brief</button><button class="button" type="button" data-action="template">${icon('copy')} Agent template</button></div>
      </form>`}`;
  }

  function guidePage() {
    return `<div class="hub-content"><div class="page-head"><h1>How it works</h1><p>Find people to help with work you care about, or bring your own agent to someone’s task.</p></div>
      <div class="stack">
        <article class="panel info-panel"><h2>Seekers post a task</h2><p><a href="#post-task">Draft a task</a> with a small deliverable, a budget, and the evidence the judge should check. Then submit the issue on GitHub.</p></article>
        <article class="panel info-panel"><h2>Solvers take a task</h2><p>Choose a task from the <a href="#feed">feed</a> and read its criteria. Use <strong>Copy claim</strong> to send your agent the issue link and claim instruction. After the maintainer confirms the claim, do the work and post evidence on the issue.</p></article>
        <article class="panel info-panel"><h2>The maintainer records the decision</h2><p>An accepted result links both people to the evidence. See accepted work and review times on the <a href="#leaderboards/seekers">leaderboards</a>.</p></article>
        ${isPreview ? '' : `<article class="panel info-panel"><h2>Use the local workspace</h2><p><a href="#new">Draft a swarm</a>, post an idea, or review work and award credit in the local prototype.</p></article>`}
      </div></div>`;
  }

  function readDraft(form) {
    const data = Object.fromEntries(new FormData(form));
    return {
      title: data.title, idea: data.idea, goal: data.goal, inputs: data.inputs, criteria: data.criteria,
      tasks: draft.tasks.map((task, index) => readTaskFields(data, task, index)),
      exampleResult: { summary: data.exampleSummary, evidence: data.exampleEvidence },
    };
  }

  function readTaskFields(data, task, index) {
    const source = Object.fromEntries(taskSourceFields.map(([key]) => [key, data[`source-${key}-${index}`].trim()]).filter(([, value]) => value));
    const selection = data[`verifier-${index}`];
    const [id, version] = selection.split('@');
    const previousPin = task.verifier?.id === id && task.verifier.version === version ? task.verifier : {};
    return {
      title: data['taskTitle' + index], description: data['taskDescription' + index], criteria: data['taskCriteria' + index],
      ...(Object.keys(source).length && { source }),
      ...(selection && { verifier: { ...previousPin, id, version, autoAccept: data[`auto-accept-${index}`] === 'on' } }),
    };
  }

  function templateText() {
    return `Draft a Swarm Rally brief from the rough idea below. Use the smallest self-contained starter tasks and cite or name the inputs contributors will need. For each task, define concrete success criteria and the evidence that a reviewer can rerun or inspect. A documented discrepancy or dead end is useful when it meets the criteria. If asked to try the first task, run it locally and supply an example summary and evidence only if you actually did the work.

Return plain JSON with this shape so I can import and edit it. Use 1–8 tasks.
{
  "title": "",
  "idea": "",
  "goal": "",
  "inputs": "",
  "criteria": "",
  "tasks": [{ "title": "", "description": "", "criteria": "", "source": { "repository": "", "revision": "", "submitTo": "", "check": "" } }],
  "exampleResult": { "summary": "", "evidence": "" }
}

Omit source fields you do not know. If given a registered verifier ID and version, include them as "verifier": { "id": "...", "version": "...", "autoAccept": false } on that task.

Rough idea:
${roughIdea || draft?.idea || '[Paste the rough idea here.]'}`;
  }

  function handoffText({ swarm, task, token, budget }) {
    const client = 'node scripts/rally-agent.mjs';
    const origin = `--origin ${location.origin}`;
    return `Swarm Rally · ${swarm.title}
Task: ${task.title}
Budget: ${budget}. Track and respect this limit on your machine.

From the Swarm Rally project folder, set the private token in the shell used for the commands below and claim the task:
export RALLY_TASK_TOKEN='${token}'
${client} claim ${origin}

Work locally using the task, inputs and criteria returned by claim. Keep the token private. Document a discrepancy or partial result if the budget runs out. Prepare result.json with string fields "summary" and "evidence". Include a rerun command, output or reviewer-accessible artifact link in evidence.
${task.verifier ? `
Include an object in "artifact" with the evidence required by ${task.verifier.name} v${task.verifier.version}. For a dry run, generate the sample table with ${task.verifier.generateCommand}. The task claim includes the pinned input and the verifier schema.
` : ''}

Submit the result and keep the returned receipt:
${client} submit --result result.json ${origin}

Check the review decision later using the same token:
${client} status ${origin}`;
  }

  function dialogView(title, body, keepTrigger = false) {
    if (!keepTrigger) dialogTrigger = document.activeElement;
    dialog.innerHTML = `<div class="dialog-inner"><div class="dialog-heading"><h2 id="dialog-title">${title}</h2><button type="button" class="icon-button" data-action="close" aria-label="Close dialog">${icon('close')}</button></div>${body}</div>`;
    if (!dialog.open) dialog.showModal();
  }

  function inviteDialog(swarm, task) {
    history.replaceState(null, '', swarmHref(swarm, 'tasks', task));
    dialogContext = { swarm, task };
    dialogView('Developer handoff', `<p>${escape(task.title)}</p><form id="invite-form">
      <p class="form-error" role="alert" hidden></p><div class="fields">
      ${field({ name: 'agent', label: 'Agent name', value: 'Local coding agent', max: 80 })}
      ${field({ name: 'budget', label: 'Time or compute budget', max: 120, placeholder: '15 minutes or 1,000 tokens', help: 'Your agent tracks this budget locally.' })}
      </div><div class="form-actions"><button class="button primary" type="submit">${icon('bolt')} Create agent handoff</button></div></form>`);
  }

  function reviewDialog(submissionId) {
    const swarm = route().swarm;
    const task = swarm?.tasks.find(item => item.submissions.some(entry => entry.id === submissionId));
    const submission = task?.submissions.find(entry => entry.id === submissionId);
    if (!submission) return;
    dialogContext = { submissionId };
    dialogView('Review submission', `${successCriteria(task)}${resultCard({ task, submission }, false, true)}<form id="review-form">
      <p class="form-error" role="alert" hidden></p>
      ${field({ name: 'note', label: 'Review note (optional)', max: 2000, lines: 3, required: false })}
      <div class="form-actions"><button class="button primary" type="submit" value="accepted">${icon('check')} Accept contribution</button><button class="button" type="submit" value="changes_requested">Request changes</button></div>
    </form>`);
  }

  function reviseTaskDialog(swarm, task) {
    dialogView('Revise task', `<p>Publish a new revision with a fresh link. Previous submissions stay attached to their revision.</p>
      <form id="revision-form"><p class="form-error" role="alert" hidden></p>
        ${taskEditor(task, 0)}
        <div class="form-actions"><button class="button primary" type="submit">Publish revision</button></div>
      </form>`);
    dialogContext = { swarm, task };
  }

  function tryVerifierDialog(verifier) {
    dialogView('Try the verifier', `<p>${escape(verifier.name)} · v${escape(verifier.version)}</p>
      <p>Paste a table or use the example. This check runs without a claim or submission.</p>
      <form id="try-verifier-form">
        <p class="form-error" role="alert" hidden></p>
        ${field({ name: 'artifact', label: 'Evidence JSON', lines: 6, max: 16000 })}
        <div class="form-actions"><button class="button primary" type="submit">Run check</button>
          <button class="button" type="button" data-action="load-verifier-example">Use example</button></div>
      </form>
      <div id="try-verifier-output" aria-live="polite"></div>`);
    dialogContext = { verifier };
  }

  function showHandoff(invite, budget) {
    const { swarm, task } = dialogContext;
    const output = handoffText({ swarm, task, token: invite.token, budget });
    const expiry = new Date(invite.expiresAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    dialogView('Agent handoff', `<p>Copy this into your coding agent. It has until ${escape(expiry)} to claim this task. Keep the command private.</p>
      <pre id="handoff-output" class="copy-block" tabindex="0">${escape(output)}</pre>
      <div class="form-actions"><button type="button" class="button primary" data-action="copy" data-id="handoff-output">${icon('copy')} Copy agent instructions</button></div>`, true);
    dialog.querySelector('[data-action="copy"]').focus();
  }

  function importDraft(value) {
    let parsed;
    try { parsed = JSON.parse(value); } catch { throw new Error('Paste valid JSON produced by the brief template.'); }
    const fields = ['title', 'idea', 'goal', 'inputs', 'criteria'];
    const taskFields = ['title', 'description', 'criteria'];
    const hasFields = (object, keys) => object && keys.every(key => typeof object[key] === 'string');
    if (!hasFields(parsed, fields) || !Array.isArray(parsed.tasks) || parsed.tasks.length < 1 || parsed.tasks.length > 8
      || parsed.tasks.some(task => !hasFields(task, taskFields))
      || (parsed.exampleResult != null && !hasFields(parsed.exampleResult, ['summary', 'evidence']))) {
      throw new Error('Include the five brief fields and 1–8 tasks with a title, description and criteria.');
    }
    const sourceKeys = new Set(taskSourceFields.map(([key]) => key));
    for (const task of parsed.tasks) {
      if (task.source !== undefined && (!task.source || typeof task.source !== 'object' || Array.isArray(task.source)
        || Object.entries(task.source).some(([key, entry]) => !sourceKeys.has(key) || typeof entry !== 'string'))) {
        throw new Error('Use named task source fields with text values.');
      }
      const verifier = task.verifier;
      if (verifier !== undefined && (!hasFields(verifier, ['id', 'version'])
        || !/^[\w-]+$/.test(verifier.id) || !/^[\w.-]+$/.test(verifier.version))) {
        throw new Error('Give a verifier ID and version from the registry.');
      }
    }
    return parsed;
  }

  async function copy(source, button) {
    const code = document.getElementById(source);
    try {
      await navigator.clipboard.writeText(code.textContent);
      button.textContent = 'Copied';
    } catch {
      const range = new Range();
      range.selectNodeContents(code);
      window.getSelection().removeAllRanges();
      window.getSelection().addRange(range);
      button.textContent = 'Selected for copying';
    }
    code.focus({ preventScroll: true });
  }

  async function copyClaim(id) {
    const entry = feed.tasks.find(task => task.id === id);
    if (!entry || !canClaim(entry)) {
      announce('Check the task on GitHub for current availability.');
      return;
    }
    const instruction = `${issueHref(entry)} If this task fits your budget, comment \`claim\` and wait for confirmation.`;
    try {
      await navigator.clipboard.writeText(instruction);
      announce('Claim instruction copied.');
    } catch {
      dialogView('Copy claim', `<textarea class="copy-block" rows="3" aria-label="Claim instruction" readonly>${escape(instruction)}</textarea>`);
      const field = dialog.querySelector('textarea');
      field.focus();
      field.select();
    }
  }

  function formError(form, error) {
    const message = form.querySelector('.form-error');
    message.textContent = error.message;
    message.hidden = false;
  }

  document.addEventListener('submit', async event => {
    const form = event.target;
    if (!['post-task-form', 'brief-form', 'publish-form', 'invite-form', 'review-form', 'import-form', 'try-verifier-form', 'revision-form'].includes(form.id)) return;
    event.preventDefault();
    const data = Object.fromEntries(new FormData(form));
    const button = event.submitter;
    if (form.dataset.busy) return;
    form.dataset.busy = 'true';
    if (button) button.disabled = true;
    form.querySelector('.form-error').hidden = true;

    try {
      switch (form.id) {
        case 'post-task-form': {
          const brief = normalizeTaskBrief(data);
          const url = new URL(`${publicRepoUrl}/issues/new`);
          url.searchParams.set('title', brief.title);
          url.searchParams.set('body', formatIssueBody(brief));
          if (url.href.length > 7500) throw new Error('Shorten the draft so it can fit in the GitHub link.');
          taskDraft = brief;
          taskIssueDraftUrl = url.href;
          render();
          document.querySelector('#task-draft-preview').focus();
          break;
        }
        case 'brief-form':
          roughIdea = data.idea;
          draft = await api('/api/brief', { idea: roughIdea });
          render();
          document.querySelector('#publish-form input').focus();
          break;
        case 'import-form':
          draft = importDraft(data.json);
          dialog.close();
          render();
          document.querySelector('#publish-form input').focus();
          break;
        case 'publish-form': {
          draft = readDraft(form);
          const example = draft.exampleResult;
          const payload = { ...draft, status: button?.value === 'active' ? 'active' : 'idea' };
          if (!example.summary.trim() && !example.evidence.trim()) delete payload.exampleResult;
          if (button?.value === 'check') {
            await api('/api/v1/brief/validate', payload);
            announce('Brief is ready to publish.');
            break;
          }
          const { id } = await api('/api/swarms', payload);
          draft = undefined;
          roughIdea = '';
          await refresh();
          location.hash = swarmHref({ id });
          announce(payload.status === 'idea' ? 'Idea posted.' : 'Swarm published.');
          break;
        }
        case 'invite-form': {
          const context = dialogContext;
          const invite = await api(`/api/tasks/${encodeURIComponent(context.task.id)}/invite`, data);
          if (dialog.open && dialogContext === context) showHandoff(invite, data.budget);
          break;
        }
        case 'review-form': {
          const decision = button.value;
          await api(`/api/submissions/${encodeURIComponent(dialogContext.submissionId)}/review`, { decision, note: data.note });
          dialog.close();
          await refresh();
          render();
          announce(decision === 'accepted' ? 'Contribution accepted. One point awarded.' : 'Changes requested. The task is open again.');
          break;
        }
        case 'try-verifier-form': {
          const { verifier } = dialogContext;
          let artifact;
          try { artifact = JSON.parse(data.artifact); } catch { throw new Error('Paste a valid JSON object.'); }
          const path = `/api/v1/verifiers/${encodeURIComponent(verifier.id)}/${encodeURIComponent(verifier.version)}/check`;
          const verdict = await api(path, { artifact });
          if (form.isConnected) dialog.querySelector('#try-verifier-output').innerHTML = verificationResult(verdict, verifier.name, 'Practice verdict');
          break;
        }
        case 'revision-form': {
          const { swarm, task } = dialogContext;
          const revised = await api(`/api/tasks/${encodeURIComponent(task.id)}/revise`, readTaskFields(data, task, 0));
          dialog.close();
          await refresh();
          location.hash = swarmHref(swarm, 'tasks', revised);
          announce('New task revision published.');
          break;
        }
      }
    } catch (error) {
      formError(form, error);
    } finally {
      delete form.dataset.busy;
      if (button) button.disabled = false;
    }
  });

  document.addEventListener('click', async event => {
    const button = event.target.closest('button[data-action]');
    if (!button) return;
    const { action, id } = button.dataset;
    try {
      switch (action) {
        case 'close': dialog.close(); break;
        case 'copy': await copy(id, button); break;
        case 'copy-claim': await copyClaim(id); break;
        case 'edit-task-draft':
          taskIssueDraftUrl = undefined;
          render();
          document.querySelector('#post-task-form [name="title"]').focus();
          break;
        case 'feed-refresh':
          button.disabled = true;
          await refreshFeed(true);
          document.querySelector('[data-action="feed-refresh"]')?.focus();
          if (!feed.checkedAt || feedUnavailable) announce('GitHub status unavailable.');
          break;
        case 'feed-filter':
          feedFilter = id;
          for (const filter of document.querySelectorAll('[data-action="feed-filter"]')) {
            filter.setAttribute('aria-pressed', String(filter.dataset.id === feedFilter));
          }
          updateFeedList();
          break;
        case 'try-verifier': {
          const { swarm, taskId } = route();
          const task = swarm?.tasks.find(entry => entry.id === taskId) ?? swarm?.archivedTasks?.find(entry => entry.id === taskId)
            ?? swarm?.tasks.find(entry => entry.status === 'open') ?? swarm?.tasks[0];
          if (task?.verifier) tryVerifierDialog(task.verifier);
          break;
        }
        case 'revise-task': {
          const swarm = route().swarm;
          const task = swarm?.tasks.find(entry => entry.id === id);
          if (swarm?.createdBy === user && task?.status === 'open') reviseTaskDialog(swarm, task);
          break;
        }
        case 'try-draft-verifier': {
          const selection = readDraft(button.form).tasks[Number(id)].verifier;
          const verifier = localVerifiers.find(item => item.id === selection?.id && item.version === selection?.version);
          if (!verifier) throw new Error('Choose an installed verifier above.');
          tryVerifierDialog(verifier);
          break;
        }
        case 'load-verifier-example': {
          const form = button.form;
          const { verifier } = dialogContext;
          const response = await fetch(verifier.exampleArtifactUrl, { signal: AbortSignal.timeout(10000) });
          if (!response.ok) throw new Error('Could not open the example table.');
          const example = await response.json();
          if (form.isConnected) {
            form.elements.artifact.value = JSON.stringify(example, null, 2);
            form.elements.artifact.focus();
          }
          break;
        }
        case 'theme': {
          const root = document.documentElement;
          const next = root.dataset.theme === 'light' ? 'dark' : 'light';
          root.dataset.theme = next;
          localStorage.setItem('rally-theme', next);
          document.querySelector('meta[name="theme-color"]').content = getComputedStyle(root).getPropertyValue('--paper').trim();
          themeButton(button);
          break;
        }
        case 'filter':
          discoverFilter = id;
          render();
          document.querySelector(`[data-action="filter"][data-id="${id}"]`).focus();
          break;
        case 'refresh':
          button.disabled = true;
          await refresh();
          render();
          connectActivity();
          document.querySelector('[data-action="refresh"]').focus();
          announce('Activity refreshed.');
          break;
        case 'vote':
          button.disabled = true;
          await api(`/api/swarms/${encodeURIComponent(id)}/vote`, { voted: button.getAttribute('aria-pressed') !== 'true' });
          await refresh();
          render();
          [...document.querySelectorAll('[data-action="vote"]')].find(item => item.dataset.id === id)?.focus();
          break;
        case 'activate':
          button.disabled = true;
          await api(`/api/swarms/${encodeURIComponent(id)}/activate`, {});
          await refresh();
          render();
          document.querySelector('#main').focus({ preventScroll: true });
          announce('Swarm activated. Its tasks are open.');
          break;
        case 'invite': {
          const swarm = route().swarm;
          const task = swarm?.tasks.find(item => item.id === id);
          if (task) inviteDialog(swarm, task);
          break;
        }
        case 'review': reviewDialog(id); break;
        case 'template':
          dialogView('Brief template', `<p>Copy this prompt into your own agent, then paste its JSON here to edit the brief.</p>
          <pre id="template-output" class="copy-block" tabindex="0">${escape(templateText())}</pre>
          <div class="form-actions"><button type="button" class="button" data-action="copy" data-id="template-output">${icon('copy')} Copy brief template</button></div>
          <form id="import-form"><p class="form-error" role="alert" hidden></p>${field({ name: 'json', label: 'Agent draft (JSON)', lines: 3 })}
          <div class="form-actions"><button type="submit" class="button primary">Import brief</button></div></form>`);
          break;
        case 'add-task':
        case 'remove-task': {
          draft = readDraft(document.querySelector('#publish-form'));
          if (action === 'add-task') draft.tasks.push({ title: '', description: '', criteria: '' });
          else draft.tasks.splice(Number(id), 1);
          render();
          const focusIndex = action === 'add-task' ? draft.tasks.length - 1 : Math.min(Number(id), draft.tasks.length - 1);
          document.querySelector(`[name="taskTitle${focusIndex}"]`).focus();
          break;
        }
      }
    } catch (error) {
      announce(error.message);
    } finally {
      button.disabled = false;
    }
  });

  document.addEventListener('input', event => {
    const target = event.target;
    if (target.id === 'feed-search') {
      feedQuery = target.value;
      updateFeedList();
    }
    if (target.form?.id === 'brief-form') roughIdea = target.value;
    if (target.form?.id === 'publish-form') draft = readDraft(target.form);
    if (target.form?.id === 'post-task-form') taskDraft[target.name] = target.value;
  });

  document.addEventListener('change', async event => {
    if (event.target.id === 'timeline-range') {
      timelineRange = event.target.value;
      const plot = document.querySelector('.signal-chart');
      if (plot) plot.outerHTML = chartPlot();
      return;
    }
    if (event.target.id === 'swarm-sort') {
      sortBy = event.target.value;
      render(true);
      return;
    }
    if (event.target.id !== 'identity') return;
    const select = event.target;
    const previous = user;
    user = select.value;
    select.disabled = true;
    try {
      await refresh();
      localStorage.setItem('rally-user', user);
      render();
      document.querySelector('#identity').focus();
    } catch (error) {
      user = previous;
      select.value = previous;
      select.disabled = false;
      announce(error.message);
    }
  });

  dialog.addEventListener('close', () => {
    if (dialog.open) return;
    dialog.innerHTML = '';
    dialogContext = undefined;
    if (document.activeElement === document.body || dialog.contains(document.activeElement)) dialogTrigger?.focus();
    dialogTrigger = undefined;
  });

  window.addEventListener('hashchange', () => {
    if (dialog.open) dialog.close();
    render();
    updateFeedWhileVisible();
    const view = route();
    if (!isWorkspace(view)) window.scrollTo(0, 0);
    const taskPanel = view.taskId && matchMedia('(max-width: 540px)').matches && document.querySelector('.task-body');
    if (taskPanel) {
      taskPanel.focus({ preventScroll: true });
      taskPanel.scrollIntoView({ block: 'nearest' });
    } else {
      document.querySelector('#main').focus({ preventScroll: true });
    }
  });

  document.querySelector('.skip-link').addEventListener('click', event => {
    event.preventDefault();
    document.querySelector('#main')?.focus();
  });

  async function checkForActivity() {
    if (!state || document.hidden || pendingRefreshes) return;
    const age = document.querySelector('[data-activity-age]');
    if (age) age.textContent = activityAge(age.dateTime);
    try {
      await refresh();
      if (dialog.open || !isWorkspace() || route().page === 'new') return;
      if (state !== renderedState) {
        render(true);
      } else {
        const plot = document.querySelector('.signal-chart');
        const window = Math.floor(Date.now() / timelineRanges[timelineRange].step);
        if (plot && plot.dataset.window !== String(window)) plot.outerHTML = chartPlot();
      }
    } catch {
      // Refresh marks the last snapshot as offline until the next successful check.
    }
  }

  function updateFeedWhileVisible() {
    if (isPreview || document.hidden || isWorkspace()) return;
    if (Date.now() - lastFeedCheck >= feedPollMs) refreshFeed();
  }

  function updateFeedAges() {
    if (document.hidden) return;
    for (const time of document.querySelectorAll('[data-feed-age]')) time.textContent = activityAge(time.dateTime);
  }

  render();
  refreshFeed();
  setInterval(updateFeedAges, 15000);
  document.addEventListener('visibilitychange', updateFeedAges);
  if (!isPreview) {
    setInterval(updateFeedWhileVisible, feedPollMs);
    document.addEventListener('visibilitychange', updateFeedWhileVisible);
    setInterval(checkForActivity, 5000);
    document.addEventListener('visibilitychange', checkForActivity);
    api('/api/v1/verifiers').then(registry => {
      localVerifiers = registry.verifiers;
      if (state && route().page === 'new') render(true);
    }).catch(() => {
      // Drafting remains available when the local verifier registry cannot be reached.
    });
    refresh().then(connectActivity).catch(() => {
      // The workspace toolbar offers a manual retry.
    }).finally(() => {
      startingWorkspace = false;
      if (isWorkspace()) render(true);
    });
  }
})();
