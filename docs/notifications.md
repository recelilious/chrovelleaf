# Native notifications

Import `InlineAlert` and `ToastContainer` from `@chrovelleaf`. The [contract](notifications-contract.md) records defaults, upstream paths and queue transitions. The [external example](https://github.com/recelilious/chrovelleaf/tree/main/examples/notifications) imports only through the public library entry and sets up the window, timer, model and callbacks.

## Running the example

```powershell
$env:SLINT_BACKEND = 'winit-software'
cargo run --locked --manifest-path examples/notifications/Cargo.toml
```

Use F6 to enter or leave the notification region. Post an actionable toast and try Undo with a mouse, Enter or Space. Post several messages to see the most recent toast first. Show all exposes the older messages. Escape or a click on the scrim collapses the list. Clear all empties the queue at once. The fixture returns focus to Post timed when the notification region requests restoration.

The application supplies `ToastContainer.entries` as a newest-first model and handles `action(key)`, `dismiss(key, reason)`, `clear-all()` and `restore-focus()`. Give each entry a fresh, nonempty key and apply dismiss/clear requests synchronously to the bound model. Bind the container to fill the application layer, above the rest of the application. Hosts can disable their underlying focusable controls while `expanded` is true and wire F6 to `focus-region()`. Bind localization for the region and button captions and for the severity label when needed.

Rust applications can use `chrovelleaf::notifications::ToastQueue`. Call `advance` with elapsed monotonic time and the container's expanded/hover/focus flags, then handle returned timeout dismissals. Schedule a single timer for `next_deadline` if one exists. Repeat when context changes or the queue mutates. The queue also supports programmatic dismissal and can be used without a Slint runtime dependency.

## Geometry and artwork provenance

Regenerate with `node tools/generate-notification-tokens.mjs <upstreams-directory>` after fetching the locked archives. Add `--check` before the directory to compare the generated file byte for byte. The check verifies archive integrity, compiled light/dark styles, the corresponding stable palette samples, the live S2 size formulas and exact workflow glyph blobs.

InfoCircle, CheckmarkCircle, AlertDiamond and ChevronDown are the four 20-unit Spectrum 2 workflow SVGs used by the pinned implementation. The generator verifies that each file at the S2 pin is byte-identical to the Adobe workflow source at revision `37db6450fdc3fa8bb45b27cf6541e5e51dd946f8` before emitting Slint path commands. AlertTriangle and Cross reuse the project-wide traced artwork. The workflow files use Apache-2.0. The package includes the [workflow icon license](../ui/generated/licenses/spectrum-workflow-icons.LICENSE). [Artwork pins](https://github.com/recelilious/chrovelleaf/blob/main/research/notifications-artwork.json) · [Workflow license](https://github.com/adobe/spectrum-css-workflow-icons/blob/37db6450fdc3fa8bb45b27cf6541e5e51dd946f8/LICENSE)

## Comparison commands

```powershell
cargo test --locked
node tools/check-consumer-package.mjs --notifications
node reference/notifications.mjs
```

With `SLINT_BACKEND=winit-software`, run the example executable with `--capture DIRECTORY` to write snapshots of both schemes and with `--exercise` to dispatch pointer and key events to its own window. Run desktop-dependent operations through `tools/with-desktop.ps1`. After producing the browser and winit captures, run `node reference/notifications-comparison.mjs BROWSER_DIRECTORY NATIVE_DIRECTORY`. The comparison asserts flat fill colors, InlineAlert borders and toast size sample points and records full-control mean absolute error.

Slint's current accessible role set maps InlineAlert to a live group and toasts to named groups associated with a named region. The host can configure assertive or polite toast liveness. The software renderer uses a single drop shadow and two-dimensional background layers for the collapsed stack. Native motion runs on live elements. Headless Chromium's View Transitions interpolate snapshots of the whole stack, including individual controls. Text uses native line metrics with Arial in the fixtures. See the final observation table for measured differences.
