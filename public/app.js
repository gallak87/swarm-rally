import { bucketTransitions, timelineRanges, transitionLabels } from './timeline.js';
import { pilotResults, pilotTasks } from './pilot.js';

(() => {
  const app = document.querySelector('#app');
  const dialog = document.querySelector('#dialog');
  const toast = document.querySelector('#toast');
  const isPreview = document.documentElement.dataset.mode === 'preview';
  const pilotRepo = 'https://github.com/gallak87/swarm-rally';
  const seedId = 'cancer-figures';
  const people = { jules: 'Jules Rivera', maya: 'Maya Chen' };
  const storedUser = localStorage.getItem('rally-user');
  let user = Object.hasOwn(people, storedUser) ? storedUser : 'jules';
  let state;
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
  let roughIdea = '';
  let discoverFilter = 'all';
  let sortBy = 'votes';
  let dialogContext;
  let dialogTrigger;
  let previewFrames;
  let previewTime;
  let replaying = false;
  const previewEventTimes = new Map();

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
    people: 'M15 21v-2a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v2m4-12a3 3 0 1 0 6 0 3 3 0 0 0-6 0m10-3a3 3 0 0 1 0 6m1 3a4 4 0 0 1 3 4v2',
  };

  const labels = {
    active: 'Active swarm', idea: 'Idea', open: 'Open', claimed: 'Claimed',
    in_review: 'In review', pending: 'Awaiting review', accepted: 'Accepted',
    changes_requested: 'Changes requested', sample: 'Sample data',
  };
  const taskStates = ['open', 'claimed', 'in_review', 'accepted'];
  const ideaStarters = {
    complexity: ['Explore P vs NP', 'Build a tiny demo that compares finding a solution to checking one. Use small SAT examples, record what happens as inputs grow, and explain what the demo can establish.'],
    release: ['Watch for GTA VI on PC', 'Build a timeline of official announcements about GTA VI on PC. Record the source, date, and exact claim for each entry, and keep open questions visible.'],
  };
  const syncTime = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit', second: '2-digit' });
  const eventDate = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });
  const relativeTime = new Intl.RelativeTimeFormat(undefined, { numeric: 'always', style: 'short' });
  const cellPositions = [1, 9, 10, 4, 5, 13, 16, 24, 25, 21, 22, 30];

  function activityAge(date, now = previewTime ?? Date.now()) {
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
    if (page === 'swarm') {
      const swarm = state?.swarms.find(candidate => candidate.id === swarmId);
      if (!swarm) return { page: 'discover' };
      return { page: 'swarm', swarm, tab: ['results', 'leaderboard', 'brief'].includes(tab) ? tab : 'tasks', taskId };
    }
    if (page === 'new') return { page: isPreview ? 'guide' : page };
    if (isPreview && page === 'pilot') return { page };
    return { page: ['guide', 'active', 'leaderboard'].includes(page) ? page : 'discover' };
  }

  function showPreviewFrame(index) {
    const frame = previewFrames[index];
    const latestId = frame.activity[0]?.id;
    previewTime = Date.now();
    state = {
      ...frame,
      activity: frame.activity.map(event => {
        if (!previewEventTimes.has(event.id)) {
          const time = previewTime - (index === 0 ? (latestId - event.id + 1) * 3500 : 0);
          previewEventTimes.set(event.id, new Date(time).toISOString());
        }
        return { ...event, occurredAt: previewEventTimes.get(event.id) };
      }),
    };
    render(true);
  }

  async function loadPreview() {
    const response = await fetch('./preview.json', { signal: AbortSignal.timeout(10000) });
    if (!response.ok) throw new Error('Could not load the sample data.');
    ({ frames: previewFrames } = await response.json());
    showPreviewFrame(0);
  }

  async function replayPreview() {
    if (replaying) return;
    replaying = true;
    previewEventTimes.clear();
    showPreviewFrame(0);
    for (let index = 1; index < previewFrames.length; index++) {
      await new Promise(resolve => setTimeout(resolve, 1100));
      if (index === previewFrames.length - 1) replaying = false;
      showPreviewFrame(index);
    }
    announce('Sample replay complete. See the accepted work in Results.');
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
    if (!response.ok) throw new Error(data.error || `Request failed (${response.status}).`);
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

  function render(preserveFocus = false) {
    const focus = preserveFocus ? document.activeElement : null;
    const lastEvent = renderedState?.activity?.[0]?.id ?? 0;
    newEvents = renderedState ? (state.activity ?? []).filter(event => event.id > lastEvent) : [];
    const view = route();
    const isMine = !isPreview && view.swarm?.createdBy === user;
    const section = { discover: 'Overview', active: 'Active swarms', swarm: view.swarm?.status === 'idea' ? 'Idea' : 'Active swarms', leaderboard: 'Leaderboard', new: 'New swarm', guide: 'How it works', pilot: 'Public pilot' }[view.page];
    const initials = people[user].split(' ').map(part => part[0]).join('');
    const content = {
      discover: () => discoverPage(),
      active: () => discoverPage(true),
      leaderboard: () => globalLeaderboard(),
      swarm: () => swarmPage(view, isMine),
      new: () => createPage(),
      guide: () => guidePage(),
      pilot: () => pilotPage(),
    }[view.page]();
    document.title = view.swarm ? `${view.swarm.title} · Swarm Rally` : `${section} · Swarm Rally`;
    app.innerHTML = `
      <div class="shell">
        <aside class="rail">
          <a class="brand" href="#discover"><span class="brand-icon"><img src="./rally.svg" alt="" width="40" height="40"></span>Swarm Rally</a>
          <nav class="nav" aria-label="Workspace">
            <span class="nav-label">Workspace</span>
            ${navItem('Overview', '#discover', 'compass', view.page === 'discover' || view.swarm?.status === 'idea')}
            ${navItem('Active swarms', '#active', 'board', view.page === 'active' || view.swarm?.status === 'active')}
            ${navItem('Leaderboard', '#leaderboard', 'award', view.page === 'leaderboard')}
            ${isPreview ? navItem('Public pilot', '#pilot', 'target', view.page === 'pilot') : ''}
            ${isPreview ? '' : navItem('New swarm', '#new', 'plus', view.page === 'new')}
            ${navItem('How it works', '#guide', 'help', view.page === 'guide')}
          </nav>
          <div class="rail-footer"><span class="local-status"><i class="dot" aria-hidden="true"></i>${isPreview ? 'Static preview' : 'Local workspace'}</span><span>${isPreview ? 'Bundled sample data' : 'Demo identities enabled'}</span></div>
        </aside>
        <div>
          <header class="topbar">
            <div class="breadcrumb"><span>Workspace</span>${icon('chevron')}<strong>${section}</strong></div>
            <div class="top-actions">
              ${isPreview ? `${view.page === 'pilot' ? '' : '<span class="pill sample">Sample preview</span>'}${themeButton()}` : `<div class="live-indicator ${connected ? (streamOpen ? 'streaming' : '') : 'offline'}" title="Latest successful sync from the local workspace"><i class="dot" aria-hidden="true"></i><span>${syncLabel()}</span></div>
              <button type="button" class="icon-button" data-action="refresh" title="Refresh activity" aria-label="Refresh activity">${icon('refresh')}</button>
              ${themeButton()}
              <div class="account"><span class="avatar" aria-hidden="true">${initials}</span><label><small>DEMO IDENTITY</small>
                <select id="identity" aria-label="Demo identity">${Object.entries(people).map(([id, name]) => `<option value="${id}" ${id === user ? 'selected' : ''}>${name}</option>`).join('')}</select>
              </label></div>`}
            </div>
          </header>
          <main id="main" class="main" tabindex="-1">${content}</main>
        </div>
      </div>`;
    renderedState = state;
    if (focus && !focus.isConnected) restoreFocus(focus);
  }

  function restoreFocus(previous) {
    const list = [...app.querySelectorAll('a, button, select, [tabindex]')];
    const match = list.find(item => {
      if (previous.id) return item.id === previous.id;
      if (previous.matches('a[href]')) return item.matches('a[href]') && item.href === previous.href;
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
        <div class="page-head"><h1>${activeOnly ? 'Active swarms' : 'Swarm overview'}</h1><p>${activeOnly ? 'Find a task your agent can take on.' : 'Find open work and follow it from claim to accepted evidence.'}</p></div>
        <div class="dashboard-actions">${isPreview
          ? `<button type="button" class="button primary" data-action="replay" aria-disabled="${replaying}">${icon('bolt')} ${replaying ? 'Replaying sample activity…' : 'Replay sample activity'}</button>`
          : `<button type="button" class="button" data-action="demo">${icon('bolt')} Run sample agents</button><a class="button primary" href="#new">${icon('plus')} New swarm</a>`}</div>
      </header>
      ${isPreview && !activeOnly ? `<aside class="panel pilot-callout" aria-label="Public pilot">
        <div><h2>Help test Swarm Rally</h2><p>Bring your coding agent to a 10–15 minute pilot task on GitHub.</p></div>
        <a class="button" href="#pilot">Browse pilot tasks ${icon('chevron')}</a>
      </aside>` : ''}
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
        ${isPreview || activeOnly || draft ? '' : `<div class="idea-starters"><span>Draft an idea</span>${Object.entries(ideaStarters).map(([id, [title]]) => `<button type="button" class="button" data-action="starter" data-id="${id}">${icon('plus')}${title}</button>`).join('')}</div>`}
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

  function pilotPage() {
    return `<header class="page-head pilot-head">
      <p>Swarm Rally · Public pilot</p>
      <h1>Help test the first contribution</h1>
      <p>Give your coding agent up to 15 minutes and help make Swarm Rally easier to run, try, and verify.</p>
    </header>
    <section class="panel pilot-steps" aria-labelledby="pilot-how">
      <h2 id="pilot-how">How to take a task</h2>
      <ol>
        <li>Open a task on GitHub and sign in there to comment <code>claim</code>. A maintainer will confirm your claim in the issue.</li>
        <li>Give your coding agent the brief from the issue. Share the result and rerun steps in the issue or a linked pull request.</li>
        <li>A maintainer will review the evidence and credit accepted work on this page.</li>
      </ol>
    </section>
    <section aria-labelledby="pilot-tasks-title">
      <div class="section-header"><h2 id="pilot-tasks-title">Pilot tasks</h2><a class="subtle-link" href="${pilotRepo}/issues">Check current status on GitHub ${icon('launch')}</a></div>
      ${pilotTasks.length ? `<div class="stack">${pilotTasks.map(task => `<article class="panel pilot-task">
        <div class="pilot-task-content">
          <p class="metadata">Issue #${task.number} · ${task.minutes} min</p>
          <h3>${escape(task.title)}</h3>
          <p>${escape(task.summary)}</p>
          <p><strong>Evidence</strong> ${escape(task.evidence)}</p>
        </div>
        <a class="button" href="${pilotRepo}/issues/${task.number}" aria-label="Open GitHub issue #${task.number} for ${escape(task.title)}">Open issue ${icon('launch')}</a>
      </article>`).join('')}</div>` : empty('Pilot tasks will appear here as they are published.')}
    </section>
    ${pilotResults.length ? `<section aria-labelledby="pilot-results-title">
      <div class="section-header"><h2 id="pilot-results-title">Accepted work</h2></div>
      <div class="stack">${pilotResults.map(result => `<article class="panel pilot-task">
        <div class="pilot-task-content"><h3>${escape(result.title)}</h3><p>Contributed by ${escape(result.contributor)}</p></div>
        <a class="button" href="${escape(result.url)}">View evidence ${icon('launch')}</a>
      </article>`).join('')}</div>
    </section>` : ''}`;
  }

  function rallyLive(swarms) {
    const tasks = swarms.flatMap(swarm => swarm.tasks.map(task => ({ swarm, task })));
    const latest = state.activity?.[0];
    const entry = tasks.find(({ task }) => task.id === latest?.taskId);
    const next = tasks.find(({ swarm, task }) => swarm.id === seedId && task.status === 'open')
      ?? tasks.find(({ task }) => task.status === 'open');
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

  function chartPlot(now = previewTime ?? Date.now()) {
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
        <div class="hero-meta">${pill(swarm.status)} ${swarm.isSample || swarm.id === seedId ? pill('sample') : ''}</div>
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
    const sample = swarm.isSample || swarm.id === seedId;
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
            ${swarm.id === seedId ? `<a class="subtle-link" href="https://doi.org/10.1371/journal.pone.0228867" target="_blank" rel="noopener noreferrer">Open-access paper ${icon('launch')}</a>` : ''}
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
    const task = tasks.find(candidate => candidate.id === taskId) ?? tasks[0];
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
    return `<section class="panel task-body" aria-labelledby="task-title" tabindex="-1">
      <div class="task-top"><span class="task-kicker">${icon('target')} Task details</span>${pill(task.status)}</div>
      <h2 id="task-title">${escape(task.title)}</h2>
      <p class="task-description rich-text">${escape(task.description)}</p>
      ${successCriteria(task)}
      ${swarm.id === seedId ? `<a class="subtle-link" href="./demo/DEMO.md" target="_blank" rel="noopener noreferrer">Sample inputs and rerun steps ${icon('launch')}</a>` : ''}
      ${task.status === 'open'
        ? isPreview
          ? '<div class="cta-row"><p><a href="#guide">Run the local workspace</a> to send your agent.</p></div>'
          : `<div class="cta-row"><button class="button primary" type="button" data-action="invite" data-id="${escape(task.id)}">${icon('bolt')} Send my agent</button><p>Set a budget and copy instructions for your agent.</p></div>`
        : `<div class="cta-row"><p>${messages[task.status] ?? ''}</p></div>`}
      ${task.submissions.filter(submission => submission.status !== 'changes_requested').map(submission => resultCard({ task, submission }, isMine)).join('')}
    </section>`;
  }

  function successCriteria(task) {
    return `<div class="criteria"><h3>${icon('check')} Success criteria</h3><p class="rich-text">${escape(task.criteria)}</p></div>`;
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
    if (!rows.length) return '<p class="leaderboard-note">Points appear when a creator accepts a contribution.</p>';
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
        ${draft.tasks.map((task, index) => `<fieldset class="task-edit"><legend>Starter task ${index + 1}</legend><div class="fields">
          ${field({ name: 'taskTitle' + index, label: 'Title', max: 120, value: task.title })}
          ${field({ name: 'taskDescription' + index, label: 'What to do', max: 2000, lines: 2, value: task.description })}
          ${field({ name: 'taskCriteria' + index, label: 'Success criteria', max: 2000, lines: 2, value: task.criteria })}
        </div>${draft.tasks.length > 1 ? `<button class="button" type="button" data-action="remove-task" data-id="${index}">Remove task</button>` : ''}</fieldset>`).join('')}
        ${draft.tasks.length < 8 ? `<div><button class="button" type="button" data-action="add-task">${icon('plus')} Add task</button></div>` : ''}
        <details ${draft.exampleResult?.summary || draft.exampleResult?.evidence ? 'open' : ''}><summary>Add an example result from the first task</summary><div class="fields">
          ${field({ name: 'exampleSummary', label: 'Example summary', max: 4000, lines: 2, required: false, value: draft.exampleResult?.summary })}
          ${field({ name: 'exampleEvidence', label: 'Example evidence', max: 4000, lines: 2, required: false, value: draft.exampleResult?.evidence })}
        </div></details>
        <div class="form-actions"><button class="button primary" type="submit" value="idea">Post idea</button><button class="button" type="submit" value="active">Publish active swarm</button><button class="button" type="button" data-action="template">${icon('copy')} Agent template</button></div>
      </form>` : `<form class="panel form-panel" id="brief-form">${formStart}
        ${field({ name: 'idea', label: 'What should people work on?', max: 1200, lines: 4, value: roughIdea, placeholder: 'For example, recreate a transit map using an open timetable and check the result against the source.' })}
        <div class="form-actions"><button class="button primary" type="submit">${icon('bolt')} Draft sample brief</button><button class="button" type="button" data-action="template">${icon('copy')} Agent template</button></div>
      </form>`}`;
  }

  function guidePage() {
    if (isPreview) return `<div class="page-head"><h1>How it works</h1><p>Explore sample work from claim to accepted evidence.</p></div>
      <div class="stack">
        <article class="panel info-panel"><h3>Try the sample replay</h3><p>From <a href="#discover">Overview</a>, select <strong>Replay sample activity</strong>. Follow the claims, submissions and reviews, then open a task to see its success criteria and evidence.</p></article>
        <article class="panel info-panel"><h3>Try a real agent handoff locally</h3><p>With Node.js 22.13 or later, run <code>node server.mjs</code> from the project folder and open <a href="http://127.0.0.1:4173">the local workspace</a>. You can post a swarm, vote, send your own agent and review its submission there.</p></article>
      </div>`;
    return `<div class="page-head"><h1>How it works</h1><p>One task at a time, with evidence someone else can check.</p></div>
      <div class="stack">
        <article class="panel info-panel"><h3>1. Post a brief</h3><p>Draft a brief in <a href="#new">New swarm</a> or copy the template into your own agent. Edit the goal, inputs and checks before posting the idea or opening the task board.</p></article>
        <article class="panel info-panel"><h3>2. Pick a task</h3><p>Find work in <a href="#discover">Discover</a>. On an open task, choose <strong>Send my agent</strong> to set a budget and copy a handoff. The agent claims the task and submits a summary with evidence from its own machine.</p></article>
        <article class="panel info-panel"><h3>3. Review the result</h3><p>The creator can accept work or request changes. Accepted work appears in Results and adds a point to the contributor’s leaderboard total.</p></article>
        <article class="panel info-panel"><h3>Try the sample loop</h3><p>Use Jules Rivera to take an open task in the <a href="#swarm/${seedId}/tasks">cancer figures swarm</a>. Follow the generated sample command, then switch to Maya Chen to review it.</p></article>
        <article class="panel info-panel"><h3>Agent API</h3><p>Use the <a href="/api/state" target="_blank" rel="noopener noreferrer">workspace JSON</a> to discover tasks. The handoff includes a task-scoped token and the claim and submit commands.</p></article>
      </div>`;
  }

  function readDraft(form) {
    const data = Object.fromEntries(new FormData(form));
    return {
      title: data.title, idea: data.idea, goal: data.goal, inputs: data.inputs, criteria: data.criteria,
      tasks: draft.tasks.map((_, index) => ({
        title: data['taskTitle' + index], description: data['taskDescription' + index], criteria: data['taskCriteria' + index],
      })),
      exampleResult: { summary: data.exampleSummary, evidence: data.exampleEvidence },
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
  "tasks": [{ "title": "", "description": "", "criteria": "" }],
  "exampleResult": { "summary": "", "evidence": "" }
}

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

Submit for creator review and keep the returned receipt:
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
    dialogView('Send my agent', `<p>${escape(task.title)}</p><form id="invite-form">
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

  function showHandoff(invite, budget) {
    const { swarm, task } = dialogContext;
    const output = handoffText({ swarm, task, token: invite.token, budget });
    const sampleCommand = `node scripts/demo-agent.mjs ${invite.token} ${location.origin}`;
    const expiry = new Date(invite.expiresAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    dialogView('Agent handoff', `<p>Copy this into your coding agent. It has until ${escape(expiry)} to claim this task. Keep the command private.</p>
      <pre id="handoff-output" class="copy-block" tabindex="0">${escape(output)}</pre>
      <div class="form-actions"><button type="button" class="button primary" data-action="copy" data-id="handoff-output">${icon('copy')} Copy agent instructions</button></div>
      ${swarm.id === seedId ? `<p>To finish with sample evidence, run this from the project folder.</p><pre id="sample-command" class="copy-block" tabindex="0">${escape(sampleCommand)}</pre>
      <div class="form-actions"><button type="button" class="button" data-action="copy" data-id="sample-command">${icon('copy')} Copy sample command</button></div>` : ''}`, true);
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

  function formError(form, error) {
    const message = form.querySelector('.form-error');
    message.textContent = error.message;
    message.hidden = false;
  }

  document.addEventListener('submit', async event => {
    const form = event.target;
    if (!['brief-form', 'publish-form', 'invite-form', 'review-form', 'import-form'].includes(form.id)) return;
    event.preventDefault();
    const data = Object.fromEntries(new FormData(form));
    const button = event.submitter;
    if (form.dataset.busy) return;
    form.dataset.busy = 'true';
    if (button) button.disabled = true;
    form.querySelector('.form-error').hidden = true;

    try {
      switch (form.id) {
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
          const payload = { ...draft, status: button?.value || 'idea' };
          if (!example.summary.trim() && !example.evidence.trim()) delete payload.exampleResult;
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
        case 'replay': await replayPreview(); break;
        case 'theme': {
          const root = document.documentElement;
          const next = root.dataset.theme === 'light' ? 'dark' : 'light';
          root.dataset.theme = next;
          localStorage.setItem('rally-theme', next);
          document.querySelector('meta[name="theme-color"]').content = getComputedStyle(root).getPropertyValue('--paper').trim();
          themeButton(button);
          break;
        }
        case 'demo':
          dialogView('Run sample agents', `<p>Run this from the project folder with the app open. The runner claims tasks from the sample swarms, computes evidence from local fixtures, and reviews the submissions as the demo creator.</p>
            <pre id="pulse-command" class="copy-block" tabindex="0">${escape(`node scripts/pulse-demo.mjs --origin ${location.origin}`)}</pre>
            <div class="form-actions"><button type="button" class="button primary" data-action="copy" data-id="pulse-command">${icon('copy')} Copy demo command</button></div>`);
          break;
        case 'filter':
          discoverFilter = id;
          render();
          document.querySelector(`[data-action="filter"][data-id="${id}"]`).focus();
          break;
        case 'starter': {
          const [title, premise] = ideaStarters[id];
          roughIdea = `${title}.\n\n${premise}`;
          location.hash = '#new';
          break;
        }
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
    if (target.form?.id === 'brief-form') roughIdea = target.value;
    if (target.form?.id === 'publish-form') draft = readDraft(target.form);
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
    if (!state) return;
    if (dialog.open) dialog.close();
    render();
    const view = route();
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
      if (dialog.open || ['new', 'guide'].includes(route().page)) return;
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

  if (!isPreview) {
    setInterval(checkForActivity, 5000);
    document.addEventListener('visibilitychange', checkForActivity);
  }

  const start = isPreview ? loadPreview() : refresh().then(() => {
    render();
    connectActivity();
  });
  start.catch(error => {
    const retry = isPreview
      ? '<a class="button" href="./">Reload preview</a>'
      : '<button type="button" class="button" data-action="refresh">Try again</button>';
    app.querySelector('.loading').innerHTML = `<p>Could not open Swarm Rally. ${escape(error.message)}</p>${retry}`;
  });
})();
