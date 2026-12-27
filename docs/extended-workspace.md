# Extended Chrovelleaf in an existing Cargo workspace

The extended runtime uses the normal `@chrovelleaf` import and the host's `build.rs`, Slint sources, window backend, and entry point. It composes the native accessibility additions with live Popover exit routing. The source set uses the Chrovelleaf version recorded in the bundle, Slint and `slint-build` 1.19.1, and the exact patched Slint and AccessKit packages listed in the bundle manifest. The same preparation works for a standalone package and for members of a Cargo workspace.

## Release bundle contract

Use the package version from `Cargo.toml` for the version placeholders in this source guide. The bundled README fills in the exact version during assembly.

In a newly assembled bundle, `bundle.json` records the Cargo archive's commit
in `sourceRevision` and the preparation tools' commit in `toolRevision`.
The `crateVersion` field identifies the version shared by the stock archive,
extended bundle, embedded crate and prepared Chrovelleaf directory.
The guide links in the extracted README open the corresponding documentation
on GitHub at the tools' commit. You can prepare and verify a workspace offline
once you have the bundle, the pinned input archives and the application's
Cargo dependencies.

The version 1 source preparation bundle contains the exact audited Chrovelleaf `.crate`, a manifest identifying the source revision and file digests, the preparation commands, the reviewed overlay changes and the applicable notices. The Slint notices under `licenses/slint/` come from the checksum-verified compiler package and the pinned upstream Inter font license. Keep the archive SHA-256 from the release alongside the downloaded archive and check it before extraction or execution. The bundle contains source preparation code. The application needs its ordinary Rust and Slint dependencies at runtime.

Use Node.js, Git, `tar`, and the application's Cargo toolchain. The `fetch` command populates a directory with the checksum-pinned Slint and AccessKit registry archives. The application fetches its own dependencies with Cargo. `prepare` and `verify` work offline. Preparation leaves the release archive, input cache, application source and manifests untouched. It creates a source directory and `cargo-overlay.toml`. An identical prepared directory can be verified and reused. A changed input or edited prepared directory is an error. Use a new destination to prepare a different bundle.

```sh
node /path/to/bundle/tools/native-semantics/workspace.mjs fetch /path/to/overlay-inputs
node /path/to/bundle/tools/native-semantics/workspace.mjs prepare /path/to/extended /path/to/overlay-inputs
```

The application, bundle, input cache and prepared source directories can have spaces and non-ASCII characters with current preparation tools. Quote each path when invoking the commands from a shell.

**Using the published preview 7 bundle on Windows?** Extract the bundle into a directory with a plain ASCII path, such as `C:\dev\chrovelleaf\bundle`. Use its physical path and place both the input cache and prepared sources under the same ASCII parent. Check that `prepare` prints the path to an existing `cargo-overlay.toml` before connecting your application. The preview 7 tools can exit silently through a directory junction, and the Windows inbox tar can fail when an archive or destination path contains non-ASCII characters.

### Inter font notices in prepared sources

New bundles carry the full SIL Open Font License 1.1 text at `licenses/slint/OFL-1.1-RFN.txt`. `prepare` verifies the pinned license and stages it at `<extended>/vendor/i-slint-common-1.19.1/LICENSES/OFL-1.1-RFN.txt`. It also verifies the font and preserves its copyright sidecar at `sharedfontique/Inter-VariableFont.ttf.license` in that vendor package. Keep both notices when redistributing the prepared source. The standard Chrovelleaf archive uses the normal host font path and contains no copy of Inter. [Inter font scope and attribution](release-licenses.md#slint-inter-fallback-font)

For an already-published Preview 7 kit, obtain the [exact upstream OFL text](https://raw.githubusercontent.com/slint-ui/slint/5d235f5fbf237c74d18c1c6af4dd1821fe46acd0/LICENSES/OFL-1.1-RFN.txt) separately and verify SHA-256 `8eea8287e5876b539670cadb82e99f9a7afddec6f6730811be1daf25d2e9bcfd`. Keep it beside the font's copyright notice in your source distribution. If you distribute a copy of the prepared tree, add the full text under `vendor/i-slint-common-1.19.1/LICENSES/` in that distribution copy. The original prepared tree stays available for Preview 7's exact-tree verification. [Published Preview 7 checksums](https://github.com/recelilious/chrovelleaf/releases/tag/v0.1.0-preview.7)

## Connect an existing application

Point the application's Chrovelleaf build dependency at `<extended>/chrovelleaf-CHROVELLEAF_VERSION` and use the matching exact Cargo version. If Rust application code uses Chrovelleaf, point that runtime dependency at the same prepared directory and keep its chosen features. Use `default-features = false` on the build-only helper. Keep `slint` and `slint-build` pinned to `=1.19.1`. Select the applicable winit and accessibility features on `slint`. The usual `chrovelleaf::library_paths()` call continues to register the Slint library.

Pass the generated config to Cargo from the workspace root. It supplies the registry patches without writing a `[patch`] section into the application. Keep the application's own `Cargo.lock` at the workspace root. Apply the same backend, package and feature selections to resolution, verification and builds.

~~~sh
node /path/to/bundle/tools/native-semantics/workspace.mjs resolve /path/to/extended /path/to/workspace/Cargo.toml --package my-app
cargo build --offline --locked --config /path/to/extended/cargo-overlay.toml --package my-app
~~~

Use the application's member `Cargo.toml` to select it directly, or pass the workspace root manifest and `--package` with the application package name. A virtual root requires `--package`. The verifier requires Slint, winit and accessibility in the selected target's normal dependency tree. It also checks that the selected app's `slint-build` build dependency reaches the prepared compiler. Run verification with the native target and the feature flags used by that package. Resolve version conflicts, conflicting Cargo overrides or an out-of-date workspace lock before building the extended application. The standard crate can still be used with stock Slint through the normal Cargo and Slint import configuration. [Cargo package selection](https://doc.rust-lang.org/cargo/commands/cargo-tree.html#package-selection)

## Check the extended Apple desktop targets

Use `--target aarch64-apple-darwin` or `--target x86_64-apple-darwin` with the current extracted kit. Choose the application package and the same winit and accessibility features you will use for compilation. The verifier checks the selected package's normal dependency path from the prepared Slint backend through registry `accesskit_winit` 0.34.2 and registry `accesskit_macos` 0.27.2. The adapter and its prepared `accesskit_consumer` must reach the same prepared AccessKit core. The application's host `slint-build` path must also reach the prepared compiler.

~~~sh
node /path/to/bundle/tools/native-semantics/workspace.mjs resolve /path/to/extended /path/to/workspace/Cargo.toml --package my-app --target aarch64-apple-darwin
node /path/to/bundle/tools/native-semantics/workspace.mjs verify /path/to/extended /path/to/workspace/Cargo.toml --package my-app --target aarch64-apple-darwin
cargo check --locked --offline --config /path/to/extended/cargo-overlay.toml --package my-app --target aarch64-apple-darwin
~~~

Repeat with `x86_64-apple-darwin`. `resolve --offline` uses already cached dependencies. Cargo graph verification and `cargo check` provide dependency and compile-time evidence. Cross-linking may require Clang and a macOS SDK. Native acceptance requires launching the linked application on a Mac and checking native input and accessibility. The macOS release status remains unsupported. [Platform support and Apple target limits](platform-gaps.md#apple-targets) · [Rust target toolchain requirements](https://doc.rust-lang.org/rustc/platform-support/apple-darwin.html#cross-compilation-toolchains-and-c-code)

## Resolve the reviewed AccessKit versions

Cargo treats a `patch.crates-io` entry as a candidate for its declared version. A fresh lock or an existing lock with newer compatible AccessKit versions can select registry crates instead, even with Slint pinned. `resolve` initializes the application's lock with Cargo and uses registry-qualified precise updates for the reviewed AccessKit versions in the lock. It confirms the selected transport comes from crates.io and the patched adapters come from the prepared directories. It fetches the chosen target with that lock and runs the same checks as `verify`. The command preserves the application manifests and uses Cargo's conservative update rules for other dependencies. [Cargo patch selection](https://doc.rust-lang.org/cargo/reference/overriding-dependencies.html#the-patch-section) · [Precise Cargo updates](https://doc.rust-lang.org/cargo/commands/cargo-update.html)

Pass the same `--package`, `--target`, `--features` and `--no-default-features` used to check the app. The lock itself is workspace-wide and includes the active dependency branches for other platforms. Run `resolve` when adopting the kit or when an update makes the verified versions drift. For repeat checks use `verify` and keep using `--locked --offline` for builds. `resolve` can use the registry on the first run. Its `--offline` option requires the necessary registry data to be cached already.

A host dependency or Cargo override can require an incompatible version. Review Cargo's dependency chain and the verifier's package or source diagnostic. Each successful Cargo update is recorded in the workspace lock and may already be present if a later step fails. Review the lock diff before committing it. Global Cargo configuration and application files remain owned by the application.

### Existing Preview 7 downloads

The original Preview 7 kit has `fetch`, `prepare` and `verify`. Use its original files and, on Windows, the path workaround above if applicable. Once your manifest points at the prepared Chrovelleaf crate, run these commands from the app's workspace root. Use the native Rust target in place of `<target>`.

~~~sh
cargo update --workspace --config /path/to/extended/cargo-overlay.toml
cargo update --config /path/to/extended/cargo-overlay.toml -p accesskit_winit --precise 0.34.2
cargo update --config /path/to/extended/cargo-overlay.toml -p accesskit_windows --precise 0.35.2
cargo update --config /path/to/extended/cargo-overlay.toml -p accesskit_unix --precise 0.24.1
cargo update --config /path/to/extended/cargo-overlay.toml -p accesskit_ios --precise 0.2.2
cargo update --config /path/to/extended/cargo-overlay.toml -p accesskit_macos --precise 0.27.2
cargo update --config /path/to/extended/cargo-overlay.toml -p accesskit_atspi_common --precise 0.21.1
cargo update --config /path/to/extended/cargo-overlay.toml -p accesskit_consumer --precise 0.39.2
cargo update --config /path/to/extended/cargo-overlay.toml -p accesskit --precise 0.25.2
cargo fetch --locked --target <target> --config /path/to/extended/cargo-overlay.toml
node /path/to/bundle/tools/native-semantics/workspace.mjs verify /path/to/extended /path/to/workspace/Cargo.toml --package my-app
cargo build --offline --locked --config /path/to/extended/cargo-overlay.toml --package my-app
~~~

Skip a platform adapter update if its package is absent from the workspace lock. If the host has multiple versions of an adapter, qualify `-p` with the currently locked version on the Slint dependency path. In a lock containing the optional Android adapter, pin `accesskit_android` to 0.9.1 after `accesskit_winit`. Preview 7 keeps core `accesskit` at the registry source. The newer kit also checks that its own prepared core is selected.

## Windows runtime behavior

On Windows, the prepared Winit backend gives pending redraws a chance to run between application callbacks and budgets bulk UI Automation toggle delivery on the window thread. The native paint path continues to handle native damage, and the application continues to choose its renderer. Prepared builds using Skia reuse common solid-color shaders on Windows. The normal widget import, host-selected motion settings and native provider queries remain in use. [Native semantics and scheduling](native-semantics.md#windows-event-scheduling)

## NumberField outside focus

The prepared NumberField observes an accepted focus move elsewhere in its native window. A plain sibling can receive programmatic focus and clear the NumberField's retained outline and border without input. For a sibling `FocusScope`, the observer runs before any synchronous focus callback redirects or clears that focus. Stock consumers keep the same import and can use the existing `clear-retained-focus-paint()` call when the host knows focus has moved. [NumberField focus states and reproduction](numbers-verification.md#stepper-to-editor-transfer-and-disable)

When the focused editor is disabled, the prepared runtime also remembers the NumberField's position for the next Tab or Shift+Tab. The editor loses actual focus immediately. This per-window position is independent of accessibility focus and the retained outline, and an accepted focus move supersedes it. The current stock runtime starts from the window boundary when no item owns focus. [Sequential navigation verification](numbers-verification.md#sequential-navigation-after-disabling-the-editor)

In the prepared app, a blank mouse press can hide the retained outline of an already-unfocused NumberField. An unmodified keyboard action can restore it while focus remains outside the field. The retained border and the actual focus owner are independent of these outline updates. [Blank pointer verification](numbers-verification.md#blank-pointer-input-after-numberfield-editor-blur)

The optional `numeric-window-input` runtime feature supplies the window modality and repeat state consumed by the same NumberField in an application-owned winit event handler. Enable it on the application's runtime Chrovelleaf dependency at the prepared path. [Downstream NumberField integration](numbers-contract.md#winit-integration-in-a-downstream-application)

## Focus after an unhandled mouse press

An application built with this extended runtime can opt into clearing focus
when no target accepts a primary mouse press. Call this once on each window
that should follow this policy.

```rust
use slint::ComponentHandle;
app.window().set_clear_focus_on_unhandled_primary_press(true);
```

The setting starts disabled and applies to the entire window. For example,
clicking blank space beyond a closing Disclosure can clear the body's focus.
If a neighboring editor accepts the press, it keeps focus and receives the
next keystroke. Touch input, popup routing, grabs and delayed presses keep
their existing behavior. Pass `false` to restore the default. Omit this call
when building against stock Slint 1.19.1.

## Redistribution records

Chrovelleaf is an independent implementation of Adobe Spectrum 2. We compare
control behavior with [React Spectrum](https://github.com/adobe/react-spectrum),
generate theme values from [Spectrum Design Data](https://github.com/adobe/spectrum-design-data)
and use six icons from [Spectrum CSS Workflow Icons](https://github.com/adobe/spectrum-css-workflow-icons).
See the [source credits and license inventory](distribution.md#cargo-source-package)
for the files and notices that accompany the library.

The current source kit uses ten pinned registry inputs, or eleven when Divider software placement is also selected. These include the core `accesskit` archive and its four patched companion crates. Preparation retains the Apache, MIT and Chromium-derived notices in those five directories. The real-bundle workspace test checks each notice against its pinned bytes. The Linux runtime graph uses the prepared `accesskit_unix` transport for ListView AT-SPI table and cell queries. The kit reuses the existing clipped-node state for realized ListView rows at the viewport edges. [ListView table query verification](collections.md#table-interface-comparison) · [Offscreen ActionBar fixture](action-bar-offscreen.md)

Keep the exact release bundle and its digest, the workspace lock and build configuration, the input archive identities, the prepared source and modification notices, and the license texts applicable to the resulting application. Select the upstream Slint license that covers the distribution and supply any corresponding source and attribution it requires. The bundle's reviewed deltas and pinned inputs reconstruct the modified dependencies. Retain the application's own source and build instructions with any corresponding-source distribution. [Cargo patch behavior](https://doc.rust-lang.org/cargo/reference/overriding-dependencies.html#the-patch-section)

## Opt-in Divider software placement

To prepare fractional Divider placement alongside extended accessibility, assemble a separate source bundle with `node tools/native-semantics/bundle.mjs ARCHIVED_CRATE chrovelleaf-extended-CHROVELLEAF_VERSION-v1.tar.gz --divider-placement`. Its manifest selects the extra software renderer input. The same `fetch`, `prepare` and `verify` commands reconstruct and verify the selected tree. The development fixture accepts the same flag in `tools/native-semantics/prepare.mjs extended`. Use a fresh output directory for the optional profile.

The optional bundle adds the official `i-slint-renderer-software` 1.19.1 archive from Slint revision `5d235f5fbf237c74d18c1c6af4dd1821fe46acd0`, SHA-256 `5ec483856c0dc16a6ad3d9048162231db2e018a389625967ce975ad8025d9b33`. Its reviewed patch touches the compiler's native paint-item declaration, the core paint item and interface, the software renderer and the extracted Divider widget. Preparation retains upstream license files and adds modification notices. Distributors using Slint's GPL-3.0-only option include the corresponding pinned sources, patches and build instructions. Review the applicable terms before choosing either of Slint's other license options for modified sources. [Pinned Slint licenses](https://github.com/slint-ui/slint/blob/5d235f5fbf237c74d18c1c6af4dd1821fe46acd0/LICENSE.md) · [Divider verification](divider.md#straight-body-placement).

Applications still select their own renderer. Builds selecting a different renderer use its existing rounded-rectangle draw behavior. The separator semantics remain available through the existing extended accessibility path. Use software rendering to opt into the geometry correction.

## Opt-in software rendering and Windows presentation

For an application that paints many small rounded elements, build a fresh kit with `node tools/native-semantics/bundle.mjs ARCHIVED_CRATE chrovelleaf-extended-CHROVELLEAF_VERSION-v1.tar.gz --fast-rendering`. Look for `"fastRendering": true` in the manifest. Follow the usual preparation and verification steps. This profile can include `--divider-placement` and uses the same pinned software renderer and license terms described above. Preview 8 predates this option.

The prepared compiler inlines Divider without creating a clip for a constant visibility binding. Caller visibility still applies. The software renderer draws opaque, borderless rectangles with four one-physical-pixel radii and no clipped corners using solid spans and the pinned rasterizer's corner coverage. Other shapes use the general path. Keep normal damage tracking for forms and scrolling.

The fast profile also recycles bounded thread-local storage for property dependencies. See [CPU time and allocations at 8,192 instances](performance-dense-updates.md). This does not change property notification order.

### Reusing plain paragraphs

The fast profile also handles contiguous glyph masks and avoids redundant vector font matching on the software Parley path. For repeated list labels or documents with many short paragraphs and a **fixed font collection**, set `CHROVELLEAF_REUSE_TEXT=1` before constructing the UI. Leave this variable unset for sensitive text or applications that modify a shared font collection independently of Slint.

This process option applies to all users of the prepared Slint core. Each font context keeps up to 192 plain paragraphs of at most 512 UTF-8 bytes each, including their text and shaped layouts. Entries survive one unused frame and can remain in memory while idle. Registering fonts through the context or clearing its registrations discards them. Changes through external collection clones are invisible to this cache. Matching requires the exact text and shaping settings. Styled text, empty paragraphs and longer paragraphs take the original path.

For plain documents containing newlines, unchanged paragraphs can also reuse their last line breaks and alignment when physical width and horizontal alignment match. Reflow at another width keeps the other item's geometry intact. Paragraph offsets, selection, truncation and vertical placement still use the current item. See [paragraph measurements](performance-text.md) and [line layout and Windows latency](performance-document-tail.md).

### Incremental text

For applications dominated by editing one long paragraph, add `--incremental-text` to the extended preparation or bundle command. Set `CHROVELLEAF_REUSE_RUNS=1` before starting the process. The measurements used this together with `--fast-rendering` and `CHROVELLEAF_REUSE_TEXT=1`. Existing profiles keep their normal dependency graph when the new build option is omitted. See [benchmarks and limitations](performance-paragraphs.md).

This option requires a Parley runtime. It stages [Parley and parley_engine 0.12.0](https://github.com/linebender/parley/tree/6e1143dda817360dd3a2a64f9133c6e5dfabd881) and pins the engine to HarfRust 0.12.0. The two prepared crates retain their upstream `LICENSE-APACHE`, `LICENSE-MIT` and source copyrights. Keep those files and `CHROVELLEAF-PATCH.md` with redistributed sources.

Use this option only where retaining plain text is acceptable. Each enabled shaper can retain the last eligible input (513–32,768 UTF-8 bytes) and up to two generations of glyph data, each limited to 2,048 runs and 32,768 glyphs. This data can outlive a control while the process is idle. Short inputs bypass the cache. A single run that changes is fully reshaped. Printable single-style ASCII gets a separate per-segment font lookup shortcut. Leave the option off in sensitive applications and measure before choosing it for a list-heavy workload.

The incremental profile also reuses a standalone ellipsis glyph within a frame when shaping parameters match. This works independently of the run cache and retains no label text. See [whole-row scrolling measurements](performance-deadlines.md#listview).

### Continuous animation on Windows

For a single **opaque, independent top-level window** that changes most of its pixels every frame, try `CHROVELLEAF_PRESENT=flip` before launch. Enable Slint's `unstable-winit-030` feature alongside winit and the software renderer. In an application with only opaque windows, select the backend before creating the UI.

```rust
slint::BackendSelector::new()
    .backend_name("winit".into())
    .renderer_name("software".into())
    .with_winit_window_attributes_hook(|attrs| attrs.with_transparent(false))
    .select()?;
```

Keep transparent windows transparent. Owned windows, child windows, line-by-line rendering and failed device initialization keep the usual presenter. Do not combine GDI drawing and flip presentation on the same window. All three flip options use CPU rasterization, BGRA uploads, sync interval one and maximum frame latency one. Memory use varies by device. Remove the environment variable and restart to restore the usual presenter. See [Microsoft's DXGI flip model guide](https://learn.microsoft.com/en-us/windows/win32/direct3ddxgi/dxgi-flip-model).

| `CHROVELLEAF_PRESENT` | Use case | Presentation |
| --- | --- | --- |
| Unset | General use and lower memory use | Default softbuffer path |
| `flip` | Dense, continuous animation | Full upload to a three-buffer discard chain |
| `flip-dirty` | Small changes to an otherwise stable opaque window | Retained CPU image and dirty rectangles on a two-buffer sequential chain |
| `flip-warp` | Sparse updates with lower process memory on the tested Windows PC | Same dirty uploads with the [Windows WARP software device](https://learn.microsoft.com/en-us/windows/win32/direct3darticles/directx-warp) |

For a text-heavy editor, try `CHROVELLEAF_PRESENT=flip-warp` with the same opaque window hook. Check for `two buffers, dirty, WARP` in the trace. [Document input results](performance-document-tail.md) include memory and deadline misses. Measure CPU usage on your own workload before choosing WARP for animation.

When upload volume matters, `CHROVELLEAF_TIGHT_DAMAGE=1` can narrow the largest recurring damage box for `flip-dirty` or `flip-warp`. It retains up to 512 KiB of extra pixel data per window. Leave it off for sensitive content and for general use. [Short tests](performance-dense-updates.md#optional-smaller-dxgi-updates) showed much smaller transfers with mixed latency results.

The [Windows input comparison](performance-flip-dirty.md) found the largest savings on small changes. Set `CHROVELLEAF_FULL_REDRAW=1` to force full redraws and uploads on the sequential chain when diagnosing a difference. The setting does not switch presenters.

For a continuous animation, update the frame from elapsed time on `RedrawRequested` and request the next redraw only while active. Integrate this into the existing winit event handler and propagate the event to Slint. Keep input, business timers and motion preferences independent of redraw count. The benchmark toggles a color on every redraw to make skipped changes observable. The library never starts this loop for the application.

Set `CHROVELLEAF_PRESENT_TRACE=1` to check activation on stderr. On device reset or removal the presenter releases the old chain, flushes deferred destruction and retries the same pixels once. Further errors propagate. See [device recovery](https://learn.microsoft.com/en-us/windows/uwp/gaming/handling-device-lost-scenarios), [deferred destruction](https://learn.microsoft.com/en-us/windows/win32/api/d3d11/nf-d3d11-id3d11devicecontext-flush) and the [Windows comparison](performance.md#dense-animation-on-windows).

## Opt-in Windows Unicode keyboard packets

Assemble a fresh source bundle with `node tools/native-semantics/bundle.mjs ARCHIVED_CRATE chrovelleaf-extended-CHROVELLEAF_VERSION-v1.tar.gz --windows-unicode-packets`. The manifest selects the pinned winit 0.30.13 archive, the Windows keyboard patch and its Apache-2.0 license. The same `fetch`, `prepare`, `resolve` and `verify` commands prepare and check the selected sources. For the Windows application use its normal winit features with `--target x86_64-pc-windows-msvc` on `resolve`, `verify` and the locked Cargo build. Give the application the prepared Chrovelleaf build dependency and the generated `cargo-overlay.toml` as described above.

The verifier checks that the selected Slint winit adapter reaches the prepared winit source on its runtime path. The application owns the resulting workspace lock. This profile can be combined with `--divider-placement`. An extension bundle assembled without the Windows flag keeps the registry winit dependency. See the [Windows packet contract and desktop checks](windows-unicode-packets.md).

## Assemble the source bundle

Run the release tooling from a clean checkout. Use a Cargo archive and a clean source checkout of its recorded revision. Populate Cargo's archive cache with the source checkout's locked consumer dependencies. The release builder uses that lock to verify the patched crate pins. It stages the source once to record the expected prepared tree digest and outputs the bundle SHA-256. Cargo builds a locked release helper that writes sorted USTAR members with mode 0644, zero user and group IDs, empty owner names and epoch timestamps. Its Rust gzip encoder uses the same settings on each host. Existing output files are preserved. The existing Cargo package and its source inventory remain the standard release artifact.

```sh
cargo fetch --locked --manifest-path /path/to/candidate/examples/consumer/Cargo.toml
node tools/native-semantics/bundle.mjs /path/to/chrovelleaf-CHROVELLEAF_VERSION.crate \
  /path/to/chrovelleaf-extended-CHROVELLEAF_VERSION-v1.tar.gz /path/to/candidate
```

Retain that exact archive and check its SHA-256 with `sha256sum` or `Get-FileHash -Algorithm SHA256`. Extract it into a fresh directory and use the commands above from the consuming workspace.
