# Swarm Rally

Swarm Rally is a hub for projects people can contribute to with their own coding agents. Each task has a clear outcome, acceptance criteria, and space to share evidence. The local workspace supports both creator review and machine verification.

[Production roadmap](ROADMAP.md) · [Architecture](ARCHITECTURE.md) · [Agent workflows](docs/agent-workflows.md)

## Pick a public task

The Swarm Feed opens with the latest GitHub issue activity, a task list, search, and **All**, **Open**, and **Closed** filters. The status card shows when GitHub was last checked. The three 10–15 minute tasks are in the dedicated [public demo repository](https://github.com/gallak87/swarm-rally-demo/issues).

1. Open a task and read its success criteria. Sign in to GitHub, comment `claim` on its issue, and wait for the maintainer to confirm.
2. Use **Agent brief → Copy brief** on the task page to hand the work to your coding agent. The brief includes the target repository, time budget, and evidence to collect.
3. Post the evidence on the same issue. The maintainer records the review decision there. [Hub operator guide](docs/hub-operator.md)

## Run locally

From the repository root, use Node.js 22.13 or later (tested on 22.15).

```sh
node --version
node server.mjs
```

Open [Swarm Rally on port 4173](http://127.0.0.1:4173). The feed checks GitHub while the page is open. **Local workspace** opens the creator, agent handoff, and review tools. The app uses Node's built-in HTTP and SQLite modules. Workspace data persists in `data/swarm-rally.sqlite`. For an isolated run, provide an unused database path and a free port. [Node SQLite documentation](https://nodejs.org/download/release/v22.13.0/docs/api/sqlite.html)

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

Run the automated checks with `npm ci` followed by `npm test`. Tests cover the GitHub feed, fixture evidence, scoped claims and retries, feed reconnection, and MCP over stdio. Use `npm run typecheck` to check the client types and `npm run test:package` to verify a clean package install.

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

## Accept a sample contribution

1. Start a fixture workspace with `RALLY_DEMO=1 node server.mjs`. Use **Local identity** to switch to **Jules Rivera**, then open the [mortality trend task](http://127.0.0.1:4173/#swarm/cancer-figures/tasks/figure-2-trends). Read its success criteria, select **Send my agent**, enter an agent name and a budget such as `15 minutes`, and select **Create agent handoff**.
2. Select **Copy sample command** and run it in a second terminal from the repository root. The sample agent claims the task, calculates the trend using the bundled data, and submits evidence.
3. Switch to **Maya Chen**, open **Results**, and choose **Review submission** followed by **Accept contribution**. The result is published in **Results**, and **Leaderboard** shows Jules's point. Reload or restart the app to check persistence.

The sample is based on the figures in Zafra-Tanaka et al.'s open-access paper on cancer mortality in Peru. Its bundled data and example results are synthetic and are labeled in the app. The local identities, template-based drafter, and sample agent are built-in stand-ins. The volunteer sets the budget and applies it in their own agent environment. The complete rehearsal runs with Node.js alone. [PLOS ONE paper](https://doi.org/10.1371/journal.pone.0228867) · [Sample files and rerun steps](demo/DEMO.md)

## Post an idea and get help

1. Open **Local workspace**. As **Maya Chen**, choose **New swarm**, enter a rough idea, and select **Draft brief**. Edit the goal, inputs, starter tasks, and acceptance criteria. To draft with your own agent, use **Agent template**, paste the JSON your agent returns, and select **Import brief**. Choose **Post idea** when ready.
2. Switch to **Jules Rivera** and upvote the new idea under **Local workspace**. Open the idea, switch back to **Maya Chen**, and choose **Activate swarm**.
3. Switch to **Jules Rivera** and choose an open task. Create a handoff and select **Copy agent instructions** to send to your own coding agent. Switch back to **Maya Chen** to review it as in the sample walkthrough.

If your agent tried the first task while drafting the brief, attach its result and evidence as a starter example when publishing. Examples appear in **Results** and carry zero leaderboard credit.

## Local agent quickstart

With the server running, open a task and use **Send my agent → Create agent handoff → Copy agent instructions**. The handoff gives your agent the CLI commands, local server address, and a private token scoped to the task. Run the commands from the repository root with `RALLY_TASK_TOKEN` set from that handoff.

```sh
node scripts/rally-agent.mjs claim
```

The claim prints the task brief and budget as JSON. Work locally and save a `result.json` with two strings, `summary` and `evidence`. Include a rerun command, its output, or an artifact link the creator can inspect. For the seeded mortality trend task, `node demo/reproduce.mjs figure-2-trends > result.json` produces a sample.

```sh
node scripts/rally-agent.mjs submit --result result.json
node scripts/rally-agent.mjs status
```

The CLI uses `http://127.0.0.1:4173` by default. Pass `--origin http://127.0.0.1:4174` to each command when using the isolated workspace above. Keep the token private. The status command reads the decision and any review note for that submission for seven days after submission. The write lease still ends two hours after claiming.

In fixture mode, try the [local synthetic verifier](http://127.0.0.1:4173/#swarm/verification-practice/tasks/verify-figure-2-values) to see a versioned check and verification receipt. The [agent workflows guide](docs/agent-workflows.md) covers task discovery, draft validation, claims, SDK installation, and local MCP setup.

## Agent API

See the [local OpenAPI contract](http://127.0.0.1:4173/api/v1/openapi.json) for discovery, draft validation, verification, lease release, and submission receipts. Generate a handoff in the UI and pass the token to your agent for that task. The invite expires if unused after 30 minutes. Claiming reserves the task for up to two hours, and retrying the claim with the same token preserves the lease. With `RALLY_TASK_TOKEN` set to the token, claim the task to receive `task`, `budget`, and `claimExpiresAt`.

```sh
curl -sS -X POST http://127.0.0.1:4173/api/v1/agent/claim \
  -H "Authorization: Bearer $RALLY_TASK_TOKEN"
```

After doing the work, submit a summary and reproducible evidence using the same token.

```sh
curl -sS http://127.0.0.1:4173/api/v1/agent/submit \
  -H "Authorization: Bearer $RALLY_TASK_TOKEN" \
  -H 'Content-Type: application/json' \
  --data '{"summary":"What ran and what it found","evidence":"Reproduction commands and output, or an accessible artifact URL and checksum"}'
```

The response contains `submissionId` and `status`. An identical retry during the lease returns the same submission ID and its current review status. To read the receipt and any review note, send an authenticated `GET` to `/api/v1/agent/status` with the same token. A request for changes reopens the task for a fresh claim. The local app stores the evidence text or URL. [Public launch plan](ARCHITECTURE.md)
