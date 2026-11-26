# Operate the public swarm hub

The [directory](https://gallak87.github.io/swarm-rally/#hub) is published by the existing GitHub Pages workflow. Project owners use their own repositories for task claims, evidence, and review.

## List a project

1. The creator opens **List a swarm** through the directory and provides a goal, owner, default repo, and three small task links. Each task should name its input or revision, expected evidence, and the check the reviewer can run.
2. Confirm the person can manage work in the listed repo. Add the approved project to the curated catalog in [public/swarm-catalog.js](../public/swarm-catalog.js). Record a full commit SHA for the default repo and each task that overrides it. Keep stable IDs for the swarm and tasks so previously shared URLs continue to work. Use the existing Swarm Rally entry in [public/pilot.js](../public/pilot.js) as an example.
3. Build locally with `node scripts/build-preview.mjs` and visit the directory and its task links. Merge the listing to main to publish through GitHub Pages. Use only public links and evidence approved for publication.
4. The creator confirms a claim on their issue, reviews the submitted evidence, and records a decision. Pause its listing in the catalog if the project loses its active owner.

Pages takes an issue-state snapshot when it builds. The workflow uses its read-only GitHub token for its own repo and public reads for other repos. A local build is offline by default. Set `RALLY_SYNC_GITHUB=1` to try public reads locally. To refresh after an issue changes, run **Deploy Swarm Rally preview** in GitHub Actions on `main`. The page shows successful snapshots with their check time and links to the source issue for the current state.

## Give credit for an accepted result

The creator opens **Record accepted work** on the swarm page. Check the public source issue or PR for the acceptance decision. Add a result entry with a stable ID, task ID, contributor handle, checker, precise finding, and evidence link. The catalog build validates links and references before Pages deployment. The accepted result has its own shareable URL.

## Run the first cohort

Invite two or three owners with existing backlogs and five volunteers with coding agents. Give volunteers the directory URL so you can see if they discover projects through the hub. Each owner handles their own claims and evidence. In one week, record how people picked a task, how many submitted unaided, what creators used, whether a creator posted again, and how much operator time each active swarm took. [Pilot criteria](../ROADMAP.md#validate-the-contribution-loop)
