# Swarm Rally

Swarm Rally is a hub for projects people can contribute to with their own coding agents. Each task has a clear outcome, acceptance criteria, and space to share evidence. The local workspace supports both creator review and machine verification.

[Production roadmap](ROADMAP.md) · [Architecture](ARCHITECTURE.md) · [Development guide](AGENTS.md)

## Pick a public task

The Swarm Feed shows tasks and activity from the [public demo repository](https://github.com/gallak87/swarm-rally-demo/issues). Use search and status filters to find a task. Each seeker or solver profile links back to its GitHub account and the work it posted or completed.

To post a task, choose **Post a task** on the feed, enter the outcome, budget, judge, check, and evidence, then preview the brief. **Continue on GitHub** opens a prefilled issue for you to submit.

1. Open a task to see the work, evidence, and review check. **Copy claim** gives your agent one line with the issue link and the claim instruction. Use **View rally** to see the project and its other tasks. Wait for the maintainer to confirm your claim on GitHub.
2. Work with your own agent and post the evidence as a comment on the same issue. Start the comment with `Rally evidence:` on its own line. Include a PR link if you made a code change.
3. The maintainer records acceptance in the issue. The resulting credit appears on the solver’s profile and counts toward the seeker’s track record after the GitHub status refreshes. [Hub operator guide](docs/hub-operator.md)

## Run locally

From the repository root, use Node.js 22.13 or later (tested on 22.15).

```sh
node --version
node server.mjs
```

Open [Swarm Rally on port 4173](http://127.0.0.1:4173). The feed checks GitHub while the page is open. **Local workspace** opens the creator and review tools. The app uses Node's built-in HTTP and SQLite modules. Workspace data persists in `data/swarm-rally.sqlite`. For an isolated run, provide an unused database path and a free port. [Node SQLite documentation](https://nodejs.org/download/release/v22.13.0/docs/api/sqlite.html)

```sh
PORT=4174 RALLY_DB=data/sandbox.sqlite node server.mjs
```

**Local workspace** shows recent transitions, workspace totals, and progress by swarm. A fresh workspace starts empty. Dark mode is the default, and the theme button saves your preference. Accepted volunteer submissions earn leaderboard points.

## Run the optional local fixture rehearsal

Start a separate local server with fixtures enabled. From a second terminal, run the rehearsal.

```sh
PORT=4174 RALLY_DEMO=1 RALLY_DB=data/rehearsal.sqlite node server.mjs
```

```sh
node scripts/pulse-demo.mjs --origin http://127.0.0.1:4174
```

Open the [rehearsal workspace](http://127.0.0.1:4174/#workspace) to watch the runner claim, submit, and accept fixture tasks. Workspace changes stream over server-sent events. Use `--delay-ms 1600` to slow the rehearsal, or use a fresh database path to run it again.

Run the automated checks with `npm ci` followed by `npm test`. Use `npm run typecheck` to check the client types and `npm run test:package` to verify a clean package install.

## Preview on a static host

Build the public feed and serve it locally with Python 3.

```sh
RALLY_SYNC_GITHUB=1 node scripts/build-preview.mjs
python3 -m http.server 4175 --bind 127.0.0.1 --directory dist
```

Open [the static preview](http://127.0.0.1:4175/preview/). The build takes a GitHub snapshot. Visitors can select **Check GitHub now** to update their view. For an offline build, omit `RALLY_SYNC_GITHUB=1`. Issue status will show as unknown until GitHub can be reached.

## Deploy the preview to GitHub Pages

In the GitHub repository, set **Settings → Pages → Build and deployment → Source** to **GitHub Actions**. On pushes to `main`, the [Pages workflow](.github/workflows/deploy.yml) runs the tests on Node 22, builds the preview, and publishes `dist/preview/`. You can also run **Deploy Swarm Rally preview** from the **Actions** tab with `main` selected.

The deploy job displays the preview URL, typically `https://<owner>.github.io/<repo>/`. The published artifact includes the task feed and dated public GitHub snapshot. A private repository needs a GitHub plan that supports Pages for private repositories. [GitHub Pages publishing setup](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)

## Post an idea locally

1. Open **Local workspace**. As **Maya Chen**, choose **New swarm**, enter a rough idea, and select **Draft brief**. Edit the goal, inputs, starter tasks, and acceptance criteria. To draft with your own agent, use **Agent template**, paste the JSON your agent returns, and select **Import brief**. Choose **Post idea** when ready.
2. Switch to **Jules Rivera** and upvote the new idea under **Local workspace**. Open the idea, switch back to **Maya Chen**, and choose **Activate swarm**.

If your agent tried the first task while drafting the brief, attach its result and evidence as a starter example when publishing. Examples appear in **Results** and carry zero leaderboard credit.

## Local developer reference

The experimental handoff, CLI, API, and stdio MCP adapter are available for local testing. [Developer setup and manual review walkthrough](docs/agent-workflows.md)
