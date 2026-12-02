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

`CardView` and `SelectBoxGroup` draw a model of `CardPlacement` values. Each contains a `CardRow`, its model `index`, and its position and size. The host owns the full indexed model and unique nonempty keys. Pass the total `item-count`, `content-height` and only the placed `visible-items` from `chrovelleaf::cards::Layout::visible`. Cache the Rust layout between model or viewport geometry changes. Recompute placements when `viewport-changed` reports a new size or scroll offset. `Layout::grid` uses a common row height and supports a lazy host row source. `Layout::waterfall` accepts the host's variable-height measurements or estimates. It places cards below the current shortest column and searches each cached column for the visible items. `Layout::options` centers equal-width tiles according to `SelectBoxOrientation`.

Adapt `CardRow` to `chrovelleaf::collection::Model` and mark skeleton rows disabled in that model. Route spatial arrows through `Layout::navigate` and ordinary input intents through `Layout::apply`. Both methods forward events to the shared controller and apply the same waterfall range rule to keyboard and pointer selection. Forward `secondary-action` directly to the nested action handler. Publish the controller's `focused-index` and use `scroll-to` with `Rect::reveal` after keyboard movement. The selected-by-key query is pure and uses `selection-revision` to refresh the visible delegates. The example binds both views, shows routing for each input intent and demonstrates a keyed reorder. Call `reconcile` after a host model edit or replacement. A host value change updates the views through the same bindings without emitting a user event.

Set `has-more` when a page can be requested and bind `loading` or `loading-more` while it is outstanding. A hit in the trailing prefetch band requests one page per row count or `load-generation`. Increment the generation to rearm the same row count. Set `custom-status` and provide children to replace the centered empty and initial loading presentation. Place an application bulk action bar beside the view if it depends on selected keys. Reserve its space when calculating the viewport.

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

## Known differences

- Grid uses the supplied uniform row height or the upstream initial square estimate. Spectrum measures each browser row after laying out its content. Waterfall accepts independent host measurements, and reassigns columns when the host rebuilds the layout. Browser WaterfallLayout retains some previously measured placements on resize. The comparator records both row heights.
- In both themes the wide and narrow browser grid row heights were 264 and 185 px, and the native square estimates were 280 and 180 px. The first two browser waterfall rows were 77 and 56 px with preview content filling the measured box. The native fixture estimated 190.67 and 274.67 px to reserve preview and metadata space from the supplied aspect ratios.
- The native view uses one keyboard focus scope for the collection and native focusable child buttons. Accessibility exposes List and ListItem plus the card's selection checkbox and independent child button. Slint 1.19.1 lacks the browser's GridList row/cell and ListBox option roles. A standalone card navigation action is a Button and the shared press primitive also accepts Space. A disabled skeleton card can leave a named disabled group or item in the native tree.
- The native layout supports a fixed action slot and an application-owned bulk action bar. React render callbacks, arbitrary collection row delegates, embedded drag/drop and link navigation are outside the model-backed API. Text clamp, line wrapping and shadows can differ by renderer and font. Pixel checks sample solid media, tile surfaces, selection strokes and focus rings.
- The example uses the shared default typeahead matcher, which lowercases Unicode. Applications can implement `Model::search` with their own locale-aware matching. CardView's page keys use an estimated count derived from the viewport. Focus routing through the OS, touch drag, forced colors and full press interruption timing remain unverified for this family. Windows covered UI Automation. WSLg accessibility remains untested.
- The browser applies the 150 ms option press transform under Chromium's reduced-motion setting. Native reduced motion takes the new endpoint immediately. The reference uses image coordination and measured CSS content heights. The native image input takes request state and aspect ratio from the application.
