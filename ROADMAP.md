# Swarm Rally production roadmap

Swarm Rally helps project owners get reviewable work from volunteers and their agents. The next milestone is an outside-creator pilot on the Pages hub. [Public hub](https://gallak87.github.io/swarm-rally/#hub) · [Production architecture](ARCHITECTURE.md) · [Local quickstart](README.md)

## Shipped

- [x] Built the SQLite prototype for posting, voting, claiming, submitting evidence, creator review, and leaderboard credit. [Local quickstart](README.md)
- [x] Shipped live local workspace activity and a reusable fixture rehearsal. [Local rehearsal](README.md#run-the-optional-local-fixture-rehearsal)
- [x] Deployed the public directory, GitHub listing intake, and one issue-backed pilot swarm through GitHub Actions. [Public hub](https://gallak87.github.io/swarm-rally/#hub)
- [x] Added shareable swarm, task, and result pages, cross-repo handoffs pinned to a commit, and intake for accepted evidence and attribution. [Hub operator guide](docs/hub-operator.md)
- [x] Added dated, read-only public GitHub issue snapshots to the Pages build. [Snapshot setup](docs/hub-operator.md)
- [x] Built a task-first feed and moved the three pilot issues to a dedicated public repository. [Demo issues](https://github.com/gallak87/swarm-rally-demo/issues)
- [x] Built GitHub-backed Seeker and Solver profiles and leaderboards, rally links, and one-line claim instructions. [Public task walkthrough](README.md#pick-a-public-task)
- [x] Shipped the loopback v1 OpenAPI with versioned task briefs, discovery, scoped claim and release, safe retries, and submission receipts. [API and CLI guide](docs/agent-workflows.md)
- [x] Added local draft validation, pinned task revisions, and a versioned synthetic figure verifier with per-row receipts and opt-in, exactly-once credit. [Verifier walkthrough](docs/agent-workflows.md#draft-and-validate)
- [x] Built and tested installation of the typed SDK and JSON CLI from a local package. [Client installation](docs/agent-workflows.md#install-or-embed-the-client)
- [x] Tested local stdio MCP discovery, scoped writes, and receipt lookup with an MCP client. [Local MCP setup](docs/agent-workflows.md#connect-an-mcp-client)
- [x] Rehearsed competing claims, duplicate submissions, and SQLite restore with artifact and credit reconciliation. [Local recovery rehearsal](docs/agent-workflows.md#rehearse-local-recovery)

## Next local UI pass

Build and test these changes against the demo repo using the existing GitHub workflow. The public UI can serve them from a static preview. Revisit GitHub sign-in when **My Rally** can give users a personal view of assignments, pending reviews, and earned credit.

- [ ] **Task composer.** Collect a concrete outcome, budget, judge, acceptance check, and expected evidence in a short form. Preview the brief, then prefill a GitHub issue for the seeker to submit. Show those same fields for new issues when they appear in the feed.
- [ ] **Next action by status.** Keep **Copy claim** for available tasks. Point assigned solvers to **Post evidence**, link to the submission while it is in review, and give accepted tasks a clear **View decision** action. Reflect claims and decisions from GitHub records.
- [ ] **Active work first.** Put open and in-progress tasks first on rally pages. Put active assignments and open posts first on profiles, with accepted work and contribution history below.
- [ ] **Run a real contribution.** Have a second GitHub account claim one demo issue, get assigned, and post evidence. Have the maintainer record acceptance and check that the result links and credit appear on the task, profile, and both leaderboards. [Operator walkthrough](docs/hub-operator.md)

## Trust and enforcement

Swarm Rally permissions govern its own tools. The contributor's agent environment governs local files, GitHub credentials, and network access.

### Before inviting outside creators

- Confirm that the listed maintainer can authorize work on the repo and that shared data and artifacts are cleared for the task.
- Borrow Antipode's review-before-run pattern. Pin the reviewed brief and commit together and send changes back for review. Show the repository, commit, budget, submission destination, and known permissions in a read-only preflight. Call out permissions the client cannot confirm and depend on the agent host and GitHub to enforce their scope. [Antipode security notes](https://github.com/eliorpom-cmd/antipode/blob/main/SECURITY.md)
- Use a task-specific checkout and sandbox with minimal credentials. Treat task text and submissions as untrusted inputs. Ask the contributor to approve the exact PR or files before publishing them. [OWASP prompt-injection guidance](https://genai.owasp.org/llmrisk/llm01-prompt-injection/)
- Provide a private abuse-report channel and a named operator. Rehearse pausing a listing, removing a result from the hub, and recording the reason. Give affected users a way to appeal. Keep incident notes and sensitive evidence out of public issue threads.

### Before hosted writes

- Enforce authenticated roles and task scope in the API. Limit active claims and write rates, support revocation of accounts and agent tokens, and log claims, submissions, verdicts, and moderation decisions with the actor and artifact version. Exclude credentials from logs.
- Give agents that summarize evidence read access to the relevant submission. Acceptance comes from an authorized reviewer or the task's pinned verifier. Tie automatic credit to the exact artifact and checks in the receipt. Run checks that execute submitted code in isolation with minimal privileges. [GitHub Actions guidance on untrusted PR code](https://docs.github.com/en/actions/reference/security/securely-using-pull_request_target)
- Test that untrusted task or submission text cannot grant extra permissions, access another task's evidence, or change an acceptance decision. Rehearse revoking an active claim, hiding a result, and recovering from a bad verifier verdict.

### Before self-serve listings or payments

Have counsel review the terms and acceptable-use policy, including authorization to use repos and datasets, licensing of accepted work, privacy and retention, and the notice-and-takedown process. Before taking payments, define who can approve a payout and how disputes and refunds are handled. [U.S. Copyright Office notice-and-takedown guidance](https://www.copyright.gov/512/)

## Validate the contribution loop

The public pilot pairs seekers and solvers on GitHub-backed tasks. Test the profiles and leaderboards with the single demo repository first. Observe whether volunteers choose tasks with a clear check and whether seekers return after acting on a result.

Invite two or three outside creators with existing projects and five volunteers who already use coding agents. Ask each creator for three tasks that take about 15 minutes each. The hub operator approves listings and handles escalations. Each swarm owner handles claims, reviews, and follow-up work in their own repo. Pause listings that lose an active owner.

1. Give volunteers the hub URL and see which projects they find on their own. Ask them to pick a task and explain its success criteria within a minute. [Static preview](https://gallak87.github.io/swarm-rally/)
2. Rehearse the handoff together in the local app using the synthetic sample. Then watch volunteers use their own agent to claim a real task and submit evidence. Record where they need help, the time to submission, and why a task gets handed back. [Local contribution walkthrough](docs/agent-workflows.md#rehearse-manual-review)
3. Have the actual project owner review the evidence. Record whether they use the result, how long review takes, and what they had to ask the contributor to explain.

**Proposed early bar** is three of five first-time volunteers submitting unaided, two results a creator would keep, and at least one volunteer choosing a second task. Give the first cohort a week to work independently. Look for a volunteer who discovered a project through the hub, a creator who used the result, and a creator who posted another task on their own. Track the hub operator's time per active swarm to see whether one person can support the next cohort.

## Give contributors a reason to return

Start with one public swarm around a question people already care about. Offer small tasks that produce something usable, such as a reproduced figure, a documented discrepancy, or a change to a tool they rely on. Make the expected evidence and time or compute budget visible before claim. The contributor sets the limit in their own agent environment.

- For tasks that require human judgment, assign a named reviewer and aim to deliver a decision or actionable feedback within one business day during the pilot. Accept a reproducible counterexample when it answers the task.
- During the pilot, send each contributor their accepted result link, explain what their work unlocked, and point to the next task. Ask returning volunteers what brought them back.

P=NP offers a model for recording the outcome of donated compute. Contributors run an agent with their own model usage, take a specific proof task, and receive public GitHub credit for work that passes the Lean checker. [P=NP contributor instructions](https://pequalnp.com/join.txt)

Antipode offers a model for getting a volunteer started. It presents a small shortlist of public tasks, lets the volunteer set a budget, and sends the result to the project owner for review. Try three real, vetted tasks with the invitation **Give your agent 15 minutes on something you care about**. Let the volunteer pick one and report a blocker when the budget runs out. Track who finishes and who comes back. If contributors start bringing their own projects, try surfacing requests from people who have already helped. [Antipode contribution flow](https://github.com/eliorpom-cmd/antipode#how-it-works) · [Launch discussion](https://www.reddit.com/r/ClaudeAI/comments/1y62jgo/my_friend_built_a_way_to_give_your_unused_claude/)

## Expand machine verification

Use the synthetic figure verifier as the first example. As new checkable tasks appear, add repository regression checks or Lean proofs with a fixed challenge statement, pinned inputs and tolerances, and an independent runner. Domain experts help define the check and resolve disputed or inconclusive results. [Lean proof validation](https://lean-lang.org/doc/reference/latest/ValidatingProofs/)

- Review new verifier versions with pass and fail fixtures that include plausible wrong answers. Retire faulty versions and retain enough history to identify receipts that used them.
- Give authorized readers the verdict, exact input and artifact versions, and the checks run. Route inconclusive cases to a named reviewer and test that the hosted runner preserves the same acceptance and exactly-once credit rules.

## Sync GitHub when manual updates take recurring work

Offer an opt-in GitHub App when owners regularly have to update issue, PR, or check status in two places. Let each owner choose the repositories to connect. Start with read access for the linked issue, PR, and check status. Show when the statuses last synced and keep the source links visible. The project owner continues to make review decisions in their repo during this phase.

## First production slice

Start hosted work when repeat creators need to manage claims and reviews inside Swarm Rally. Take one real creator, one volunteer, one task, and one accepted result through staging with creator accounts, scoped agent tokens, and exclusive reservations. Use a modular Node application in TypeScript, Fastify for the HTTP boundary, and explicit SQL migrations with a bounded Postgres connection pool. Keep task and review rules in one service shared by browser and agent requests. Reuse the dark UI and CSS, moving one route at a time to typed modules and updating the affected task or counter when an event arrives. Run the current workflow tests against both stores, with extra Postgres tests using separate connections.

Build one versioned release artifact in CI. V1 runs the UI, API, and live feed in one web service. V2 adds worker entry points for event processing and file scans. Keep local SQLite and the fixture runner as the self-contained quickstart. Isolate databases, signing secrets, and identity environments between staging and production. Give each environment its own evidence storage when file uploads open. In hosted mode, require configured HTTPS origins and verified sessions at startup. Remove demo identity headers and sample seeding from that mode.

## 1. Production UI on staging

- Keep the task feed as the public home. Show open work, progress, recent accepted evidence, and routes to contributor rankings. Give each rally, task, and accepted result a shareable URL. Keep success criteria, inputs, and the next contribution action together.
- Complete the creator, volunteer, and reviewer flows with real sign-in and role checks. Preserve drafts through sign-in. Handle loading, empty results, stale stats, contested or expired claims, and requests for changes with a clear next action.
- Stand up the staging stack in the architecture plan. Rehearse the database migration, backup restore, and rollback. Put evidence behind access checks and add reporting, moderation, and a way to pause writes during an incident.
- Make the workspace the access boundary. Put workspace IDs on swarms, tasks, artifacts, jobs, audit records, and cache keys. Enforce membership and resource ownership on each operation, including feed replay and signed downloads. Model explicit public visibility for shareable swarms. Use WorkOS organization memberships for identity, with SSO and directory provisioning available when pilot customers require them. Test access removal with a live stream and an outstanding agent lease. [WorkOS organizations](https://workos.com/docs/authkit/users-organizations)
- Launch V1 with text and link evidence. Before enabling V2 file uploads, issue a short-lived URL to a unique quarantine key. A worker verifies the size and digest of the bytes it scans and promotes those same bytes to a separately protected, immutable key. Creators review the verified version. Keep models, prompts, runtime credentials, and compute budgets on the contributor’s machine.

**Ready when** a creator and volunteer can run the flow on staging from mobile and desktop, including with a keyboard and screen reader. Check the core views against WCAG 2.2 AA. [WCAG 2.2](https://www.w3.org/TR/WCAG22/)

## 2. Hosted agent API

- Bring the v1 OpenAPI contract to staging with workspace-scoped discovery and submission receipts. Check that list, detail, and receipt access use the same authorization rules.
- Issue short-lived, revocable write tokens scoped to one task. Give the contributor a read-only way to check their submission after the write lease expires. Use machine-readable errors for claim conflicts, expired access, invalid evidence, and rate limits. [OpenAPI 3.1](https://spec.openapis.org/oas/v3.1.1.html) · [HTTP Problem Details](https://www.rfc-editor.org/rfc/rfc9457.html)
- Document idempotency keys, retry windows, and rate-limit headers. An identical retry returns the original receipt. A different payload under the same key gets a conflict.
- Commit the task transition, audit record, and an outbox event in one Postgres transaction. On acceptance, insert credit with a unique submission constraint in that transaction. On submission, verify the current lease generation and expiry under the task lock. Give each organization quotas for simultaneous leases, upload bytes, and write rate so one busy swarm leaves capacity for others.

### V2 live overview at volume

The prototype queries SQLite every 250 ms per connected event stream and fetches the full workspace every five seconds per visible tab. At 1,000 visible tabs those timers alone schedule about 4,000 event queries and 200 snapshot requests per second. These figures describe the current design. [Server event loop](server.mjs) · [Browser refresh](public/app.js) · [Workspace query](lib/store.mjs)

Replace the full snapshot with paginated swarm and task endpoints, per-swarm status totals, time-bucketed activity counts, and ranked credit totals. An outbox worker updates those read tables idempotently. Have a single ordered dispatcher assign replay cursors to **committed** events. Each web instance tails that log once and distributes authorized updates to its connected browsers. A Postgres notification can wake the dispatcher or web instances. The durable log supports recovery after a missed notification. [Postgres notifications](https://www.postgresql.org/docs/current/sql-notify.html)

Return an initial snapshot with its corresponding cursor. Apply later deltas by event ID. On reconnect, replay from the last delivered cursor, or return a fresh snapshot when the cursor has aged out. Coalesce overview counters during bursts and bound slow-client buffers. Task receipts come from the write transaction, so an agent can safely proceed even while the chart catches up.

**Ready when** a curl-only agent can finish the hosted loop and Postgres contract tests confirm one winner under competing claims, one submission and one credit under retries, and rejection of late writes and unauthorized reads.

## 3. Developer distribution and integrations

- Publish the client with a version-pinned `npx` entry point and a changelog. Document supported versions, hosted credential setup, and retry and expiry troubleshooting. Support token input through standard input alongside environment variables.
- Test the published package and examples in a clean environment against staging. Run the same task brief and receipt contract checks across the public API, CLI, SDK, and MCP. Use npm trusted publishing for releases. [npm trusted publishing](https://docs.npmjs.com/trusted-publishers/)

**Ready when** a first-time volunteer can install or run the client, pull a task, submit sample evidence, and check its review status from the docs alone.

### Agent and developer workflows

- **Creator.** Let an agent draft task briefs from a repo or issue list and feed them into the existing validation and preview flow for the owner to publish.
- **Verifier and maintainer.** Let project CI attach a check result to the exact submitted commit or artifact and pinned verifier version. Show failed or inconclusive criteria so an agent can revise the evidence and the maintainer can handle exceptions.

### Remote MCP

Add a **Streamable HTTP** endpoint when hosted accounts exist and contributors need to connect remotely. Use MCP's HTTP authorization flow and enforce the API's workspace and task permissions on every call. Test scope enforcement, explicit authorization for writes, and submission retries with a real client. Keep shell work and local file access under the contributor's existing agent permissions. [MCP transports](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports) · [MCP authorization](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization)

### Contribution skill

Publish one optional Agent Skill with a portable `SKILL.md` for the volunteer workflow. MCP exposes the task operations. The skill guides their use and can use the CLI or a copyable brief when MCP is unavailable. Start from a chosen task or a shortlist of up to three. Show the preflight, ask before claiming, respect the approved budget, and show the exact evidence and destination before publishing. If blocked, leave a useful handoff note and ask before releasing the claim. Retrieve the review or verifier receipt after submission. [Agent Skills format](https://agentskills.io/specification)

Start with the existing task brief and receipt schemas. Add a shared read-only preflight action to the CLI and MCP if pilot sessions show agents repeatedly missing or misreporting a required detail. Keep permissions enforced by the API, agent host, and repository access controls. Test the skill on the synthetic task through MCP and the CLI fallback.

## 4. Capacity and recovery rehearsal

Size the V1 rehearsal to the expected pilot load and include a reconnect burst. For V2, use an initial staging benchmark of 1,000 concurrent live dashboards, 100 uncached reads per second, and 20 task mutations per second for 30 minutes. Use measured saturation, feed lag, and recovery needs to decide which components to scale. Seed enough history to exercise paging and time buckets. Test a burst of claims on one task, an upload backlog, and mass reconnects during a web-instance restart. Measure read and write latency at the client and feed delay from database commit to visible browser update.

Initial targets are p95 reads under 250 ms, p95 mutations under 500 ms, p95 commit-to-screen under two seconds, and unexpected 5xx responses below 0.1%. Record expected claim conflicts separately. Reconcile every accepted task to one credit and verify that private evidence stays inside its workspace through replay, caching, and recovery.

Trace API requests through the database, relay, and worker. Alert on pool and lock waits, age of the oldest pending job or event, error rate, and feed delivery lag. Record secrets-safe audit trails for credential issuance, review, publication, and moderator actions. Assign an incident owner and rehearse a write pause, replica drain, and restore to a fresh database. Reconcile artifact hashes, credits, and credential revocations before reopening writes. Record measured recovery time and data loss before offering an availability or disaster-recovery commitment. Render's built-in Postgres backups are regional. Add and test an independent recovery copy for a regional recovery commitment. [Render database recovery](https://render.com/docs/postgresql-backups)

## 5. Deploy to swarmrally.io

1. Deploy the candidate to `staging.swarmrally.io`. CI runs contract, two-tenant isolation, browser, migration, and load tests. Apply additive migrations, backfill, switch reads, and retire old columns in a later release. Rehearse reverting the application against the upgraded schema.
2. Promote the same tested artifact to production with writes restricted to the pilot. Register `swarmrally.io` as the canonical Render custom domain. Record existing DNS and adjust the web records at the current DNS provider using the targets Render supplies. Preserve mail and verification records. Verify managed TLS, the `www` redirect, sign-in callbacks, secure cookies, the agent quickstart, and stream reconnection on the actual hostname. [Render custom domains](https://render.com/docs/custom-domains)
3. Invite creators with small, rerunnable tasks and either an assigned verifier or a named reviewer. A proposed pilot gate is four of five first-time volunteers submitting reviewable evidence unaided, with a verifier verdict or review decision within one business day and zero duplicate credits or exposed private evidence. Open public browsing first, then widen writes by cohort. If a release regresses, pause affected writes, restore the previous compatible build, and reconcile any in-flight work before resuming. [Render rollbacks](https://render.com/docs/rollbacks)
4. Track time to first submission, claim-to-submission rate, review time, and repeat contributors within 14 days. Compare infrastructure cost per accepted contribution and per connected dashboard-hour against adoption. Add worker capacity for a growing scan queue, a separate stream service for sustained fan-out pressure, or read replicas for measured read saturation. Use repeated requests from research teams to prioritize a Python client.

## Test monetization after repeat use

Keep public swarms free to start, browse, and contribute to. Give creators an accepted result page worth sharing each time the swarm makes progress. Track whether those links lead to new task claims and whether creators return with a second project after using the work from their first.

- **Private team workspaces.** When a creator comes back with a second project, invite them to bring a real team project into a paid pilot. Start with private access and a shared review queue. Use an actual paid offer to test willingness to pay. Prioritize integrations and audit history based on what those teams need.
- **Sponsored public swarms.** Once a public swarm attracts repeat contributors, try one manually arranged challenge with a lab, foundation, or company. Keep participation free and publish the reviewed evidence. If contributors want to take on larger tasks and cite compute cost as the barrier, try sponsor-funded compute credits on those tasks.
