# Documentation site

GitHub Pages serves the static site built locally from this directory. Adobe React Spectrum 2 powers the documentation UI and the behavior examples. The site documents the most recent published Chrovelleaf release recorded in `project/schedule.json`. The native library has no dependency on this site.

## Publishing contract

- Generate import names, family membership, examples, source links and platform evidence from the pinned release. Keep the tutorial code identical to the verified lessons under `docs/wiki`. Keep previously published Wiki URLs reachable.
- Label browser demonstrations as Adobe React Spectrum behavior references. Identify the native screenshot and recording by revision and renderer. A visitor can read the tutorials, browse all families and follow the source links without JavaScript.
- Verify navigation, keyboard access, search, theme, code copying, demos and small screens under the repository subpath. Do not publish development files, account information, node_modules or the source checkout.
- Build and test on the local host. Deploy only the reviewed output with a `.nojekyll` marker to the root of the separate `gh-pages` branch. No hosted build of the library or site is required.

## Build and check

Use Node 24, npm, Git and tar. A full checkout must contain the frozen source revision of the selected publication. Run these commands at the repository root after checking the project gate.

```sh
npm ci --prefix website
npm ci --prefix reference
npm --prefix reference exec -- playwright install chromium
npm --prefix website run build
npm --prefix website test
```

The build replaces `website/dist/`. It reads a temporary Git archive, checks the expected exports and extracts public declarations and short examples. Longer examples link to their source. The browser loads the search index locally. It sends no queries to a server.

The tests serve the output on loopback under `/chrovelleaf/`, check internal links and anchors, compare rendered code with both lessons and run Chromium with and without JavaScript. The copy test substitutes an in-memory clipboard. Use a local static server rooted at `website/dist/` for manual visual checks.

Run `node --test website/test-publication.mjs` for release selection and stale asset regressions. Run `node website/test.mjs --static-only` after a build to check rendered release links and anchors without starting Chromium.

### Preview the 0.1.1 candidate

Once `project/schedule.json` records a frozen, unpublished `release011.candidate`, use a new output directory under `.project-local`. Run these commands from the repository root after checking the project gate.

```sh
node website/preview.mjs .project-local/site-011
node website/test.mjs --preview .project-local/site-011 --static-only
```

The preview renders the complete site with the candidate source, local archive filenames and checksums, and the future exact crates.io dependency. Check both `guides/first-window/index.html` and `agents/chrovelleaf.md`. The preview carries a no-index notice and uses the verified local archive while publication is pending. Normal builds keep using the published release and `website/dist/`. After the real publication records `registryUpload: true`, normal builds use the registry pin and link the matching GitHub archive and extended bundle. Update the public Wiki and release notes as part of that publication.

## Site architecture

`site.jsx` wraps all routes in the [pinned S2 Provider](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/Provider.tsx). The local build renders React to HTML and hydrates that same tree in the browser. Links, article text, code and semantic API tables remain readable with JavaScript disabled.

Each HTML page embeds its complete startup data and uses content hashes in the script and stylesheet URLs. Older cached HTML may still request `assets/search.js` and the unversioned files. Current pages work with that request blocked. Only a successful mount enables interactive controls. If startup data is incomplete or React encounters a fatal error, the site retains the readable document. The browser tests replay these failure cases in dark mode.

The header follows Adobe's [Header](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/dev/s2-docs/src/Header.tsx), [HeaderLink](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/dev/s2-docs/src/Link.tsx) and [search trigger](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/dev/s2-docs/src/SearchMenuTrigger.tsx). The brand links home. React Aria links use the S2 focus ring, interactive gray surface, `pressScale` and the default 150 ms transition. The theme icons rotate and fade over 200 ms. Reduced motion disables the header transitions and press transform. The search dialog and mobile menu use their S2 overlay behavior.

The document applies the saved color scheme before loading CSS, defaulting to the system preference. Static content inherits the same scheme as the hydrated site. The Provider router in `navigation.jsx` keeps the header mounted and replaces the content when the next document is ready. There is no page-wide animation. A stale or incomplete destination falls back to ordinary navigation. `test-navigation.mjs` samples the surfaces with a delayed script, a light system and a saved dark preference. It covers keyboard activation, back and forward scrolling, anchors, interrupted requests and reduced motion.

| Area | Source | Spectrum 2 components and checks |
| --- | --- | --- |
| Navigation and search | `chrome.jsx`, `search.jsx` | React Aria modal and grid, S2 SearchField, Autocomplete, TagGroup and Menu. Check typing, slash, Ctrl/Cmd+K, focus return, Escape and touch navigation. |
| Overview | `home.jsx` | Badge, LinkButton, SegmentedControl, ColorSwatchPicker and Slider. Change shape, hue and opacity with pointer and keyboard. |
| Directory and guides | `site.jsx`, `doc-nav.jsx` | SideNav, Picker, Heading, SearchField and Divider. Expand two families, follow nested routes, use history and jump to headings. |
| Article and agent tasks | `article.jsx`, `page-markdown.mjs` | ActionButton, Tooltip, LinkButton, semantic tables and LabeledValue. Edit demo parameters, copy a snippet, open Markdown and replay the recording. |

### Source comparisons

Chrovelleaf uses a fluid desktop layout on wide displays. The sidebar and contents remain at the edges, and examples, code and tables fill the available reading panel. The 80ch limit applies to long paragraphs and lists. This differs from the fixed desktop and article width limits in the pinned Adobe layout.

Use the [pinned Adobe documentation source](https://github.com/adobe/react-spectrum/tree/064154814f6de5cd96968947b982431f8e6ff605/packages/dev/s2-docs/src) with the local S2 1.8.2 package. The tests below run as part of `npm --prefix website test`.

- `Layout.tsx`, `Nav.tsx`, `ScrollableToc.tsx`, `OptimisticToc.tsx` and `MobileHeader.tsx` define the reading panel, independent scroll areas, 32 px edge masks and mobile section picker. `test-sidebar.mjs` checks deep links, retained groups, history and reduced motion. On stable React the sidebar uses the browser View Transition API with the 200 ms curve in S2 `SideNav.module.css`. Browsers without support expand instantly.
- `SearchMenuTrigger.tsx`, `SearchMenu.tsx` and `ComponentCardView.tsx` guide the search layout. `test-search.mjs` checks a 1400 × 880 desktop and a 390 × 844 touch viewport. Filter choices reflect the local index. Cards use bundled S2 family icons in place of Adobe's site illustrations. Named transitions cover the search panel, backdrop, field and brand. The fixed panel is visible at the first snapshot, even while React Aria waits for a possible on-screen keyboard.
- `VisualExample.tsx`, `ExampleOutput.tsx`, `CodePlatter.tsx`, `CopyButton.tsx` and `Table.tsx` guide the example layout, copy feedback and reference tables. `test-article.mjs` checks dark mode, keyboard input, reset, 320 px layout and a script-free table. Button, Switch and Divider offer live parameter controls and React code. Each Slint import is separate. The other demos use fixed configurations.
- `typography.tsx` and `MarkdownMenu.tsx` guide heading links and the copy action. Each guide and component has a local `page.md` generated from its article source. The menu offers viewing, downloading and opening the agent guide. Copying sends no content to an AI service.

`styles.mjs` invokes the installed `@react-spectrum/s2/style` compiler at build time. It emits type, color, spacing and surface classes used by the server and browser. Local CSS positions the layout, formats highlighted code and draws the original brand presentation. Reserve component visuals and interaction behavior for the upstream package. Test changes at phone and desktop widths, in both color schemes and with touch input.

## Web behavior references

The examples in `demos/` use [Adobe React Spectrum 2 at the pinned commit](https://github.com/adobe/react-spectrum/tree/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2). Public subpath imports identify the corresponding component sources under `src/`. The default export in each example file maps Slint import names to functions. A composed example shows related parts together. When adding an import, keep this mapping explicit and verify its parent and child interactions.

The local esbuild step in `browser.mjs` uses the reference lockfile and checks the installed revision. It omits the remote font loader, uses the site's Inter font, splits the examples by group and collects redistribution texts in `web/notices.txt`. Each example runs in a self-hosted frame with the page theme and an en-US locale. The preview has no upload endpoint. A reset replaces just that frame. Neither the site nor the JavaScript bundles belong in a Cargo archive.

Chromium loads each import at a phone viewport and checks the frame for errors, external requests and overflow. Interaction checks cover activation, switches, a slider, keyboard menus and dialogs, focus restoration, autocomplete and tabs. These results describe the documentation UI only. They do not change native validation records.

## Agent guide

`agents.mjs` generates the [agent page](https://recelilious.github.io/chrovelleaf/agents/), a complete downloadable Markdown walkthrough and `llms.txt` with absolute links to all imports. `release.mjs` selects the accepted candidate whose release is marked published and has the latest publication date in `project/schedule.json`. It uses that source revision and derives the archive names from that version. When publishing, update the verified lessons under `docs/wiki` for the selected release. The build validates the first-window links, revision, digest and exact Cargo pin against the published metadata.

## Read an audited package offline

From the repository root, install the site dependencies with `npm ci --prefix website`. Build a self-contained reader using the directory extracted from the stock archive. Choose a new output filename.

```sh
node website/offline.mjs <extracted-package> <output.html>
```

The reader starts with the two-file lesson. The 0.1.2 package includes two editor lab exercises and five native screenshots. All family API guides, linked package sources and notices remain local. The generator validates the internal destinations and reads the revision from the packaged `.cargo_vcs_info.json`. The result needs no server, scripts, external fonts or network to read. Online references are marked with an arrow.

## Deploy

Check out `gh-pages` in a separate local worktree. Compare the build with that worktree, replace only its generated files and include the hidden `.nojekyll` marker. Inspect the staged changes. Commit with the source revision in the message and push a normal fast-forward update. Never initialize a Git repository inside the disposable build directory.

GitHub Pages serves the root of `gh-pages`. Check the deployment commit with `gh api repos/recelilious/chrovelleaf/pages/builds/latest`. Verify the [home page](https://recelilious.github.io/chrovelleaf/), a nested tutorial, example media and a component page against the local output before marking the task complete.

## Credits

Original Chrovelleaf illustrations, logo and project examples use the [project license](../LICENSE). The GitHub link identifies the repository host. Adobe controls, styles and icon components come from [React Spectrum 2](https://github.com/adobe/react-spectrum/tree/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2). The [web notices](https://recelilious.github.io/chrovelleaf/web/notices.txt) list the compiled icon modules and include dependency licenses. [Inter](https://github.com/rsms/inter) comes from `@fontsource-variable/inter` 5.2.8 under the SIL Open Font License 1.1. The generated site includes the font license alongside its Latin font file. Marked, parse5 and highlight.js run at build time. The [visual tour](../docs/wiki/Visual-Tour.md) identifies the native captures and their versions. See the [distribution guide](../docs/distribution.md) for the separate terms that apply to the library.
