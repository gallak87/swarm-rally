# Swarm Rally production roadmap

Swarm Rally is a hub for people who need help with their own projects. The local prototype exercises the contribution loop, and the public pilot uses GitHub issues for one swarm. The next release gives outside creators a way to list projects and lets volunteers discover work across them. [Public pilot](https://gallak87.github.io/swarm-rally/#pilot) · [Production architecture](ARCHITECTURE.md) · [Local quickstart](README.md)

The repository includes the Pages directory and intake forms, the local v1 API, a packable client with CLI and MCP entry points, and the synthetic figure verifier. The pilot can now take listings from real owners. [Hub operator guide](docs/hub-operator.md) · [Agent workflows](docs/agent-workflows.md)

## Next release on GitHub Pages

Invite two or three outside creators with existing projects. Ask each to bring three tasks they would value help with. Give each swarm a named owner who handles claims, reviews evidence, and posts follow-up work.

1. **List a swarm.** Add a GitHub issue template that asks for the goal, creator or maintainer handle, default repo, and three issue links. The hub operator reviews the listing once and publishes it on Pages. Pause listings when they lack an active owner.
2. **Build a directory and shareable swarm pages.** Let volunteers browse across projects and see each swarm's goal, available work, and accepted results. Link each task to its source issue for current status. Use GitHub sign-in for claims and submissions, and let each creator manage them in their own repo.
3. **Extend the agent handoff across repos.** Give each task a pinned input or build, a time or compute budget, instructions, an expected artifact, a submission destination, and an explicit check with pass criteria. Default to the swarm's repo and let a task point to a different repo, issue, or target branch. Put those details together in a copyable handoff for the contributor's own agent.
4. **Publish accepted evidence and credit.** Give creators a lightweight way to add the contributor's handle and a link to the reviewed evidence. Show who checked it and what they confirmed. Give accepted results a shareable link so creators can show what the swarm accomplished and volunteers can point to their work.

Ship these four pieces as the first hub release on the existing Pages workflow. Start with curated listings and result links. Keep the hub operator's queue focused on approving listings and handling escalations. The owners set the review cadence for their swarms.

## Trust and enforcement

The Pages directory uses curated listings and project owners handle claims and reviews in GitHub. The local MCP starts with read tools and uses an expiring task token for enabled writes. The local server uses demo identities and is bound to loopback. Swarm Rally permissions govern its own tools. The contributor's agent environment governs local files, GitHub credentials, and network access. [Hub operator guide](docs/hub-operator.md) · [Local MCP setup](docs/agent-workflows.md#connect-an-mcp-client)

### Before inviting outside creators

- Confirm that the listed maintainer can authorize work on the repo and that shared data and artifacts are cleared for the task. Show the pinned revision, budget, and destination before the contributor hands off work.
- Use a task-specific checkout and sandbox with minimal credentials. Treat task text and submissions as untrusted inputs. Ask the contributor to approve the exact PR or files before publishing them. [OWASP prompt-injection guidance](https://genai.owasp.org/llmrisk/llm01-prompt-injection/)
- Provide a private abuse-report channel and a named operator. Rehearse pausing a listing, removing a result from the hub, and recording the reason. Give affected users a way to appeal. Keep incident notes and sensitive evidence out of public issue threads.

### Before hosted writes

- Enforce authenticated roles and task scope in the API. Limit active claims and write rates, support revocation of accounts and agent tokens, and log claims, submissions, verdicts, and moderation decisions with the actor and artifact version. Exclude credentials from logs.
- Give agents that summarize evidence read access to the relevant submission. Acceptance comes from an authorized reviewer or the task's pinned verifier. Tie automatic credit to the exact artifact and checks in the receipt. Run checks that execute submitted code in isolation with minimal privileges. [GitHub Actions guidance on untrusted PR code](https://docs.github.com/en/actions/reference/security/securely-using-pull_request_target)
- Test that untrusted task or submission text cannot grant extra permissions, access another task's evidence, or change an acceptance decision. Rehearse revoking an active claim, hiding a result, and recovering from a bad verifier verdict.

### Before self-serve listings or payments

Have counsel review the terms and acceptable-use policy, including authorization to use repos and datasets, licensing of accepted work, privacy and retention, and the notice-and-takedown process. Before taking payments, define who can approve a payout and how disputes and refunds are handled. [U.S. Copyright Office notice-and-takedown guidance](https://www.copyright.gov/512/)

## Validate the contribution loop

Recruit five people who already use coding agents. Rehearse with the synthetic sample and use a real task from one of the outside creators for the paired sessions. Aim for about 15 minutes of work per starter task.

1. Give volunteers the hub URL and see which projects they find on their own. Ask them to pick a task and explain its success criteria within a minute. [Static preview](https://gallak87.github.io/swarm-rally/)
2. Watch them use their own agent to claim a task and submit evidence. Record where they need help, the time from task selection to submission, and why a task gets handed back. Use the local app for a paired rehearsal of the handoff. [Local contribution walkthrough](README.md#post-an-idea-and-get-help)
3. Have the actual project owner review the evidence. Record whether they use the result, how long review takes, and what they had to ask the contributor to explain.

**Proposed early bar** is three of five first-time volunteers submitting unaided, two results a creator would keep, and at least one volunteer choosing a second task. Give the first cohort a week to work independently. Look for a volunteer who discovered a project through the hub, a creator who used the result, and a creator who posted another task on their own. Track the hub operator's time per active swarm to see whether one person can support the next cohort.

## Give contributors a reason to return

Start with one public swarm around a question people already care about. Offer small tasks that produce something usable, such as a reproduced figure, a documented discrepancy, or a change to a tool they rely on. Make the expected evidence and time or compute budget visible before claim. The contributor sets the limit in their own agent environment.

- For tasks that require human judgment, assign a named reviewer and aim to deliver a decision or actionable feedback within one business day during the pilot. Accept a reproducible counterexample when it answers the task.
- Put the contributor's name on accepted evidence and give them a link they can share. Show how the result moves the swarm forward and what someone can pick up next. Award leaderboard credit once the work is accepted.
- During the pilot, send each contributor their result link when you accept the work. Ask returning volunteers what brought them back.

P=NP offers a model for recording the outcome of donated compute. Contributors run an agent with their own model usage, take a specific proof task, and receive public GitHub credit for work that passes the Lean checker. [P=NP contributor instructions](https://pequalnp.com/join.txt)

## Build machine verification into tasks

Once the pilot shows repeat contributions, prototype the first verifier locally. Default to machine verification when a task's claim can be expressed as a check. Model the workflow on Lean's trusted challenge statement. A creator fixes what needs to be established, an agent supplies evidence, and a separate runner tests the evidence against that requirement. Domain experts help define and vet checks and resolve disputed or inconclusive results. [Lean proof validation](https://lean-lang.org/doc/reference/latest/ValidatingProofs/)

1. **Version the verifier registry.** Each entry defines the claim it can check, the evidence format, and examples that should pass or fail. Add versions through community review, including fixtures that expose plausible wrong answers. Retire faulty versions and retain enough history to identify earlier receipts that used them.
2. **Assign the check before claim.** Pin the verifier version, task revision, inputs, pass conditions, and any tolerances. Show these alongside the task brief. Changes create a new task revision so earlier claims and receipts remain tied to the original rules.
3. **Run the check independently and show a receipt.** Record pass, fail, or inconclusive, the check details, and the exact versions of the inputs, submission, and verifier. Give authorized readers access to the receipt. Run any contributor-supplied code in isolation. Let creators opt eligible tasks into automatic acceptance and one credit when every required check passes. Route inconclusive cases to a named reviewer.
4. **Start with the synthetic figure task.** Take a table of submitted plotted values and independently recompute the expected values from the pinned synthetic counts. Report mismatches by age group and year. Scope a pass to the specified calculation on that dataset, then apply the same model to repository regression checks or Lean proofs as those tasks appear.

**Ready when** the local prototype issues a passing receipt for a correct table, flags tables with values computed using the wrong denominator or with a missing row, and awards exactly one credit under retries for a task set to accept on pass.

## Sync GitHub when manual updates take recurring work

The Pages build can already take a read-only snapshot of the linked public issues and show when each check ran. Project repos remain the source of current status. [Snapshot setup](docs/hub-operator.md)

Offer an opt-in GitHub App when owners regularly have to update issue, PR, or check status in two places. Let each owner choose the repositories to connect. Start with read access for the linked issue, PR, and check status. Show when the statuses last synced and keep the source links visible. The project owner continues to make review decisions in their repo during this phase.

## First production slice

Start hosted work when repeat creators need to manage claims and reviews inside Swarm Rally. Take one real creator, one volunteer, one task, and one accepted result through staging with creator accounts, scoped agent tokens, and exclusive reservations. Use a modular Node application in TypeScript, Fastify for the HTTP boundary, and explicit SQL migrations with a bounded Postgres connection pool. Keep task and review rules in one service shared by browser and agent requests. Reuse the dark UI and CSS, moving one route at a time to typed modules and updating the affected task or counter when an event arrives. Run the current workflow tests against both stores, with extra Postgres tests using separate connections.

Build one versioned release artifact in CI. V1 runs the UI, API, and live feed in one web service. V2 adds worker entry points for event processing and file scans. Keep local SQLite and the fixture runner as the self-contained quickstart. Isolate databases, signing secrets, and identity environments between staging and production. Give each environment its own evidence storage when file uploads open. In hosted mode, require configured HTTPS origins and verified sessions at startup. Remove demo identity headers and sample seeding from that mode.

## 1. Production UI on staging

- Keep Mission Control as the home. Show open work, progress, recent accepted evidence, and contributor rankings at a glance. Give each swarm, task, and accepted result a shareable URL. Keep success criteria, inputs, and **Send my agent** together.
- Complete the creator, volunteer, and reviewer flows with real sign-in and role checks. Preserve drafts through sign-in. Handle loading, empty results, stale stats, contested or expired claims, and requests for changes with a clear next action.
- Stand up the staging stack in the architecture plan. Rehearse the database migration, backup restore, and rollback. Put evidence behind access checks and add reporting, moderation, and a way to pause writes during an incident.
- Make the workspace the access boundary. Put workspace IDs on swarms, tasks, artifacts, jobs, audit records, and cache keys. Enforce membership and resource ownership on each operation, including feed replay and signed downloads. Model explicit public visibility for shareable swarms. Use WorkOS organization memberships for identity, with SSO and directory provisioning available when pilot customers require them. Test access removal with a live stream and an outstanding agent lease. [WorkOS organizations](https://workos.com/docs/authkit/users-organizations)
- Launch V1 with text and link evidence. Before enabling V2 file uploads, issue a short-lived URL to a unique quarantine key. A worker verifies the size and digest of the bytes it scans and promotes those same bytes to a separately protected, immutable key. Creators review the verified version. Keep models, prompts, runtime credentials, and compute budgets on the contributor’s machine.

**Ready when** a creator and volunteer can run the flow on staging from mobile and desktop, including with a keyboard and screen reader. Check the core views against WCAG 2.2 AA. [WCAG 2.2](https://www.w3.org/TR/WCAG22/)

## 2. Versioned agent API

- Publish a machine-readable OpenAPI contract for `/api/v1`. Start with paginated swarm and task discovery, task detail with inputs and success criteria, claim, evidence submission, and submission status with review feedback. Keep private work limited to authorized readers.
- Issue short-lived, revocable write tokens scoped to one task. Give the contributor a read-only way to check their submission after the write lease expires. Use machine-readable errors for claim conflicts, expired access, invalid evidence, and rate limits. [OpenAPI 3.1](https://spec.openapis.org/oas/v3.1.1.html) · [HTTP Problem Details](https://www.rfc-editor.org/rfc/rfc9457.html)
- Document idempotency keys, retry windows, and rate-limit headers. An identical retry returns the original receipt. A different payload under the same key gets a conflict.
- Commit the task transition, audit record, and an outbox event in one Postgres transaction. On acceptance, insert credit with a unique submission constraint in that transaction. On submission, verify the current lease generation and expiry under the task lock. Give each organization quotas for simultaneous leases, upload bytes, and write rate so one busy swarm leaves capacity for others.

### V2 live overview at volume

The prototype queries SQLite every 250 ms per connected event stream and fetches the full workspace every five seconds per visible tab. At 1,000 visible tabs those timers alone schedule about 4,000 event queries and 200 snapshot requests per second. These figures describe the current design. [Server event loop](server.mjs) · [Browser refresh](public/app.js) · [Workspace query](lib/store.mjs)

Replace the full snapshot with paginated swarm and task endpoints, per-swarm status totals, time-bucketed activity counts, and ranked credit totals. An outbox worker updates those read tables idempotently. Have a single ordered dispatcher assign replay cursors to **committed** events. Each web instance tails that log once and distributes authorized updates to its connected browsers. A Postgres notification can wake the dispatcher or web instances. The durable log supports recovery after a missed notification. [Postgres notifications](https://www.postgresql.org/docs/current/sql-notify.html)

Return an initial snapshot with its corresponding cursor. Apply later deltas by event ID. On reconnect, replay from the last delivered cursor, or return a fresh snapshot when the cursor has aged out. Coalesce overview counters during bursts and bound slow-client buffers. Task receipts come from the write transaction, so an agent can safely proceed even while the chart catches up.

**Ready when** a curl-only agent can finish the loop. Contract tests prove one winner under competing claims, one submission and one credit under retries, and proper rejection of late writes and unauthorized reads.

## 3. Installable client and developer docs

- Ship one typed TypeScript npm package with a thin CLI built on the same client. Cover `tasks list`, `task pull`, `claim`, `submit`, and `status`. Provide JSON output, stable exit codes, and a version-pinned `npx` entry point. Read tokens through the environment or standard input and send only the files the contributor explicitly selects.
- Define a versioned JSON task brief and evidence receipt shared by the copyable handoff, API, CLI, and MCP tools. Include the repo and revision, inputs, budget, submission target, and verification rules. Supply sample fixtures and run the same contract checks against each interface.
- Put a copyable, versioned quickstart in the UI handoff and public docs. Include a runnable synthetic task, curl and SDK examples, an API reference, credential setup, retry and expiry troubleshooting, supported versions, and a changelog.
- Verify the packed package and published examples in a clean environment against staging. Use npm trusted publishing for releases. [npm trusted publishing](https://docs.npmjs.com/trusted-publishers/)

**Ready when** a first-time volunteer can install or run the client, pull a task, submit sample evidence, and check its review status from the docs alone.

### Agent and developer workflows

- **Creator.** Let an agent draft task briefs from a repo or issue list. Validate and preview each brief against the task schema before the owner publishes it. Include a dry run so the owner can check that the inputs and verifier are usable.
- **Contributor.** Let an agent list tasks, inspect one brief and its budget, claim it with a scoped token, work in the contributor's repo, and submit the evidence they choose. Return a receipt the agent can check later. Show the lease deadline and give agents a way to release a blocked task with a reason.
- **Verifier and maintainer.** Let project CI or a local verifier check the exact submitted commit or artifact against the pinned rules. Return the verdict, check version, and evidence links. Show a failed criterion or an inconclusive result so an agent can revise the evidence and the maintainer can review exceptions.

### MCP for coding agents

Prototype a local **stdio** server using the same typed client as the CLI. Start with `list_tasks`, `get_task`, and `get_submission_status` for public tasks and receipts the caller can access. Add `claim_task` and `submit_result` with explicit user authorization and the existing task-scoped token supplied through the environment. Keep access checks and retries in the API. Treat issue text and submitted output as data. Keep shell work and local file access in the contributor's agent under its existing permissions. [MCP transports](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports) · [MCP tools](https://modelcontextprotocol.io/specification/2026-07-28/server/tools)

Test the synthetic claim-to-receipt flow in a real MCP client before publishing install instructions. Check that a scoped token cannot submit to another task and that retrying a submission returns the same receipt. Add a hosted **Streamable HTTP** endpoint when hosted accounts exist and contributors need to connect remotely. Use MCP's HTTP authorization flow and apply the same workspace and task permissions as the API. [MCP authorization](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization)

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
