# Documentation site

GitHub Pages serves the static site built locally from this directory. The public guides follow Preview 8, even when the development branch has newer APIs. The native library has no dependency on this site.

## Publishing contract

- Generate import names, family membership, examples, source links and platform evidence from the pinned release. Keep the tutorial code identical to the verified lessons under `docs/wiki`. Keep previously published Wiki URLs reachable.
- Label browser demonstrations as simulations. Identify the native screenshot and recording by revision and renderer. A visitor can read the tutorials, browse all families and follow the source links without JavaScript.
- Verify navigation, keyboard access, search, theme, code copying, demos and small screens under the repository subpath. Do not publish development files, account information, node_modules or the source checkout.
- Build and test on the local host. Deploy only the reviewed output with a `.nojekyll` marker to the root of the separate `gh-pages` branch. No hosted build of the library or site is required.

## Build and check

Use Node 24, npm, Git and tar. A full checkout must contain the [Preview 8 commit](https://github.com/recelilious/chrovelleaf/commit/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a). Run these commands at the repository root after checking the project gate.

```sh
npm ci --prefix website
npm ci --prefix reference
npm --prefix reference exec -- playwright install chromium
npm --prefix website run build
npm --prefix website test
```

The build replaces `website/dist/`. It reads a temporary Git archive, checks the expected exports and extracts public declarations and short examples. Longer examples link to their source. The browser loads the search index locally. It sends no queries to a server.

The tests serve the output on loopback under `/chrovelleaf/`, check internal links and anchors, compare rendered code with both lessons and run Chromium with and without JavaScript. The copy test substitutes an in-memory clipboard. Use a local static server rooted at `website/dist/` for manual visual checks.

## Deploy

Check out `gh-pages` in a separate local worktree. Compare the build with that worktree, replace only its generated files and include the hidden `.nojekyll` marker. Inspect the staged changes. Commit with the source revision in the message and push a normal fast-forward update. Never initialize a Git repository inside the disposable build directory.

GitHub Pages serves the root of `gh-pages`. Check the deployment commit with `gh api repos/recelilious/chrovelleaf/pages/builds/latest`. Verify the [home page](https://recelilious.github.io/chrovelleaf/), a nested tutorial, example media and a component page against the local output before marking the task complete.

## Credits

The site design, SVG illustrations, UI icons and project examples use the [project license](../LICENSE). The GitHub link identifies the repository host. [Inter](https://github.com/rsms/inter) comes from `@fontsource-variable/inter` 5.2.8 under the SIL Open Font License 1.1. The generated site includes the font license alongside its Latin font file. Marked and highlight.js run at build time. The [visual tour](../docs/wiki/Visual-Tour.md) identifies the Adobe reference sources, native captures and their versions. See the [distribution guide](../docs/distribution.md) for the separate terms that apply to the library.
