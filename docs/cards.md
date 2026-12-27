# Cards and SelectBox controls

Import `AssetCard`, `Card`, `CardPreview`, `CardView`, `CollectionCardPreview`, `ProductCard`, `UserCard`, `SelectBox` and `SelectBoxGroup` from `@chrovelleaf`. The example uses Slint 1.19.1, winit, software rendering and application-supplied image pixels. [Public contract and locked source paths](cards-contract.md) · [Cargo setup](build.md)

```powershell
cargo run --locked --manifest-path examples/cards/Cargo.toml
```

## Composition

`Card` uses `title`, `description`, `footer` and `media` for the common slots. Its child slot sits beside the title by default. Set `action-width` and `action-height` and size the child to fit. `ProductCard` places the action slot in the footer and binds `thumbnail` to its overlapping product image. `UserCard` places the same image input in an Avatar. Both also accept `thumbnail-alt`. `AssetCard` accepts an `illustration` for empty or failed media. Bind `has-action` for a standalone navigation card and handle `activated`; leave it absent for a static summary or a card with its own nested controls. The application owns link routing.

`CardImage` carries `source`, `alt`, `load-state`, `request-id` and optional `aspect-ratio`. Set `preview-visible` to reserve a preview before an image arrives. Use a new `request-id` when replacing a request, and pass `loading`, `loaded`, `empty` or `failed` from the host. `CardPreview` can show fallback children on failure or display arbitrary children with `custom-content`. For a collage, set the Card's `media-tiles` or use `CollectionCardPreview` directly with its `images` model. Bind `coordinated-reveal` to the shared ImageCoordinator when a group of requests should reveal together. Detached previews derive preferred height from their width and ratio or tile geometry. When positioning a preview manually, bind its height to its preferred height.

`SelectBox` takes a label, description and native `illustration`. Its child slot can provide custom illustration content. The horizontal orientation shows the description; the vertical orientation shows the label and optional media. Standalone callers bind `selected` and receive `activated`. Inside `SelectBoxGroup`, the group maps enabled rows and selection onto each tile.

## Model-backed views

`CardView` and `SelectBoxGroup` draw a model of `CardPlacement` values. Each contains a `CardRow`, its model `index`, and its position and size. The host owns the full indexed model and unique nonempty keys. Pass the total `item-count`, `content-height` and only the placed `visible-items` from `chrovelleaf::cards::Layout::visible`. Cache the Rust layout between model or viewport geometry changes. Recompute placements when `viewport-changed` reports a new size or scroll offset. `Layout::grid` uses a common row height and supports a lazy host row source. `Layout::waterfall` accepts the host's variable-height measurements or estimates and lays out each item in the current shortest column. `Layout::options` centers equal-width tiles according to `SelectBoxOrientation`.

Adapt `CardRow` to `chrovelleaf::collection::Model` and mark skeleton rows disabled in that model. Route spatial arrows through `Layout::navigate` and ordinary input intents through `Layout::apply`. Both methods forward events to the shared controller and apply the same waterfall range rule to keyboard and pointer selection. Forward `secondary-action` directly to the nested action handler. Publish the controller's `focused-index` and use `scroll-to` with `Rect::reveal` after keyboard movement. The selected-by-key query is pure and uses `selection-revision` to refresh the visible delegates. The example binds both views, shows routing for each input intent and demonstrates a keyed reorder. Call `reconcile` after a host model edit or replacement. A host value change updates the views through the same bindings without emitting a user event.

Set `has-more` when a page can be requested and bind `loading` or `loading-more` while it is outstanding. A hit in the trailing prefetch band requests one page per row count or `load-generation`. Increment the generation to rearm the same row count. Set `custom-status` and provide children to replace the centered empty and initial loading presentation. Place an application bulk action bar beside the view if it depends on selected keys. Reserve its space when calculating the viewport.

### Measured reflow

Choose **Measured cards** in the example, then use **Switch layout**, **Resize cards** and **Load first image** to exercise the native feedback path. The first row also includes a description and footer so its natural height grows beyond its grid neighbor when the 168 px image becomes available. A waterfall preview uses the supplied image ratio. The ordinary grid image still uses Spectrum's 3:2 crop once its preview appears.

Enable `CardView.measure-items` and handle `item-measured(CardMeasurement)` in the host. Check each sample's key, index, placed width and effective size. Keep the latest sample per key and coalesce updates into a single layout pass on the next UI event-loop turn. Supply matching samples to `Layout::measured`. Pass a `Reflow` with the prior layout, a lookup from current model order to previous order by key, and the visible bottom in content coordinates. Publish the new content height and the viewport's placements. The viewport clamps its existing offset if the extent shrinks. Use the same collection controller for input and preserve its active and selected keys. [Measured contract and source paths](cards-contract.md#measured-reflow)

Constructing a measured layout visits the indexed model. A fixed-height grid can still keep geometry without scanning the row source. Both measured layouts cache their placement and use binary searches for viewport queries. The input sample carries logical lengths from the native renderer. The example uses a width and effective-size match and invalidates samples when the layout, density, input scale or media changes.

Use `Layout::measured_cached` to retain host samples and call `update_measurements` with only the changed indices while the ordered keys and geometry are stable. The measured example uses this path for batched delegate feedback. Use a full rebuild with the previous keyed geometry after a resize or reorder. [Archived workload and frame measurements](https://github.com/recelilious/chrovelleaf/blob/main/docs/performance-card-view.md)

## Reproducing the checks

Run the browser and Windows checks from this worktree. Use the main checkout's ignored directory for artifacts. Select a separate output path for each run if retaining captures. The browser fixture uses synthetic solid art, Arial, en-US, fine input, both schemes and a 1280 × 920 viewport at DPR 1. `cards-capture.mjs` checks the locked package versions and source revisions before starting an isolated headless page. Slint uses directed window events and renderer snapshots. Launches and the Windows UI Automation probe use the desktop wrapper. [Desktop test conditions](https://github.com/recelilious/chrovelleaf/blob/main/docs/desktop-tests.md)

```powershell
$local = 'E:/Dev/chrovelleaf/.project-local'
$env:CARGO_TARGET_DIR = "$local/cargo-target"
$env:SLINT_SCALE_FACTOR = '1'
node tools/generate-cards-tokens.mjs $local --check
node tools/coverage.mjs --check --s2-dir "$local/s2/package"
cargo test --locked
cargo build --locked --manifest-path examples/cards/Cargo.toml
npm ci --prefix reference
node reference/cards-capture.mjs "$local/cards/browser"
$fixture = "$env:CARGO_TARGET_DIR/debug/chrovelleaf-cards-example.exe"
& $fixture --headless-trace "$local/cards/headless"
node reference/cards-compare.mjs "$local/cards/browser" "$local/cards/headless"
& ./tools/with-desktop.ps1 -Program $fixture -ArgumentList @('--trace', "$local/cards/windows")
node reference/cards-compare.mjs "$local/cards/browser" "$local/cards/windows"
& ./tools/with-desktop.ps1 -Program pwsh -ArgumentList @('-NoProfile','-File','tools/check-cards-uia.ps1','-Fixture',$fixture)
```

Fedora WSLg uses separate Wayland-only and X11-only builds. The protocol probe checks the socket and winit/software surface before native input and pixels are captured. [Fedora provisioning and protocol conditions](https://github.com/recelilious/chrovelleaf/blob/main/docs/linux-wslg.md)

```powershell
$linux = 'E:/Dev/chrovelleaf/tools/with-linux.ps1'
$worktree = (Get-Location).Path
& $linux -Worktree $worktree -Command 'bash tools/cards-wslg.sh --build /mnt/e/Dev/chrovelleaf/.project-local/cards/wslg'
& $linux -Worktree $worktree -Desktop -Command 'bash tools/cards-wslg.sh --trace /mnt/e/Dev/chrovelleaf/.project-local/cards/wslg'
node reference/cards-compare.mjs "$local/cards/browser" "$local/cards/wslg/wayland"
node reference/cards-compare.mjs "$local/cards/browser" "$local/cards/wslg/xwayland"
```

The family generator validates the SHA-512 hashes for both pinned archives. It reads the card dimensions, preview geometry, shadow layers, layout thresholds, option geometry and typography from the component sources and Spectrum token aliases. Generated Slint and Rust files retain their upstream provenance. The shared glyph and token notices cover the checked mark and themed values. The fixture's solid art is generated locally. [Upstream lock](https://github.com/recelilious/chrovelleaf/blob/main/research/upstreams.json) · [Generated token trace](../ui/generated/cards-tokens.slint)

Use the shared verifier to audit the actual source archive and build the example against the extracted crate. For a renderer check on the packaged build, pass the example's `--headless-trace` flag with an absolute output path.

```powershell
node tools/check-consumer-package.mjs --audit
node tools/check-consumer-package.mjs --fixture cards
node tools/check-consumer-package.mjs --run --fixture cards -- --headless-trace "$local/cards/archive-headless"
node reference/cards-compare.mjs "$local/cards/browser" "$local/cards/archive-headless"
```

The shared `--audit` verifier checked an unpublished 66-file candidate assembled from Cards commit `8435322` and the pending shared modules from collections and identity. Its SHA-256 was `35139642d7ff8d2055acca0e879555a294b9e0cead9f12738ec0aff74458ab7c`. The shared `--fixture cards` verifier built the standalone application against its own extracted archive of those inputs. [Distribution inventory](../distribution-inventory.json) · [Audit procedure](distribution.md)

## Platform results

| Target | Observed result on 2 December 2026 |
| --- | --- |
| Windows, Slint MinimalSoftwareWindow | The finished directed trace and Chromium 141.0.7390.37 comparison passed in both color schemes at 1280 × 920 and scale 1. The same comparison passed from a separate Cargo consumer that built against an unpublished archive containing the review branches' shared modules. The software window runs inside the fixture and uses no desktop focus, OS input, or accessibility bridge. |
| Windows, winit/software | The directed trace and comparison passed in both schemes. UI Automation exposed both named lists, selectable items and the disabled `Berth` item. The selected `Amber` card had an independent `Card details` button and a checkbox whose Toggle action cleared selection. The SelectBox option had a SelectionItem pattern and a single semantic node. |
| WSLg Wayland, Fedora 44 | The frameless winit/software fixture connected to the projected Wayland socket, configured a top-level and committed a 1280 × 920 shared-memory frame. Both themes passed the directed trace and Chromium comparison. The original decorated binary committed a frame and received a frame callback before the display connection failed with `Broken pipe`. Window decoration is an application choice. |
| WSLg XWayland, Fedora 44 | The X11-only winit/software fixture connected to the projected X11 socket. The X server advertised `XWAYLAND`, and the fixture PID owned a mapped window. Both themes passed the directed trace and Chromium comparison with the default decorations. |
| Isolated Weston 15.0.1/Pixman, Fedora 44 | The earlier Wayland build configured its top-level, committed a shared-memory buffer and received a frame callback. This established the startup path before the final WSLg runs. |
| macOS, physical Linux Wayland and physical Linux X11 | Untested. |

The software comparison checked the five preview heights (160, 240, 48, 80 and 241.33 px), product thumbnail and avatar sizes (40 and 64 px), and the 170 × 170 vertical and 368 × 84 horizontal option boxes. CardView widths matched at 280 and 180 px in the 620 and 384 px viewports. The per-channel pixel tolerance was two levels for solid media, idle/hover/pressed/disabled option surfaces, selection strokes and focus rings. The matched input trace checked keyboard entry, disabled skips, search, single and multiple selection, nested and primary action ordering, Shift range, keyed reorder, resize and highlight double click. For a recycled browser row the comparison uses the emitted selected key set and records the current DOM selection separately. The native fixture also checked constant load/failure preview height, collage count changes, lazy load deduplication and rearming, and scrolling to the last waterfall item.

The four-card waterfall regression matched the coordinates, horizontal focus destinations, Shift+Down selection and Shift+Up contraction in Windows winit/software and the Windows headless software window against Chromium in both themes. The WSLg results above cover the earlier full-card fixture, including waterfall placement and End navigation. [Waterfall contract](cards-contract.md#cardview)

### Measured reflow comparison

Use a light en-US fixture at DPR 1 with a 360 px CardView viewport. The Chromium capture records real CardView wrappers for both layouts, before/after images, keyed rectangles and keyboard focus. The Rust replay compares placement against Chromium with the measured browser heights supplied to both layouts. The rendered Slint trace runs the same sequence with native preview and text measurements and includes a baseline from the earlier uniform grid and fresh waterfall. The baseline's waterfall uses the example's aspect-ratio estimate plus 60 px for metadata. Native and browser title wrapping can cross a width threshold at different steps. The replay holds these text measurements constant when comparing layout geometry.

```powershell
$capture = "$local/cardview-measured-reflow"
$env:SLINT_SCALE_FACTOR = '1'
node reference/cards-capture.mjs "$capture/browser" --reflow
& $fixture --reflow-layout "$capture/browser/cards-reflow-browser.json" "$capture/layout.json"
& $fixture --headless-reflow "$capture/headless"
node reference/cards-reflow-compare.mjs "$capture/browser" "$capture/layout.json" "$capture/headless"
& ./tools/with-desktop.ps1 -Program $fixture -ArgumentList @('--reflow-trace', "$capture/windows")
node reference/cards-reflow-compare.mjs "$capture/browser" "$capture/layout.json" "$capture/windows"
node tools/check-consumer-package.mjs --audit --save-archive "$capture/archive"
node tools/check-consumer-package.mjs --archive "$capture/archive/chrovelleaf-0.1.0-beta.2.crate" --run --fixture cards -- --headless-reflow "$capture/archive-run"
node reference/cards-reflow-compare.mjs "$capture/browser" "$capture/layout.json" "$capture/archive-run"
```

In Chromium the late 108 px image growth shifts grid `c` from y=248 to y=274, then the three-column keyboard step moves focus from `c` to `f`. Waterfall shifts same-column `c` from y=166 to y=274 while keeping `d` at y=248. After resizing to three columns, Down from `c` moves to `d`. Both traces keep a scroll offset of 88 px through the late image and keep `a` selected.

The Rust replay matches 41 of 41 grid rectangles and 51 of 51 waterfall rectangles within 0.01 logical px. The earlier uniform grid and estimated waterfall match zero of those complete rectangles. On Windows, both the minimal software window and winit/software surface push grid `c` from y=271.67 to 306.67 and same-column waterfall `c` from y=148.00 to 481.20 after the image loads. The original grid holds `c` at y=270 and the fresh waterfall moves `c` to the other column. Both measured native layouts keep the active and selected keys and retain the 88 px scroll offset. The winit trace uses directed input under the desktop mutex.

For the separate Fedora WSLg protocol fixtures, compile through the build queue and take the desktop mutex only for the live trace.

```powershell
& $linux -Worktree $worktree -BuildOnly -Command 'export PATH="$HOME/.cargo/bin:$PATH" CARGO_TARGET_DIR="$HOME/.cache/chrovelleaf/cardview-measured-reflow" CARGO_INCREMENTAL=0; bash tools/cards-wslg.sh --build /mnt/e/Dev/chrovelleaf/.project-local/cardview-measured-reflow/wslg'
& $linux -Worktree $worktree -Desktop -Command 'export CARGO_TARGET_DIR="$HOME/.cache/chrovelleaf/cardview-measured-reflow"; bash tools/cards-wslg.sh --reflow /mnt/e/Dev/chrovelleaf/.project-local/cardview-measured-reflow/wslg'
node reference/cards-reflow-compare.mjs "$capture/browser" "$capture/layout.json" "$capture/wslg/wayland"
node reference/cards-reflow-compare.mjs "$capture/browser" "$capture/layout.json" "$capture/wslg/xwayland"
```

On 3 December 2026, Fedora 44 WSLg passed the measured trace in both winit/software builds. The frameless Wayland probe configured an `xdg_toplevel` and committed a `wl_shm` buffer. The decorated XWayland probe connected through the X11 socket and mapped the fixture's window. Both reproduced the native Windows rectangles, kept 88 px of scroll and retained selection and focus through the late image. The Fedora guest reported a one-minute load average of 2.20 and resolved Arial to `arial.ttf` before launch. The Windows host reported 59% CPU load before its directed trace. macOS, physical Linux displays and OS accessibility during measured reflow remain untested.

## Known differences

- The fixed-layout compatibility fixture still records the explicit estimates. In both themes its wide and narrow browser grid row heights were 264 and 185 px, and native square estimates were 280 and 180 px. The first two browser waterfall rows were 77 and 56 px and the native example estimates were 190.67 and 274.67 px. The opt-in measured trace compares the reflow of realized cards separately. Browser and native can still estimate different content extents beyond the realized band.
- The native view uses one keyboard focus scope for the collection and native focusable child buttons. Accessibility exposes List and ListItem plus the card's selection checkbox and independent child button. Slint 1.19.1 lacks the browser's GridList row/cell and ListBox option roles. A standalone card navigation action is a Button and the shared press primitive also accepts Space. A disabled skeleton card can leave a named disabled group or item in the native tree.
- The native layout supports a fixed action slot and an application-owned bulk action bar. React render callbacks, arbitrary collection row delegates, embedded drag/drop and link navigation are outside the model-backed API. Text clamp, line wrapping and shadows can differ by renderer and font. Pixel checks sample solid media, tile surfaces, selection strokes and focus rings.
- The example uses the [shared typeahead matcher](collections.md#typeahead) with the default US English locale. Applications can override `Model::search_locale` or supply their own indexed `Model::search`. CardView's page keys use an estimated count derived from the viewport. Focus routing through the OS, touch drag, forced colors and full press interruption timing remain unverified for this family. Windows covered UI Automation. WSLg accessibility remains untested.
- The browser applies the 150 ms option press transform under Chromium's reduced-motion setting. Native reduced motion takes the new endpoint immediately. The reference uses image coordination and measured CSS content heights. The native image input takes request state and aspect ratio from the application.
