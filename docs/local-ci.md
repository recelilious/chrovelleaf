# Local continuous integration

Install Rust, Node 24 and tar. On Windows, provision the pinned browser and fixture dependencies once as described in [the reference guide](reference.md). The suite covers upstream integrity, token generation, the distribution archive and the Windows reference profile. Set CARGO_TARGET_DIR to reuse a local build cache. Run the [Fedora protocol checks](linux-wslg.md) inside the WSLg session.

Run `node tools/local-ci.mjs` from the repository root with Node 24 and tar installed. The selected checks are listed in `project/local-ci.json`. The scope check verifies the npm archives, reproduces the export inventory from a fresh temporary extraction and checks task dependency integrity. The first run downloads locked archives into the ignored project-local directory. Subsequent runs reuse them.

For a reviewed, pushed commit run `node tools/local-ci.mjs --report`. Windows publishes the `local/verification` commit status and Linux publishes `local/verification/linux`. The command checks for a clean checkout before and after execution and records per-check outcomes under the primary checkout's `.project-local/ci` directory. A paused project gate stops execution before each check. Each platform builds its own packaged transfer consumer and exercises the contracts for its optional drag source or drop target.

Before merging, run the checks of each affected package from the PR head and again on the integration head. Include the commit, target, renderer, command and result in the review record. The local validation scripts are the CI entry points. The public repository accepts external contributions, so execution on this workstation is initiated by its local coordinator after reviewing the source.
