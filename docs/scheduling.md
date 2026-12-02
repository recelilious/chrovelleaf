# Scheduling and recovery

The root chat owns the public API, integration branch and review. Look up each issue, its prerequisites, owner, acceptance condition and resume point in `project/schedule.json`. The [implementation board](https://github.com/users/recelilious/projects/1/views/1) displays issue status. Package and platform evidence live with the code so a closed issue remains auditable.

Each active leaf works in its own checkout on `codex/<alias>`. A leaf pushes a PR linked to its issue. The root reproduces the checks locally, reviews the diff and updates the matrix on merge. An issue may have an independent foundation stage before full platform verification. Only evidence-backed platform cells advance. The coordinator serializes tests that take over desktop input. Browser tests targeting a private browser context and non-interactive window smoke tests can run independently.

The host resolves aliases in the main checkout's ignored `.project-local/chat-map.json`. On recovery inspect local checkpoints, open PRs, branch heads and the real account gate before dispatching. Limit readings and native notification history stay local. A threshold pause is project-wide and cooperative. Each owner saves its exact branch, changed files, last passing command and next action at the next safe boundary. Use local non-model quota checks during the pause.

Root review includes package contents, behavior and rendering against the pinned reference, runtime dependency licensing, per-platform execution evidence and performance measurements. The maintainer retains publication authority. Release readiness and registry publication are separate events.
