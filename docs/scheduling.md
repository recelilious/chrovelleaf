# Scheduling and recovery

The root chat owns the public API, integration branch and review. Look up each issue, its prerequisites, owner, acceptance condition and resume point in `project/schedule.json`. The [implementation board](https://github.com/users/recelilious/projects/1/views/1) displays issue status, the owner chat alias, dependency issues, acceptance conditions and the implementing PR. Package and platform evidence live with the code so a closed issue remains auditable.

Each active leaf works in its own checkout on `codex/<alias>`. A leaf pushes a PR linked to its issue. The root reproduces the checks locally, reviews the diff and updates the matrix on merge. An issue may have an independent foundation stage before full platform verification. Only evidence-backed platform cells advance. The coordinator serializes tests that take over desktop input. Browser tests targeting a private browser context and non-interactive window smoke tests can run independently.

The host resolves aliases in the main checkout's ignored `.project-local/chat-map.json`. On recovery inspect local checkpoints, open PRs, branch heads and the real account gate before dispatching. Limit readings and native notification history stay local. A threshold pause is project-wide and cooperative. Each owner saves its exact branch, changed files, last passing command and next action at the next safe boundary. Use local non-model quota checks during the pause.

Root review includes package contents, behavior and rendering against the pinned reference, runtime dependency licensing, per-platform execution evidence and performance measurements. The maintainer retains publication authority. Release readiness and registry publication are separate events.

## Update the documentation site

The [documentation site](https://recelilious.github.io/chrovelleaf/) is the starting point for released packages. Review site changes and the shared lessons under `docs/wiki/` through a normal PR. Pin source links to the revision used in the lesson and label earlier screenshots with the version they show. Keep detailed contracts and test evidence in the main repository.

Compile changed lesson code in a separate consumer using the named archive. Follow the [site build and deployment guide](../website/README.md) to test and publish locally generated pages. Verify the deployed revision and public routes, then record the deployment in the schedule.

Keep old [Wiki links](https://github.com/recelilious/chrovelleaf/wiki) usable. When updating that mirror, pull `git@github.com:recelilious/chrovelleaf.wiki.git`, check for independent edits and copy only reviewed pages. Use extensionless links between Wiki lessons. Inspect the diff and push a normal fast-forward update.

## Sync the project board

Run `node tools/sync-board.mjs` from a checkout with an authenticated GitHub CLI. It compares the four scheduling fields on every scheduled issue with `project/schedule.json` and returns a nonzero exit code for drift. Add new issue cards to the project before running the sync.

The check also lists repository issue cards that have no task in the schedule. Add the missing task with its owner, dependencies and acceptance criteria so a coordinator can resume it from the main checkout.

The root coordinator uses `node tools/sync-board.mjs --apply` to create missing text columns and update changed values. The command writes to the owner project named in the schedule. Issue status continues to follow the Kanban workflow. Run the check again to verify convergence after an update. Chat aliases correspond to the local chat map used for recovery.
