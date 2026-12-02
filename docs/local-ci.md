# Local continuous integration

Run `node tools/check-scope.mjs` from the root with Node 24 and tar installed. It verifies the npm archives, reproduces the export inventory and checks task dependency integrity. The first run downloads locked archives into the ignored project-local directory. Subsequent runs reuse them.

Before merging, run the checks of each affected package from the PR head and again on the integration head. Include the commit, target, renderer, command and result in the review record. The local validation scripts are the CI entry points. The public repository accepts external contributions, so execution on this workstation is initiated by its local coordinator after reviewing the source.
