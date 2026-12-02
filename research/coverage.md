# S2 coverage matrix

`coverage.json` maps each `component-or-part` entry in `exports.json` to an upstream source review. The generator records every public import listed in that inventory, including subpath-only entries. Controls, named parts and public helpers each have their own record. Type declarations, contexts, hooks, style entry points, icons and illustrations remain in the broader research scope.

Each record contains the source declaration, reviewed variant options and sizes, local states and interactions, relevant dependencies, theme observations and separate native verification cells. Options include literal values when the inspected declaration exposes them and retain the complete source type for aliases or open-ended values. `documentedDefault` comes from upstream API comments. An inherited size points to the source that provides the sizing context.

Source references use one-based line numbers and package-relative paths in the locked S2 source. A property anchor uses `Type.property`. An import reference points to its re-export statement. The upstream lock identifies the package archive and immutable repository revision.

`inheritedBehavior` describes specific unresolved behavior at the React Aria and React Stately boundaries. A module entry includes the version declared by S2 and the S2 import that establishes the delegation. An entry with `record` points to a public S2 dependency that supplies part of the behavior. An empty list records no gap identified in that review. Use the listed dependencies and source when preparing a detailed family contract.

`verification` tracks Windows and macOS winit, WSLg Wayland and XWayland, and native Linux Wayland and X11. All cells start `untested`. Use the strongest supported status from `compiled`, `launched`, `behavior-tested` and `compared`, with references to the corresponding verification records. Add evidence to the corresponding entry in `coverage-sources.mjs` and regenerate the matrix.

## Regenerate and validate

From the repository root, fetch the locked upstream archives before regenerating. The fetcher checks archive integrity.

```sh
node tools/fetch-upstreams.mjs
node tools/inventory.mjs
node tools/coverage.mjs
node tools/coverage.mjs --check
node --test tools/coverage.test.mjs
```

In a separate worktree using an existing verified S2 package, pass `--s2-dir <path>` to the generator and set `CHROVELLEAF_S2_DIR` to the same package path for the tests. The generator checks the package name, version and commit against the lock and fails on missing or duplicate inventory entries, missing source anchors and drift in check mode.
