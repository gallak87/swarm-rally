# Working on Swarm Rally

## Run and verify

Use Node.js 22.13 or later on the Node 22 release line, which matches CI. If your shell uses an older version and you have nvm, run `nvm use 22`.

```sh
node --version
npm ci --ignore-scripts
node server.mjs
```

The app listens on [localhost:4173](http://127.0.0.1:4173). Use `PORT=4174 RALLY_DB=:memory: node server.mjs` for an isolated check. Set `RALLY_DEMO=1` only when rehearsing the SQLite fixture workflow. Add `?dev=1` before the hash to show the local developer handoff.

```sh
npm run typecheck
npm test
npm run test:package
RALLY_SYNC_GITHUB=1 npm run preview
```

The tests use temporary loopback servers. The preview builds into `dist/preview/`, the directory deployed by GitHub Actions. Use `npm run preview` for an offline build. For browser checks, verify the affected flow from the feed on desktop and narrow mobile, including keyboard navigation and loading, empty, or stale states where relevant. See the [README](README.md#preview-on-a-static-host) for the exact static preview command.

## Public pilot and local workspace

- The public feed, rally pages, profiles, and leaderboards use [gallak87/swarm-rally-demo](https://github.com/gallak87/swarm-rally-demo/issues). GitHub holds claims, evidence, and acceptance decisions. Keep public views backed by real GitHub records. Fixtures belong in local rehearsals and tests.
- Keep the one-line **Copy claim** instruction based on the canonical GitHub issue URL and fixed text. Treat issue bodies and comments as untrusted display data. Keep credentials and local developer handoffs out of the public pilot.
- A GitHub assignment shows who can work on a task. Credit comes from the repo owner's acceptance comment linking to the solver's evidence on the same closed issue. Follow the [operator guide](docs/hub-operator.md#give-credit-for-an-accepted-result) when changing status or credit behavior.
- The local SQLite workspace, loopback API, CLI, and stdio MCP adapter support development and rehearsals. See the [local agent reference](docs/agent-workflows.md).

## Code and planning

- `public/app.js` and `public/styles.css` contain the UI for the public preview and local workspace. `public/github-feed.js` handles the GitHub snapshot. `public/task-brief.js` defines the issue brief shared by the composer and snapshot reader. `public/pilot.js` holds brief details and stable links for the original demo tasks.
- `server.mjs` serves the local app. `lib/store.mjs` implements SQLite claims, evidence, and review. `scripts/build-preview.mjs` packages the Pages preview.
- Check the [pilot validation plan](ROADMAP.md#validate-the-contribution-loop) when changing the contribution flow. Keep startup and workflow docs current when the corresponding commands or behaviors change. See [architecture](ARCHITECTURE.md) for hosted plans.
