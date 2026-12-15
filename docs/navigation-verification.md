# Navigation and tagging verification

The [external consumer](../examples/navigation) imports all eleven public controls. Its `build.rs` calls `chrovelleaf::library_paths()` with Slint 1.19.1. `Breadcrumb` and `Breadcrumbs` accept ordered data, `SideNav` takes a preorder model, and `TagGroup` takes an ordered tag model. The example declares both a build and a runtime dependency on the crate. Its Rust code installs the std-only navigation model callbacks and accepts route, expansion and removal requests. No web engine participates in the consumer.

In the window Slint file, import `NavigationModel`, `NavigationEntry`, `SideNavPlacement`, `TagLayout`, `TagPlacement` and `TagSelectionMode` from `@chrovelleaf` and re-export them for the generated Rust bindings. Call `chrovelleaf::install_navigation_model!(window.global::<NavigationModel>())` once per window. Bind measured tags by key using `TagGroup.tag-measured` and a `[TagMeasure]` model, as in the example. When a host changes a SideNav model in place, advance `model-revision` so the native model recalculates parent and route relationships. Replacing the model also recalculates these relationships. The display labels, distinct accessible names, icon geometry and routing destinations are supplied by the host. [Contract](navigation-contract.md) · [Token mapping](navigation-tokens.md)

## Windows verification

From the navigation worktree, use the shared project cache and ignored evidence directory on the development host.

```powershell
$shared = 'E:/Dev/chrovelleaf'
$evidence = "$shared/.project-local/navigation"
node "$shared/tools/quota/quota.mjs" gate $shared
$env:CARGO_TARGET_DIR = "$shared/.project-local/cargo-target"
$env:SLINT_SCALE_FACTOR = '1'
node tools/generate-navigation-tokens.mjs --check
cargo test --locked --lib navigation::tests
node tools/check-consumer-package.mjs --audit
node tools/check-consumer-package.mjs --fixture navigation
node reference/navigation.mjs "$shared/reference" "$evidence/reference"
cargo run --locked --manifest-path examples/navigation/Cargo.toml -- --capture "$evidence/windows"
node tools/compare-navigation.mjs "$evidence/reference" "$evidence/windows" "$shared/reference"
```

Use `npm ci` in the reference dependencies directory if the locked dependencies are absent. The browser uses Chromium 141.0.7390.37, 640 × 560 at DPR 1, Arial, sRGB, blocked external requests and reduced motion. The five profiles cover light and dark, LTR and RTL, fine and coarse input, narrow and wide layouts and disabled Breadcrumbs. The native window uses the Slint software renderer. On Windows, winit creates the capture window without activating it. The test dispatches mouse and keyboard events directly to that window. Each renderer saves idle, expanded, rail, selected and removed images. The comparison checks shared transitions and reports differing pixels for each paired image.

On 2026-12-02, Windows 11 build 26200 passed the model tests, built the consumer from the extracted crate archive and passed all five capture profiles. The paired narrow sequence agreed on expanding Reports, focusing Usage, routing to Settings, collapse to a 42 px rail, retaining Reports' expansion, selecting Beta and moving focus to Delta after deleting Beta. The native trace also checks drag-off cancellation, Escape and resize focus restoration, first and last tag deletion, an empty group, disabled overflow, the RTL arrow direction and pointer routing through the standalone `SideNavSection` and `SideNavItemLink`. The captured states differed by 4,481 to 19,500 of 358,400 pixels per image. The shared Pressable regression matched 93 browser states and activation counts.

The narrow profile also compares two non-link, multi-select tags on one row. Enter on Alpha emits exactly one selection on key down, including when the key repeats before release. The ArrowDown, ArrowRight, ArrowUp, ArrowDown and ArrowLeft sequence moves focus through Beta, Alpha, Beta, Alpha and Beta without modifying selection. The browser trace checks the row geometry and the Rust model test also covers disabled items and bounded removal recovery. [TagGroup keyboard contract](navigation-contract.md#tags)

## WSLg verification

In Fedora 44 WSL2, use Arial at scale factor 1. Build the Wayland and X11 variants independently. Check the `i-slint-backend-winit` feature tree for the selected protocol. The `unstable-winit-030` feature enables both protocols, so the example uses it only for the nonactivating Windows capture window. Slint 1.19.1 chooses X11 on WSL when both protocols are enabled.

```powershell
$queue = 'E:/Dev/chrovelleaf/tools/with-linux.ps1'
$worktree = 'E:/Dev/chrovelleaf-work/navigation'
$build = @'
set -eu
export CARGO_TARGET_DIR="$HOME/.cache/chrovelleaf/linux-smoke"
for protocol in wayland x11; do
    cargo tree --locked --no-default-features --features "$protocol" \
        --manifest-path examples/navigation/Cargo.toml -e features -i i-slint-backend-winit
    cargo build -j 2 --locked --no-default-features --features "$protocol" \
        --manifest-path examples/navigation/Cargo.toml
    cp "$CARGO_TARGET_DIR/debug/chrovelleaf-navigation-example" \
        "$CARGO_TARGET_DIR/debug/chrovelleaf-navigation-$protocol"
done
'@
& $queue -Worktree $worktree -Command $build
```

Run the directed interactions through the desktop lock, with one Wayland process per profile. `strace` records the selected display socket. `WAYLAND_DEBUG` supplies the configured surface, shared-memory commit and compositor callback on Wayland. `xdpyinfo` confirms the X server advertises `XWAYLAND`.

```powershell
$capture = @'
set -eu
export SLINT_SCALE_FACTOR=1 SLINT_DEBUG_PERFORMANCE=refresh_lazy,console
bin="$HOME/.cache/chrovelleaf/linux-smoke/debug"
out=/mnt/e/Dev/chrovelleaf/.project-local/navigation
mkdir -p "$out/wslg-final-x11" "$out/wslg-final-wayland"
xdpyinfo -queryExtensions | grep XWAYLAND
strace -f -qq -s 256 -e trace=connect -o "$out/wslg-final-x11/client.connect" \
    timeout 20s env -u WAYLAND_DISPLAY "$bin/chrovelleaf-navigation-x11" \
    --capture "$out/wslg-final-x11" >"$out/wslg-final-x11/client.log" 2>&1
for profile in wide narrow dark-rtl coarse disabled; do
    strace -f -qq -s 256 -e trace=connect -o "$out/wslg-final-wayland/$profile.connect" \
        timeout 15s env -u DISPLAY WAYLAND_DEBUG=client "$bin/chrovelleaf-navigation-wayland" \
        --capture "$out/wslg-final-wayland" "$profile" >"$out/wslg-final-wayland/$profile.log" 2>&1
done
'@
& $queue -Worktree $worktree -Desktop -Command $capture
foreach ($protocol in 'x11', 'wayland') {
    node tools/compare-navigation.mjs "$evidence/reference" "$evidence/wslg-final-$protocol" "$shared/reference"
}
```

On 2026-12-02, the Fedora 44 Wayland and XWayland clients passed the full five-profile capture and the same Chromium comparator used for Windows. Both used Slint 1.19.1, the winit software renderer, Arial Regular and DPR 1 at 640 × 560. The feature trees confirmed one protocol per build. The narrow traces agreed on navigation and tag events, the 42 px rail and focus restoration. In both WSLg runs, the standalone section routed through its host-supplied link. The paired captures differed by 4,481 to 19,842 of 358,400 pixels per image on each protocol.

The Wayland clients connected through `/run/user/1000/wayland-0` to `/mnt/wslg/runtime-dir/wayland-0`. All five profiles recorded a configured `xdg_toplevel`, committed `wl_shm` buffer and compositor frame callback. The wide profile produced the callback on its targeted retry. A previous single-process run ended with Weston signal 11. The X server advertised `XWAYLAND` and the X11 client connected through `/tmp/.X11-unix/X0` and reported a software rendering frame.

## SideNav and TagGroup printable keys

The pinned Chromium probe focuses a public SideNav link from Tab and pointer entry, a route-less row from Tab, and an action button inside a row. It separately focuses a single-selection tag from Tab and pointer entry, a linked tag, a removable tag row, and the browser remove button. The input is directed to a real rendered control. The probe reads the actual focused DOM node and stable row key, selected keys, current route, activation callbacks and letters that reach the host.

| Starting focus | Lowercase `e` with Alpha, Éclair and Eagle visible | Following Enter |
| --- | --- | --- |
| SideNav child link on Alpha | Keeps Alpha and stays inside the linked row | Routes to Alpha once |
| SideNav route-less Alpha row | Searches its row text value and focuses Éclair. With Éclair disabled, focuses Eagle | Routes to the focused link once |
| Browser action button inside the SideNav row | Retains the button | The button keeps its own action behavior |
| Plain or linked TagGroup row on Alpha | Keeps Alpha and passes the key to the host | Selects or deselects Alpha for a plain tag, or routes to Alpha for a link |
| Browser tag remove button | Retains the button | Requests removal of Alpha once |

The SideNav tab-navigation row handler blocks keys from its children at the row boundary. A key on the row itself can reach collection typeahead, which uses a search collator. The default TagGroup delegate supplies no collator and returns no typeahead match. The native linked path consumes the printable letter without moving focus, the route-less row uses the installed search callback and the control's `settings.locale`, and TagGroup leaves the key available to its host. [Keyboard contract and pinned sources](navigation-contract.md#side-navigation)

The locale probe places Beta, Älg and Atlas in that order and types `a` while Beta has focus. A route-less SideNav row goes to Älg in en-US and to Atlas in sv-SE and de-DE. With `menu-locale` disabled, Unicode lowercase prefix matching sends all three to Atlas and sends the original en-US `e` probe to Eagle. A SideNav link keeps Beta focused and consumes the key in all three locales. A TagGroup row keeps Beta focused and passes the key to the host. The consumer verifies each subsequent Enter, then directly checks the en-US legacy callback default and the precedence of custom callbacks registered before or after the installer.

The consumer drives directed Slint press, release and pointer events against a rendered window. The 37 shared scenarios include arrow movement, disabled-row skips, the unrelated `q` key, selection, current route and the subsequent Enter action. Eight additional Chromium scenarios exercise independently focusable child slots. The native grouped model has a row focus target and a separate removal action. System keyboard delivery, desktop assistive technology, macOS and standalone Linux remain unverified for these scenarios.

On 2026-12-12, pinned S2 1.8.2 in Chromium 141.0.7390.37 matched all 37 shared scenarios on Windows 11, Fedora WSLg Wayland and WSLg XWayland. The Windows consumer with collation disabled also passed all 37 checks with the fallback expectations. All consumers used archive revision `0caf5f12175e66f9ac58a26e832935606bdb3a7d` with SHA-256 `e313e60caf44ca86e8c5a9d6a43bc176840d7c8d258f5958cd04cf149e64fa8a`. Comparator negative controls rejected forced English collation on a Swedish row, a linked row moving on a letter and a TagGroup swallowing a letter.

The final Wayland run configured an `xdg_toplevel` and committed a shared-memory buffer. Both final XWayland runs mapped their own process windows. All three recorded software-rendered frames and exit 0. Their protocol receipts are `wayland-locale-final-protocol/wayland.receipt.json`, `x11-locale-final-protocol-first/x11.receipt.json` and `x11-locale-final-protocol-repeat/x11.receipt.json` under the private evidence directory. Two earlier XWayland runs with yields between directed events each missed a different action. The final fixture runs each directed sequence in one event turn after mapping. The earlier reports are `archive-locale-x11/native.json` and `archive-locale-x11-replay-2/native.json`.

```powershell
$shared = 'E:/Dev/chrovelleaf'
$out = "$shared/.project-local/navigation/printable-keys/repro"
$env:CARGO_TARGET_DIR = Join-Path $env:LOCALAPPDATA 'Chrovelleaf/breadcrumb-intrinsic/target'
$env:CARGO_BUILD_BUILD_DIR = Join-Path $env:LOCALAPPDATA 'Chrovelleaf/side-nav/cargo-target'
$env:CARGO_PROFILE_DEV_DEBUG = '0'
$env:SLINT_SCALE_FACTOR = '1'
node "$shared/tools/quota/quota.mjs" gate $shared
node reference/navigation-printable.mjs "$shared/reference" "$out/browser"
node tools/check-consumer-package.mjs --audit --save-archive "$out/archive"
tar -xf "$out/archive/chrovelleaf-0.1.0.crate" -C "$out/archive"
node --input-type=module -e 'import {stageFixture} from "./tools/distribution/consumer.mjs"; stageFixture(process.cwd(), "navigation", process.argv[1], "chrovelleaf-0.1.0");' "$out/archive"
cargo build -j 2 --locked --manifest-path "$out/archive/fixture/Cargo.toml" --example printable-keys
& "$shared/tools/with-desktop.ps1" -Program "$env:CARGO_TARGET_DIR/debug/examples/printable-keys.exe" `
  -ArgumentList @("$out/windows")
node tools/compare-navigation-printable.mjs "$out/browser/browser.json" "$out/windows/native.json"
```

For the collation-disabled comparison, stage a separate copy from the same archive. Add `default-features = false` to both `chrovelleaf` dependency entries in its staged `Cargo.toml`. Resolve from the existing stage lockfile with `cargo metadata --format-version 1 --manifest-path <manifest>` before building with `--locked`. Confirm that `cargo tree -e features -i chrovelleaf --manifest-path <manifest>` omits `menu-locale`, then run the staged example and pass `--no-collation` to the comparator.

Build the default-collation staged example on Fedora with the guarded Wayland and X11 feature builds. Run each with the Linux desktop guard and `tools/linux/smoke.py --require-exit`. Pass the report directory, then `--frameless` for Wayland. Supply the native reports as additional comparator arguments.

## SideNavPanel motion

The fixture uses a 232 × 300 logical pixel panel in a 640 × 560 window at scale 1. It records light and dark themes, each with normal and reduced motion. Each profile exercises collapse, expansion, reversal during width interpolation and reversal during row reveal. The native window also checks that Enter can reverse the panel again without refocusing the footer, the selected route survives the transitions, a click through moving rows emits no route, and a settled click routes to Settings once. [Source and motion contract](navigation-contract.md#panel-transition)

Chromium 141.0.7390.37 with locked S2 1.8.2 and upstream React/React DOM 19.3.0 supplied the browser baseline. The width transitions between 42 and 232 px at 200 ms with `cubic-bezier(0.45, 0, 0.4, 1)`. Collapse switches to rail content immediately. Expansion completes width before the second stage. Row group positions and the two image opacities interpolate over another 200 ms with the same curve. The section headings fade in at their final coordinates over 100 ms, starting 100 ms into the reveal. The reversal during width interpolation shortened the return. Reversing during the reveal canceled the view transition and started a full collapse. Reduced motion had no animated width or row/header keyframes. Chromium with the regular project React 19.2.9 lock showed the width stage and snapped the new content into place.

Use the dependencies installed for the existing browser reference and copy the motion fixture's separate React lock to an ignored evidence directory. Then stage the navigation fixture with its dependencies redirected to the audited archive.

```powershell
$shared = 'E:/Dev/chrovelleaf'
$out = "$shared/.project-local/navigation/side-nav-motion"
$env:CARGO_TARGET_DIR = Join-Path $env:LOCALAPPDATA 'Chrovelleaf/side-nav/cargo-target'
$env:CARGO_PROFILE_DEV_DEBUG = '0'
$env:SLINT_SCALE_FACTOR = '1'
node "$shared/tools/quota/quota.mjs" gate $shared
New-Item -ItemType Directory -Force "$out/react-19.3", "$out/package"
Copy-Item reference/side-nav-motion-react/package*.json "$out/react-19.3"
npm ci --prefix "$out/react-19.3"
node reference/side-nav-panel-motion.mjs "$shared/reference" "$out/browser-react-19.3" "$out/react-19.3"
node reference/side-nav-panel-motion.mjs "$shared/reference" "$out/browser-react-19.2"
node tools/check-consumer-package.mjs --audit --save-archive "$out/package"
tar -xf "$out/package/chrovelleaf-0.1.0.crate" -C "$out/package"
node --input-type=module -e 'import {stageFixture} from "./tools/distribution/consumer.mjs"; stageFixture(process.cwd(), "navigation", process.argv[1], "chrovelleaf-0.1.0");' "$out/package"
cargo build -j 2 --locked --manifest-path "$out/package/fixture/Cargo.toml" --example panel-motion
& "$shared/tools/with-desktop.ps1" -Program "$env:CARGO_TARGET_DIR/debug/examples/panel-motion.exe" `
  -ArgumentList @("$out/native-windows-package")
node tools/compare-side-nav-panel-motion.mjs "$out/browser-react-19.3/reference.json" "$out/native-windows-package/native.json"
```

For WSLg, build the staged manifest via `tools/with-linux.ps1 -BuildOnly` using separate `--no-default-features --features wayland` and `--no-default-features --features x11` invocations of `cargo build -j 2 --locked --example panel-motion`. Save each feature-specific binary before building the next. With the `-Desktop` guard, run `python3 tools/linux/smoke.py --timeout 55 --logs <new-log-dir> --require-exit <protocol> -- <binary> <report-dir>`. Pass `--frameless` to the Wayland fixture. Feed both `native.json` reports to the same comparison script.

The browser samples animation properties and geometry at `requestAnimationFrame`. The native example brackets each software window snapshot with timestamps and samples row icon position and heading contrast. It schedules reversal on a separate timer and takes the reversal width immediately around directed keyboard input. In the initial XWayland run, checking the timer deadline inside the capture loop moved the 80 ms reversal to 117 ms. The independent timer keeps that capture cost out of the scheduling loop. The fixture also waits for the next animation tick after baseline readback before sending the first key. The comparison uses the observed reversal width to calculate the CSS shortening factor and allows for the snapshot interval when checking the return. These timestamps do not establish physical presentation timing or compositor frame pacing.

### Software snapshot timing

On 2026-12-03, the independent `clock` runs used the audited `f507d23` crate archive and the `dfebe37` fixture, which refreshes the animation clock after the baseline snapshot. Windows 11 build 26200 and both Fedora 44 WSLg clients passed all four profiles. The table uses the Chromium comparison recorded in `comparison-final.ndjson` from the three `native.json` reports under the evidence directory.

| Native client | Report directory | First expanded layout sample | First partial heading after first expanded sample | First 42 px sample after quick reversal |
| --- | --- | ---: | ---: | ---: |
| Windows winit | `native-windows-clock` | 207–209 ms | 118–119 ms | 85–86 ms |
| WSLg Wayland | `native-wslg-wayland-clock` | 220–234 ms | 92–134 ms | 104–108 ms |
| WSLg XWayland | `native-wslg-xwayland-clock` | 210–213 ms | 123–124 ms | 92–99 ms |

The table covers light and dark at normal motion. The Chromium trace reported a 55 ms CSS active duration for its interrupted return. The native fixture reports elapsed time through the first sampled endpoint, including the sampling interval, and starts the return from each client's measured interruption width.

### WSLg protocol and frame receipts

The separate WSLg runs labeled `final` used the same audited crate with the earlier `70eab9f` fixture. The following paths are relative to the evidence directory. Both clients reported a Slint software frame and exited 0 after their assertions.

| Native client | Protocol receipt | Window evidence |
| --- | --- | --- |
| WSLg Wayland | `wslg-wayland-final-protocol/wayland.receipt.json` | Configured `xdg_toplevel` and committed `wl_shm` buffer |
| WSLg XWayland | `wslg-xwayland-final-protocol/x11.receipt.json` | PID-owned client window mapped with `IsViewable` |

The four Rust navigation model tests and the established five-profile Windows navigation and tagging comparison also passed.

## Breadcrumbs intrinsic overflow

The independent observer uses pinned S2 1.8.2 in Chromium 141.0.7390.37 at DPR 1 with reduced motion and blocked external requests. It waits for `document.fonts.ready` and samples the actual list children, pointer hit geometry, and Chromium accessibility tree by DOM identity. It separately reads the inert measurement row geometry and opens the real overflow menu to read each key. [Public contract](navigation-contract.md#breadcrumbs)

| Legacy host width | Measured list width | Visible trail | Open folder keys |
| --- | ---: | --- | --- |
| 200 px | 188 px | Home, folder, Details as current text | Documents, Shared, Reports, Summary |
| 600 px | 588 px | Home, folder | Documents, Shared, Reports, Summary, Details |

Both sizes showed this pattern at initial mount. All six hidden measurement rows remained inert and hidden at both widths. Chromium's accessibility tree contained the Details text at 200 px and had no Details node in the closed trail at 600 px. The separate renderer diagnostic observed two valid wide-layout writes of a two-item suffix, followed by a write of zero from the initially empty collection captured by the font-ready effect. The narrow callback instead returned a one-item suffix. After resizing the populated six-item trail back to 600 px, Chromium showed Home, the folder, Summary and Details. Ready-at-mount native hosts use that measured suffix from first layout.

### Folder keyboard and resize

The paired example sweeps widths from 80 to 600 px and back with zero, one, two, four, six and nine long labels in M and L, LTR and RTL. It measures inline candidates in logical model order. The native fixture drives Tab and Enter through the actual downstream control, opens and activates each menu entry at 120, 200 and 600 px, and clicks the settled root link. A software snapshot probe checks that each direction paints its separator tip on the expected side. The resize probe checks a surviving menu selection, a menu item moving inline and a folder disappearing. With a surviving folder, Escape closes the menu and restores the trigger. If the focused row moves inline, Chromium can focus the menu or its first row while native clears the active option. Enter emits no route. If the folder disappears, Chromium focuses the document body and native clears keyboard focus. Enter emits no route in either control and the inline root link still responds to a click.

In all four M/L and LTR/RTL keyboard profiles, ArrowDown opens on the first enabled option and ArrowUp opens on the last. Navigation skips a disabled middle row in both directions. A disabled option ignores a pointer release and an adjacent enabled option routes. When every option is disabled, Chromium focuses the first disabled row and native keeps focus in the popup without an active option. Enter leaves the popup open and emits no route in both implementations. Tab skips a fully disabled group, and a pointer click, the arrow keys and resizing cannot activate it. Escape after resize restores an enabled surviving trigger, verified in native by reopening it without moving focus in the host. The pinned trigger strategies are in `react-aria@3.53.1/dist/private/menu/useMenuTrigger.mjs`. The native resize test exercises the public control with Slint 1.19.1, whose popup close restores a saved focus item through the ordinary focus search. [Slint popup focus implementation](https://github.com/slint-ui/slint/blob/v1.19.1/internal/core/window.rs)

```powershell
$shared = 'E:/Dev/chrovelleaf'
$out = "$shared/.project-local/navigation/breadcrumb-intrinsic"
node "$shared/tools/quota/quota.mjs" gate $shared
node reference/breadcrumb-intrinsic.mjs "$shared/reference" "$out/browser-comparison"
node reference/breadcrumb-intrinsic.mjs "$shared/reference" "$out/browser-folder" --folder-keys
node reference/breadcrumb-intrinsic.mjs "$shared/reference" "$out/browser-renderer" --trace-renderer
```

Follow the [archive staging commands](#sidenavpanel-motion) with this evidence directory and build the staged consumer with `--example breadcrumb-intrinsic`. On Windows, run `debug/examples/breadcrumb-intrinsic.exe <report-dir>` through `tools/with-desktop.ps1`. On WSLg, build each feature separately through `tools/with-linux.ps1 -BuildOnly` with `-j 2 --no-default-features --features wayland` or `--features x11`. Capture with the desktop guard using `python3 tools/linux/smoke.py --timeout 55 --logs <new-log-dir> --require-exit <protocol> -- <binary> <report-dir>`. Pass `--frameless` on Wayland. Compare the reports with `node tools/compare-breadcrumb-intrinsic.mjs <reference.json> <native.json> ...` and `node tools/compare-breadcrumb-folder.mjs <folder-keys.json> <native.json> ...`. The reports must each cover the full profile set and exact width order. Run `node --test tools/compare-breadcrumb-evidence.test.mjs` to exercise rejected incomplete or incorrect evidence.

On 2026-12-04, the independently staged Windows 11 build 26200 consumer used the audited `9d927f5` archive at scale 1. It matched 250 of 252 inline width samples exactly, passed all menu key, focus, activation and separator direction assertions, and recorded the following width samples where the browser font stack and the native Arial fixture split the suffix differently. The established five-profile Windows navigation and tagging comparison passed from the same archive.

| Profile | Sample width | Browser measured two-crumb boundary | Additional native inline key |
| --- | ---: | ---: | --- |
| M, RTL, four short labels | 220 px | 224 px | Shared |
| L, RTL, six short labels | 260 px | 262 px | Summary |

Chromium reported the Adobe Clean Arabic and Myriad Arabic fallback stack for the RTL labels. At both sampled widths, the current item remained inline and the additional native inline ancestor was a folder entry in Chromium. The comparison separately records the cold-layout browser profiles and uses the post-resize 600 px state as their wide baseline.

Both Fedora 44 WSLg clients replayed the full width matrix, including the nine-long-label profiles, from the same audited crate. Each also matched 250 of 252 inline samples, with the same two RTL residuals. Wayland configured an `xdg_toplevel` and committed a `wl_shm` buffer. XWayland mapped the process-owned window with `IsViewable`. Both reported software frames and exited 0 after checking focus, routing, menu keys, disabled states and separator direction. The guarded width and keyboard receipts are `wayland-review-protocol/wayland.receipt.json` and `x11-review-protocol/x11.receipt.json` under the private evidence directory.

### Open-folder keyboard boundaries

The focused overflow row wraps in both directions at the first and last enabled items. With four options the pinned Down sequence from k4 was k1, k2, k3 on the initial keydown and two repeated keydown events. Up from k1 produced k4, k3, k2. With k1 and k4 disabled, both directions cycled between k2 and k3. With only k2 enabled the highlight stayed there, and holding Enter emitted one activation. Chromium routed on keydown and the native control committed on release. Tab and Shift+Tab each kept the selected row and open menu. Escape restored the trigger, verified by reopening it without moving focus in the host. After widening a four-crumb trail from 120 to 600 px, the menu and trigger disappeared and Enter emitted no action.

The browser fixture sampled the live DOM focus and action/router logs in Chromium 141.0.7390.37 using pinned S2 1.8.2. The public native consumer sampled its software-rendered row highlight and verified each activation key and target. Both probes covered ten sequences in each M/L and LTR/RTL profile. [Keyboard contract and pinned source](navigation-contract.md#breadcrumbs)

The Windows 11 build 26200 consumer matched all 40 scenarios on 2026-12-04. The same consumer passed the existing keyboard matrix and matched 250 of 252 intrinsic width samples, with the two measured RTL residuals above. Fedora 44 WSLg Wayland and XWayland each matched all 40 keyboard scenarios on 2026-12-11. All three used audited archive `2c62740` with SHA-256 `6e05ab0d78c3b80c93b7767e3ef20e1e5a0cb22ac50f1564a936a017117ca124`.

Wayland configured an `xdg_toplevel` and committed a `wl_shm` buffer. XWayland mapped the process-owned window with `IsViewable`. Both reported software-rendered frames and exit code 0. The guarded receipts are `wayland-boundary-protocol/wayland.receipt.json` and `x11-boundary-protocol/x11.receipt.json` under the private boundary evidence directory. macOS, standalone Linux and desktop assistive technology remain unverified for the boundary scenarios.

```powershell
$shared = 'E:/Dev/chrovelleaf'
$out = "$shared/.project-local/navigation/breadcrumb-folder-boundaries"
node "$shared/tools/quota/quota.mjs" gate $shared
node reference/breadcrumb-intrinsic.mjs "$shared/reference" "$out/browser" --folder-boundaries
# Use the staged archive consumer from the intrinsic width check.
& "$shared/tools/with-desktop.ps1" -Program "$env:CARGO_TARGET_DIR/debug/examples/breadcrumb-intrinsic.exe" `
  -ArgumentList @("$out/windows", '--folder-boundaries')
node tools/compare-breadcrumb-folder-boundaries.mjs "$out/browser/folder-boundaries.json" "$out/windows/folder-boundaries-native.json"
```

Use the protected Fedora build and desktop steps from the [intrinsic width check](#folder-keyboard-and-resize). Pass `--folder-boundaries` after the native report directory, and pass `--frameless` for Wayland. Supply each resulting `folder-boundaries-native.json` as an additional comparator argument.

### RTL typeface and rounding boundaries

The earlier mixed-font width sweep used Arial in the native fixture. The independent Chromium observer read the actual font behind the CSS stack using `CSS.getPlatformFontsForNode`. On the Windows development host, pinned S2 rendered the English labels under the Arabic locale with Microsoft YaHei UI. With the English locale the same RTL fixture used Arial. The probe kept the direction RTL in both cases, sampled every logical pixel near each boundary and read the width of every inert browser row.

| RTL profile | Resolved face | Chromium first width with two inline suffix items | Original native width with the same face |
| --- | --- | ---: | ---: |
| M, four items, Arabic locale | Microsoft YaHei UI | 224 px | 226 px |
| M, four items, English locale | Arial | 217 px | 219 px |
| L, six items, Arabic locale | Microsoft YaHei UI | 262 px | 265 px |
| L, six items, English locale | Arial | 251 px | 253 px |

The original native code rounded the already ceiled Slint caption width with its separator. The new measurement keeps subpixel precision until it rounds the whole row. Measuring the caption at 32× recovered the Chromium row rounding in all four profiles. At 16× the L Arial current caption still measured 52.5 px, compared with Chromium's 52.46875 px. The rendered caption keeps its ordinary font size. [S2 locale font rules](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/style/spectrum-theme.ts#L619) · [Slint text layout](https://github.com/slint-ui/slint/blob/v1.19.1/internal/core/items/text.rs)

On 2026-12-11, Windows 11 build 26200 and Fedora 44 WSLg Wayland and XWayland each matched all 88 focused samples using the audited `4a904de` archive (SHA-256 `3ec7993df145af72de67e19b07c6ab519b785a003b6d4eab6e236270f5f591de`). At widths of 220 and 260 px, changing only the host font binding from Arial to Microsoft YaHei UI moved the expected ancestor into the folder without firing an activation. Each client passed the 40 keyboard boundary scenarios. The original matrix still matched 250 of 252 samples per client when the browser and native used different fonts in the RTL profiles. [PR #351 evidence](https://github.com/recelilious/chrovelleaf/pull/351)

```powershell
$out = "$shared/.project-local/navigation/breadcrumb-font-readiness"
node "$shared/tools/quota/quota.mjs" gate $shared
node reference/breadcrumb-intrinsic.mjs "$shared/reference" "$out/browser-rtl" --rtl-fonts
cargo build -j 2 --locked --manifest-path "$out/archive/fixture/Cargo.toml" --features mount-font-probe --example breadcrumb-intrinsic
& "$shared/tools/with-desktop.ps1" -Program "$env:CARGO_TARGET_DIR/debug/examples/breadcrumb-intrinsic.exe" `
  -ArgumentList @("$out/native-windows-rtl", '--rtl-fonts')
node tools/compare-breadcrumb-rtl-fonts.mjs "$out/browser-rtl/rtl-fonts.json" "$out/native-windows-rtl/rtl-fonts-native.json"
```

For WSLg, use the guarded per-protocol build with `mount-font-probe` and include the Windows host font files in the test invocation with repeatable `--rtl-font-file <path>` options. The comparison uses `arial.ttf`, `arialbd.ttf`, `msyh.ttc` and `msyhbd.ttc` from the host's font directory. The files stay outside the distribution archive. Wayland configured an `xdg_toplevel` and committed a `wl_shm` buffer. XWayland mapped an `IsViewable` process-owned window. The `wayland-rtl-protocol/wayland.receipt.json` and `x11-rtl-protocol/x11.receipt.json` receipts under the private font-readiness evidence directory record software rendering and exit 0.

### Mount and font-ready boundary

The separate mount observer captured the first DOM mutations, the first locator snapshot, layout with the font still loading, font completion and the settled trail. It tested M and L at actual list widths of 200 and 600 px. The fixture used a real local font load under a separate font name, held its response on the loopback server, and kept the crumb typeface and measured row widths the same. It covered six items already present at mount and a model assigned after mount, on either side of font completion.

| Six-crumb case | Chromium before font completion at 600 px | Chromium after completion and any model assignment | Archived native after model assignment |
| --- | --- | --- | --- |
| Font ready at mount, items present | Home, folder, Summary, Details | Home, folder, Summary, Details | Home, folder, Summary, Details |
| Font held, items present at mount | Home, folder, Summary, Details | Home, folder | Home, folder, Summary, Details |
| Font held, items assigned before completion | Home, folder, Summary, Details | Home, folder | Home, folder, Summary, Details |
| Items assigned after the held font completes | Empty | Home, folder, Summary, Details | Home, folder, Summary, Details |

In the two held-font cases with populated data at 600 px, the browser moved Summary and Details into the folder at font completion. The first opened folder contained k1–k5, including Details. Details activated through its ordinary folder route. Increasing only the actual list height by 8 px brought both items inline at the same width. The instrumented pinned callback wrote suffix count 0 with the initial empty collection when the font became ready. The resize observer then wrote 2 with the populated collection. The subsequent width sweep also left k1–k3 in the folder. The native mount probe opened the folder before any resize and measured k1–k3. Both fixtures separately reopened it after adjusting width. At 200 px all four populated cases kept Details inline and k1–k4 in the folder. A mutation trace can show Home and the folder before the measured suffix is applied. Mutation records identify DOM changes.

The archived mount probe read the public counts before show, immediately after show, after its first software snapshot, immediately on either side of a successful unrelated font registration, after host model assignment and after resize. On 2026-12-11, Windows, WSLg Wayland and XWayland each replayed all 16 cases and measured unchanged native preferred widths on either side of registration. Native layout and folder keys stayed constant during that probe, which supplied no readiness signal to Breadcrumbs. Slint's public `WindowEvent` provides no font-ready notification. [Slint Rust font registration](https://github.com/slint-ui/slint/blob/v1.19.1/api/rs/lib.rs) · [Slint window events](https://github.com/slint-ui/slint/blob/v1.19.1/internal/core/platform.rs)

The fixture keeps its first window mapped after recording the timing observations so that the protocol harness can observe a software frame. The revised mount receipts are `wayland-mount-protocol/wayland.receipt.json` and `x11-mount-protocol/x11.receipt.json` under the private font-readiness evidence directory. Both record exit 0. The same directory has separate `wayland-boundaries-protocol`, `x11-boundaries-protocol`, `wayland-width-protocol` and `x11-width-protocol` receipts for the retained regressions.

These width, keyboard and mount probes have no results for macOS, standalone Linux or desktop assistive technology.

Use the same unrelated local face for the browser font load and native registration. This pair uses Consolas for that face and Arial for the trail. The instrumented Chromium run separately records the triggering callback. The font files stay on the development host.

```powershell
node reference/breadcrumb-intrinsic.mjs "$shared/reference" "$out/browser-mount" --mount "$env:SystemRoot/Fonts/consola.ttf"
node reference/breadcrumb-intrinsic.mjs "$shared/reference" "$out/browser-mount-trace" --mount "$env:SystemRoot/Fonts/consola.ttf" --trace-renderer
cargo build -j 2 --locked --manifest-path "$out/archive/fixture/Cargo.toml" --features mount-font-probe --example breadcrumb-intrinsic
& "$shared/tools/with-desktop.ps1" -Program "$env:CARGO_TARGET_DIR/debug/examples/breadcrumb-intrinsic.exe" `
  -ArgumentList @("$out/native-windows-mount", '--mount', "$env:SystemRoot/Fonts/consola.ttf")
node tools/compare-breadcrumb-mount.mjs "$out/browser-mount/mount.json" "$out/native-windows-mount/mount-native.json" "$out/browser-mount-trace/mount.json"
```

#### Host-owned font batches

Set a Slint binding that starts at `false` when the application constructs Breadcrumbs with font registrations pending. The [external consumer](../examples/navigation/examples/breadcrumb-intrinsic/font_lifecycle.rs) reads font files on a worker and registers each result on the Slint UI thread through `fontique_012::shared_collection().register_fonts(...)`. The last successful registration in the batch sets the bound property. The observer gates file reading to sample partial completion. The application updates readiness from successful registration, with no timer deciding when a font is ready.

```slint
in property <bool> host-fonts-ready: false;
Breadcrumbs {
    items: root.crumbs;
    initial-fonts-ready: root.host-fonts-ready;
}
```

The paired observer measures 48 profiles with M and L, LTR and RTL, multiple widths and lists of two, four, six or nine items. At 600 px with six short items already populated or assigned while the initial batch is pending, font completion puts k1–k5 in the folder in both sizes. The focused last entry activates k5, and a height-only or width-only resize restores k4 and k5 inline. Assigning the model after completion takes the ordinary layout path. A same-count label replacement preserves the captured suffix. Appending an item recalculates it from the live collection. The second batch is observed before and after a geometry invalidation on separate profiles. It makes no new font-ready write in the pinned browser.

The controlled launch uses Arial for English in both directions and Microsoft YaHei UI for an Arabic provider in RTL. Chromium's CDP font inspection identifies both faces on the actual hidden caption nodes. Its Arabic M measurement rows are 58, 93, 63, 69, 81 and 48 logical pixels before the added measurement pixel. At 200 px that leaves Details inline across both completion orders. The independent Arabic holdout used Adobe Clean Arabic and measured 46, 72, 50, 54, 63 and 34 px at the same width. It kept Details alone until the last of two initial faces completed, then also placed Summary inline. The independent 600 px holdout put both in the folder at final completion and restored the inline suffix after a height change. The Adobe face was observed in Chromium. The native comparisons use the matching installed faces from the controlled launch. [Independent browser holdout](https://github.com/recelilious/chrovelleaf/issues/299#issuecomment-7724665563)

On 2026-12-15, Windows 11, Fedora WSLg Wayland and WSLg XWayland each passed 48 profiles, 356 sampled stages and 1,026 inline box comparisons against S2 1.8.2 in Chromium 141.0.7390.37. The tested archive used revision `f6245664c9dcca530aab1dd401c3a453b468a038` and SHA-256 `e665dcffed94098ece1f3646744bfc4d0f935b5bf4271a650c22eb8f390c0737`. Each platform also passed the 40 keyboard boundary cases and 88 matching-font RTL widths. Windows replayed the 16 earlier mount cases without supplying completion, preserving that probe's original baseline. The comparator rejected a premature measurement, a batch case missing from all inputs, and lost Escape focus.

The original observer recorded maximum absolute inline-box differences of 9.96 px at logical start, 4 px in the vertical offset, 7.39 px in width and 8 px in height. It also sampled document body focus after one activation in a ready-at-mount M LTR case. The subsequent node-level observation and focus trace identify which of these observations came from the coordinate origin or sample timing. An empty browser trail takes zero content height. The native host retains its requested height. These cases compare directed key events and rendered bounds. System keyboard delivery, assistive technology, macOS and standalone Linux have no results for this feature.

The WSLg Wayland client configured an `xdg_toplevel` and committed a `wl_shm` buffer. The XWayland client mapped its process-owned window. Both rendered software frames and exited 0. The final receipts are `font-final-wayland-protocol/wayland.receipt.json` and `font-final-x11-protocol/x11.receipt.json` in the private Breadcrumbs evidence directory, alongside the keyboard and RTL protocol receipts.

```powershell
$out = "$shared/.project-local/navigation/breadcrumb-font-readiness/repro"
$env:CARGO_TARGET_DIR = Join-Path $env:LOCALAPPDATA 'Chrovelleaf/breadcrumb-intrinsic/target'
$env:SLINT_SCALE_FACTOR = '1'
node "$shared/tools/quota/quota.mjs" gate $shared
node reference/breadcrumb-intrinsic.mjs "$shared/reference" "$out/browser" --font-lifecycle "$env:SystemRoot/Fonts/consola.ttf"
node reference/breadcrumb-intrinsic.mjs "$shared/reference" "$out/browser-trace" --font-lifecycle "$env:SystemRoot/Fonts/consola.ttf" --trace-renderer
node tools/check-consumer-package.mjs --audit --save-archive "$out/archive"
tar -xf "$out/archive/chrovelleaf-0.1.0.crate" -C "$out/archive"
node --input-type=module -e 'import {stageFixture} from "./tools/distribution/consumer.mjs"; stageFixture(process.cwd(), "navigation", process.argv[1], "chrovelleaf-0.1.0");' "$out/archive"
cargo build -j 2 --locked --manifest-path "$out/archive/fixture/Cargo.toml" --features mount-font-probe --example breadcrumb-intrinsic
& "$shared/tools/with-desktop.ps1" -Program "$env:CARGO_TARGET_DIR/debug/examples/breadcrumb-intrinsic.exe" `
  -ArgumentList @("$out/windows", '--font-lifecycle', '--font-face', "$env:SystemRoot/Fonts/consola.ttf",
    '--font-face', "$env:SystemRoot/Fonts/consolab.ttf", '--font-face', "$env:SystemRoot/Fonts/consolai.ttf")
node tools/compare-breadcrumb-font-lifecycle.mjs "$out/browser/font-lifecycle.json" "$out/browser-trace/font-lifecycle.json" "$out/windows/font-lifecycle-native.json"
```

On Fedora, build the staged fixture with `--no-default-features --features wayland,mount-font-probe` or `--no-default-features --features x11,mount-font-probe` through the project Linux guard. Launch via `tools/linux/smoke.py --require-exit` and the desktop guard. Pass `--rtl-font-file` for each of `arial.ttf`, `arialbd.ttf`, `msyh.ttc` and `msyhbd.ttc` to use the same typefaces, and `--frameless` under Wayland. Use the three local Consolas font files for the host batch reads. These fonts stay on the development machine.

#### Inline boxes and activation focus

The node observer records the host edge, list item, link, caption advance, folder button, icon and separator separately. The browser list starts 6 px or 9 px from its host because of the CSS logical margin. The previous largest start error was 9.9642 px on k8 in the L RTL 600 px long trail. It becomes 0.9642 px in that sample when both coordinates use the host edge. Across all baseline samples the host-relative maximum was 1.7119 px. The native text link widths were rounded up by as much as 0.953125 px even though the separately measured same-font caption advances were within 0.015625 px of the browser text ranges. Native now uses the measured advances for inline layout and link hit widths. The rectangle comparison measures layout and hit geometry. Font ink and icon rasterization are outside this comparison. [Pinned Breadcrumbs CSS-in-JS rules](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/Breadcrumbs.tsx)

The L fixture had a 32 × 32 px browser folder button centered within a 40 px list item. Native had a 32 × 40 px trigger. An 8 px height-only change also stretched native rows and moved their contents down 4 px while the browser rows stayed at block start. The consumer now checks the button, link, icon and chevron bounds individually. In the 48 final layouts it presses at row top, action center, row bottom and separator center. The uncorrected native reports contained 46 hit differences. The corrected reports keep the action center active, leave the separator inactive, and use the browser's hit boundary at row top and bottom.

The PR #535 archive's largest width difference was the final item after appending `Final` in the M 200 px list. Chromium allocated 32.6719 px to its nonshrinking item and let it extend past the host edge. That archive capped the native current caption at the edge and elided it. Four narrow samples retained a difference of up to 6.5736 px. The follow-up compares the actual caption paint and hit target in the layouts below.

On 2026-12-15, all three consumers compared 2,542 node boxes and 376 directed hit points over 48 profiles. All hit classifications and vertical box coordinates matched. The maximum host-relative logical start difference was 0.058 px. Link hit widths and intrinsic text advances differed by at most 0.015625 px. The folder button, icon and separator dimensions matched. The same archive passed all 40 folder keyboard cases and 88 same-font RTL width samples on Windows 11, WSLg Wayland and WSLg XWayland. The archive revision was `4322ec01974ba63d22ef8b9c3f01774f02d13a88` with SHA-256 `0bee1ff0be6f1272f716f0c71dbc63a92309967f522731f1fb33a7a6c5f5f286`. The guarded WSLg runs recorded software frames and exit 0 in `wayland-final-protocol/wayland.receipt.json` and `x11-final-protocol/x11.receipt.json` in the private geometry directory. [Earlier font-readiness archive and evidence](https://github.com/recelilious/chrovelleaf/pull/531)

The separate focus observer closes the same menu with Enter, Escape and a pointer activation, five times in each direction. It tracks the trigger's DOM identity, menu unmount, route callbacks, focus events and 30 animation frames after each input. All 30 runs finish focused on the same trigger. The final replay sampled document body focus between unmount and restoration on seven Enter, nine Escape and ten pointer runs. React Aria's `useRestoreFocus` schedules its restore on the next animation frame after unmount when the document body has focus. The native keyboard probe confirms that the restored trigger can reopen the folder without setting focus from the host. [Pinned React Aria FocusScope](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-aria/focus/src/FocusScope.tsx)

```powershell
$out = "$shared/.project-local/navigation/breadcrumb-geometry"
node reference/breadcrumb-intrinsic.mjs "$shared/reference" "$out/browser-activation" --activation-focus
node reference/breadcrumb-intrinsic.mjs "$shared/reference" "$out/browser-final-lifecycle" --font-lifecycle "$env:SystemRoot/Fonts/consola.ttf"
node tools/compare-breadcrumb-geometry.mjs "$out/browser-final-lifecycle/font-lifecycle.json" `
  "$out/windows-final/font-lifecycle-native.json" "$out/geometry-windows-final.json"
```

Use the same archive and `--font-lifecycle` steps from the host-owned batch probe, with an output directory for each platform. The geometry checker preserves all signed differences, requires the natural row width and specifies exact vertical coordinates and fixed dimensions. Use `--observe` with the archived pre-fix report to reproduce the baseline without enforcing the corrected bounds.

#### Current caption paint and host clipping

In the pinned browser, the M `Final` item keeps a 32.671875 px row and text range at a host width of 200 px. It extends 6.515625 px past the host's logical end. The text wrapper has visible overflow and lacks an ellipsis rule. A host clip hides its overhanging ink without changing either measurement. With the same narrow allocation inside a 420 px parent, a clip on the wider parent leaves that ink visible. A control allocated 230 px fits the full caption. [Pinned nonshrinking item and current text](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/Breadcrumbs.tsx#L254-L338)

The observer samples visible ink and an actual click 2.5 px beyond the host edge in both writing directions. The transparent adjacent button receives the click and focus when it sits in front or when clipping removes the overlapping area. A visible current row above the button intercepts the hit without an activation. In the roomy profile, the list's margin-sized overhang can intercept the same hit even though the caption itself fits. Tab moves through Home, the folder, Details and the adjacent button to the following control. It skips the current item.

Native keeps the same natural current width in grouped Breadcrumbs, with paint and hit testing governed by the enclosing Slint clip. The example also shows the standalone `Breadcrumb` with a 24 px allocation. It paints an ellipsis inside that width and stays outside the tab order. Each profile keeps its screenshot, raw geometry and ink counts. The tightened geometry comparator rejects the original 6.5736 px difference from the PR #535 archive.

On 2026-12-15, the unpacked Windows 11, WSLg Wayland and WSLg XWayland consumers matched all 28 caption profiles, including 12 with ink beyond the host. With the same fonts, the maximum current-item width difference was 0.015625 px. In the unclipped Windows LTR sample the pixel threshold counted 19 overhanging Chromium pixels and 34 native pixels. Both counts fell to zero under a host clip. The same consumers passed the 48 lifecycle profiles, 2,542 inline box comparisons, 376 hit points, 40 keyboard cases and 88 RTL width samples. The four earlier narrow layouts now meet the same width assertion as the other rows.

The tested archive contains 185 members. Its revision is `8bd61e8946f9d500f70560a62573f90fb2f24ed8` and its SHA-256 is `830c60fe78b62cedc69a0b0c1c779a5cf4ff3b3975f4b4de17ab91d49ad76550`. Both WSLg clients recorded software frames and exit 0 in `wayland-protocol/wayland.receipt.json` and `x11-protocol/x11.receipt.json` under the private current-caption evidence directory. Tab and clicks were directed to the fixture windows.

```powershell
$out = "$shared/.project-local/navigation/breadcrumb-current-caption"
node reference/breadcrumb-intrinsic.mjs "$shared/reference" "$out/browser-final" --current-caption
cargo build -j 2 --locked --manifest-path "$out/archive/fixture/Cargo.toml" --features mount-font-probe --example breadcrumb-intrinsic
& "$shared/tools/with-desktop.ps1" -Program "$env:CARGO_TARGET_DIR/debug/examples/breadcrumb-intrinsic.exe" `
  -ArgumentList @("$out/windows", '--current-caption')
node tools/compare-breadcrumb-current-caption.mjs "$shared/reference" "$out/browser-final" "$out/windows" "$out/caption-windows.json"
```

Stage the audited navigation fixture as for the host-owned batch probe. Use the same guarded Fedora Wayland and XWayland builds, the host's Arial faces and the `--current-caption` run option. Compare the two protocol reports with the same pinned Chromium capture.

## Known differences

- Breadcrumbs can replay the mounted font-ready transition when the native application supplies completion of its initial batch. Unobservable third-party registrations cannot drive that transition. The underlying font metrics still affect the chosen suffix. [Mount and font-ready boundary](#mount-and-font-ready-boundary)
- Pinned S2 passes a per-item disabled flag through to the overflow menu. Its inline breadcrumb ignores that flag if the item moves inline. Native `BreadcrumbData.disabled` applies in both positions. When all hidden items are disabled, the browser retains DOM focus on its first disabled item and native keeps focus in the popup. [Public contract](navigation-contract.md#breadcrumbs)
- Native named navigation, tree, list, list item, text and button roles carry available semantic properties. Slint 1.19.1 has no link, treegrid row, menu item or current-page role in this surface. Direct fixture input and screenshots do not verify assistive technology or announcements.
- Native paths draw the breadcrumb chevron, overflow folder and panel glyph. The tag remove mark reuses the licensed Spectrum cross from the [artwork package](artwork-contract.md). Font rasterization, geometric glyphs, popup surface and spacing contribute to per-state pixel differences.
- The browser composites captured old and new row images. Native moves the live rows and interpolates labels, chevrons and rail selection paint. The browser can briefly hold the rail during its reduced-motion root view transition handshake. Native updates its width and content together.
- A route-less SideNav row uses the control’s locale when the navigation model is installed with `menu-locale`. The packaged example exercises en-US, sv-SE and de-DE. The host supplies translated labels and handles browser-style routing modifiers and custom tag content. [Search behavior with and without collation](#sidenav-and-taggroup-printable-keys)
- The example exercises the standalone `SideNavSection` and `SideNavItemLink` through the public import. The comparison profiles use the model, which produces section headers and actionable rows directly.

macOS, native Wayland, native X11 and physical input or presentation timing require separate evidence.
