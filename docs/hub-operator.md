# Operate the public swarm hub

The public feed reads issues from the [Swarm Rally demo repository](https://github.com/gallak87/swarm-rally-demo/issues). GitHub holds claims, evidence, and review decisions. Swarm Rally links participants to their GitHub work and derives both leaderboards from those records.

## Maintain the demo

1. Use **Post a task** in Swarm Rally to draft the outcome, budget, judge, acceptance check, and evidence. Preview the brief and submit the prefilled issue on GitHub. Issues posted by the repo owner and issues marked `rally:ready` appear on refresh. When editing the issue, keep the brief marker, headings, and quoted fields so the feed can read them. Keep the original curated briefs in [public/pilot.js](../public/pilot.js) aligned with their issues.
2. Confirm a volunteer’s claim in the issue before they start. An assignee shows up as **Assigned** in the feed. Ask the assignee to start their evidence comment with `Rally evidence:` on its own line. Apply `rally:in-review` when evidence is awaiting a decision. The feed links to the latest qualifying comment from an assignee.
3. Run `RALLY_SYNC_GITHUB=1 node scripts/build-preview.mjs` to verify the feed and links locally. Update the Pages snapshot by deploying from `main`.

Pages fetches the public demo issues when it builds. The status card shows the last successful check, and visitors can refresh it directly. A local preview build is offline unless you set `RALLY_SYNC_GITHUB=1`. Confirm current claims and decisions in the GitHub issue.

## Give credit for an accepted result

1. Ask the solver to post their evidence as a comment on the task issue. The comment may link to the source artifact or PR.
2. After checking it, post a comment as the demo repo owner on the same issue. Use `Rally accepted: ` followed by the full GitHub permalink to the solver’s evidence comment. Close the issue.
3. After refresh, open the task or solver profile and confirm it links to the evidence and decision. One issue can contribute one acceptance. The seeker board counts accepted work from other people and shows how many distinct solvers contributed. The solver board counts accepted contributions.

Closed issues without a qualifying decision remain **Closed**. Assignment tracks who can work on the issue. Credit follows the author of the accepted evidence comment. If they edit the evidence after acceptance, review it again and post a fresh decision.

## Run the first cohort

Start with the demo repo to see whether five volunteers with coding agents can choose and finish a task. Then invite two or three owners with existing backlogs to test the workflow in their own repos. Each owner handles their own claims and evidence. In one week, record how people picked a task, how many submitted unaided, what creators used, whether a creator posted again, and how much operator time each active swarm took. [Pilot criteria](../ROADMAP.md#validate-the-contribution-loop)
