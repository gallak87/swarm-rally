# Operate the public swarm hub

The public feed shows the three issues in the [Swarm Rally demo repository](https://github.com/gallak87/swarm-rally-demo/issues). GitHub is where volunteers claim tasks and submit evidence, and where the maintainer records decisions. The app repo contains the feed and the GitHub Pages workflow.

## Maintain the demo

1. Give each issue a small deliverable, a time budget, and an explicit check. Keep the related brief in [public/pilot.js](../public/pilot.js) aligned with it. Record the full public baseline commit and keep stable task IDs for previously shared links.
2. Confirm a volunteer's claim in the issue before they start. Ask for the evidence specified in the brief, run the check, and record your decision on the same issue. Close the issue when the work is complete.
3. Run `RALLY_SYNC_GITHUB=1 node scripts/build-preview.mjs` to verify the feed and links locally. Update the Pages snapshot by deploying from `main`.

Pages fetches the public demo issues when it builds. The status card shows the last successful check, and visitors can refresh it directly. A local preview build is offline unless you set `RALLY_SYNC_GITHUB=1`. An issue's **Open** or **Closed** state comes from GitHub. Confirm claim availability and review decisions in the issue itself.

## Give credit for an accepted result

Check the public source issue or PR for the acceptance decision. Add a result entry in [public/pilot.js](../public/pilot.js) with a stable ID, task ID, contributor handle, checker, finding, and evidence link. The catalog build validates links and references before Pages deployment. Each published result has a shareable URL.

## Run the first cohort

Start with the demo repo to see whether five volunteers with coding agents can choose and finish a task. Then invite two or three owners with existing backlogs to test the workflow in their own repos. Each owner handles their own claims and evidence. In one week, record how people picked a task, how many submitted unaided, what creators used, whether a creator posted again, and how much operator time each active swarm took. [Pilot criteria](../ROADMAP.md#validate-the-contribution-loop)
