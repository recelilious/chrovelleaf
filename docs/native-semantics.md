# Optional native accessibility semantics

Chrovelleaf's standard Cargo archive uses stock Slint 1.19.1. Its `@chrovelleaf` import and `chrovelleaf::library_paths()` stay the same in both modes. The optional source overlay prepares an external consumer from that archive and adds semantic properties to the existing Slint winit accessibility tree. The consumer owns backend selection and uses `slint` and `slint-build` at the same version.

## Consumer contract

The extended setup must prepare one compatible set of widget, compiler and winit adapter sources for a consuming workspace. Choosing a demonstration application must select only the example UI and its dependencies. An application that combines menus, responsive panels, tables and trees must be able to use their native semantics in the same window. The stock setup must continue to compile with the original Slint sources.

An existing application can adopt the extended sources from the standalone release bundle. It supplies a Cargo config for the application's own workspace and retains the normal `@chrovelleaf` import. The development examples below use the same source preparation. [Existing workspace setup](extended-workspace.md) · [Release verification](extended-workspace-verification.md)

## Why an overlay

Stock Slint 1.19.1 has `accessible-orientation` and Boolean `accessible-checked`. Its role enumeration omits separator, heading and meter. Its compiler has no property for heading level or indeterminate checked state. Its public window API has no hook to transform the winit AccessKit tree. The unstable winit window accessor exposes the window and events, while Slint's backend retains ownership of the tree, node IDs, actions, focus and updates. A separate AccessKit provider would require ownership of those responsibilities. [Pinned Slint role definitions](https://github.com/slint-ui/slint/blob/5d235f5fbf237c74d18c1c6af4dd1821fe46acd0/internal/common/enums.rs) · [Pinned compiler properties](https://github.com/slint-ui/slint/blob/5d235f5fbf237c74d18c1c6af4dd1821fe46acd0/internal/compiler/typeregister.rs) · [Pinned winit adapter](https://github.com/slint-ui/slint/blob/5d235f5fbf237c74d18c1c6af4dd1821fe46acd0/internal/backends/winit/accesskit.rs)

The extended compiler accepts `accessible-role: separator`, `heading` and `meter`, `accessible-heading-level: int` with a positive one-based level, and `accessible-indeterminate: bool` for checkable checkboxes. It reuses `accessible-orientation: Orientation` and the existing label, ID and value properties. A mixed checkbox exposes one of three toggle states. Mixed takes precedence over the checked Boolean for its accessible state. The adapter converts heading levels to AccessKit's zero-based representation and restores one-based levels in the platform properties.

The overlay touches the Slint common role enum, compiler type register, core property enum and winit adapter. AccessKit translates roles, orientations and toggle states. Its Windows adapter additionally exposes the UIA HeadingLevel property for levels 1–9, and its AT-SPI adapter exposes the heading's `level` object attribute. Chrovelleaf Heading clamps its public level to 1–6. [Pinned AccessKit Windows adapter](https://github.com/AccessKit/accesskit/blob/f3026222559c7f5f46d8f25cb7404de68eb149f0/adapters/windows/src/node.rs) · [Pinned AccessKit AT-SPI adapter](https://github.com/AccessKit/accesskit/blob/f3026222559c7f5f46d8f25cb7404de68eb149f0/adapters/atspi-common/src/node.rs)

### ActionBar during collection exit

In Chromium 141, `Accessibility.getFullAXTree` keeps the fully clipped Copy and Clear selection buttons unignored and focusable at 150 ms of the 200 ms exit under both browser motion preferences. Copy stays focused and Enter still delivers its action. Stock Slint 1.19.1 hides the same controls from its accessibility provider when the Flickable clips their bounds, even though its key-event path keeps their focus. Native UI Automation and AT-SPI both retain the count label at that sample. [Pinned Slint AccessKit provider](https://github.com/slint-ui/slint/blob/5d235f5fbf237c74d18c1c6af4dd1821fe46acd0/internal/backends/winit/accesskit.rs) · [Pinned keyboard visibility handling](https://github.com/slint-ui/slint/blob/5d235f5fbf237c74d18c1c6af4dd1821fe46acd0/internal/core/item_tree.rs)

The optional adapter gives an explicitly tagged item the same Flickable clipping exception that Slint already uses for keyboard focus. The tag applies to the ActionBar's action group, buttons and retained label only while the collection bar is exiting. The existing provider node IDs, enabled state, bounds and callbacks remain in use. An ordinary hidden item follows the stock visibility check. Paint, hit testing and keyboard dispatch use the stock paths. Dismissal clears the tag with the retained presentation, and a stale action must produce no callback. The provider test invokes Copy while fully clipped and queries for the same controls and label after dismissal.

Use `node tools/native-semantics/prepare.mjs extended <crate> <stage> --actions` to stage the archived action example with the optional adapter. Build the staged `consumer/Cargo.toml` for the desired winit backend before acquiring the desktop lock. Run the collection probes from the [actions verification instructions](actions.md#collection-exit-accessibility), adding `-RequireLateAction` on Windows or `--require-late-action` on WSLg to check the extended provider.

An independent workspace prepared from the extended bundle retained both buttons and the count at the late sample on Windows, WSLg Wayland and WSLg XWayland. The original provider handle still invoked Copy during exit and delivered no callback after dismissal. The extended providers keep their existing platform visibility flags. UIA reported `IsOffscreen: false` and AT-SPI reported `showing` and `visible` for the clipped Copy. Stock provider exposure remains open in [issue 220](https://github.com/recelilious/chrovelleaf/issues/220). See the [bundle verification](extended-workspace-verification.md#actionbar-adapter-candidate).

The integrated downstream fixture also checks the exiting toolbar while a modal is active in the same window. [Collection ActionBar under a modal](modal-collection-action.md)

### ListView grid

The prepared distribution projects the public ListView as a grid with logical dimensions, realized rows, cells, and the existing named selection checkboxes. Focus projection follows the current row while the list's keyboard scope owns focus. Stable provider identities follow realized model keys through insertion and reorder. See the stock and prepared provider checks in the [collections guide](collections.md#grid-accessibility-comparison).

The prepared Linux transport exposes Table and TableCell over AT-SPI. Table coordinates index exposed cells, including fully clipped cells in the realized guard band. Logical row positions and the full model size remain available through attributes. A row selection change also notifies the grid while row and checkbox state continue to originate in the collection controller. [AT-SPI table query comparison](collections.md#table-interface-comparison)

S2 1.8.2 delegates these semantics to React Aria. The relevant S2 sources are `src/Divider.tsx`, `src/Content.tsx` for Heading, `src/Meter.tsx` and `src/Checkbox.tsx`. [Pinned S2 sources](https://github.com/adobe/react-spectrum/tree/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src)

## Windows event scheduling

The prepared Windows backend batches dirty accessibility tree updates and gives large batches of UI Automation toggle notifications time to drain between regular window events. A native call already running can finish before control returns to the window loop. Live provider values remain available. Small toggle batches normally send on the original path, and focus, structure and other property notifications keep their original dispatch.

When an application callback requests redraw, an eligible window without a pending Windows damage region can paint through the existing redraw handler at the current monitor cadence. Windows damage regions and ineligible windows retain the native paint path. On Windows, the prepared Skia renderer can also reuse immutable solid-color shaders by their full color value. These changes apply to prepared Windows workspaces and use the host renderer and motion settings. [Existing workspace setup](extended-workspace.md)

## Prepare a fresh consumer

Use Node.js, Cargo and `tar` from the project checkout. Fetch the locked Windows and Linux dependencies once to make the pinned patch inputs available in Cargo's registry archive cache. The installer works offline using those archives. It checks each archive's SHA-256 and recorded Git revision, and every change must match exactly one source location. It creates a new directory and leaves the Cargo cache and input Chrovelleaf archive intact.

```sh
cargo fetch --locked --manifest-path examples/consumer/Cargo.toml --target x86_64-pc-windows-msvc
cargo fetch --locked --manifest-path examples/consumer/Cargo.toml --target x86_64-unknown-linux-gnu
cargo package --locked --no-verify
node tools/native-semantics/prepare.mjs stock target/package/chrovelleaf-0.1.0.crate /tmp/chrovelleaf-stock
node tools/native-semantics/prepare.mjs extended target/package/chrovelleaf-0.1.0.crate /tmp/chrovelleaf-extended
cargo build --offline --manifest-path /tmp/chrovelleaf-stock/consumer/Cargo.toml
cargo build --offline --manifest-path /tmp/chrovelleaf-extended/consumer/Cargo.toml
```

On Windows substitute absolute scratch paths. If `CARGO_TARGET_DIR` is set, use its `package/` directory for the archive. Use a separate target directory per mode or save the first executable before building the second. Each mode generates an independent lockfile from the project's locked consumer dependency set. After the initial build resolves the path overrides, subsequent builds can use `--offline --locked`. The sample emits `chrovelleaf-native-semantics` on Linux and `chrovelleaf-native-semantics.exe` on Windows. The fixture imports public Divider, Heading, Meter and Checkbox from the archive. Stock mode uses the original archive. Extended mode applies widget changes to the extracted copy and adds Cargo path overrides to the example application's manifest.

Run the prepared example with `--combined` to open a single window containing a heading, separator, picker, compact tab panel, table and tree. Use `--menus` or `--tables` on the preparation command to stage the respective family demonstration. Each demonstration uses the same widget sources and adapters for the selected mode.

Run the prepared example with `--form-validation` to open a Form with native and ARIA validation controls. The extended editor exposes required and invalid states and a relationship to the currently visible help or error. The installer composes the form adapters with Disclosure, menus, Tabs, Table and Tree. [Form verification](form-validation-verification.md)

Use `--dates` when preparing the consumer to inspect picker popover clocks. Both providers expose the displayed bound error as a description. The optional adapter adds typed invalidity and a relation to the visible error for each editable segment in the affected clock. [Picker clock provider verification](picker-clock-validation-feedback-verification.md)

On Windows 11, a separately created Cargo application used the standard extended sources through its own workspace manifest and its own Slint and Rust entry points. In its running winit/software window, UI Automation reported the heading as Text, a Separator, the picker as Button, the compact panel as Group, Inventory as Table, Folders as Tree and its Projects child as TreeItem. Reproduce the seven name and role checks with the prepared extended example:

```powershell
$client = '<absolute path to the extended chrovelleaf-native-semantics.exe>'
$probe = (Resolve-Path tools/native-semantics/probe-combined-uia.ps1).Path
& ./tools/with-desktop.ps1 -Program pwsh -ArgumentList @('-NoProfile', '-File', $probe, '-Client', $client)
```

Fedora 44 WSL2 built the prepared example twice from the same archive, with `--no-default-features --features wayland` and `--no-default-features --features x11`. The WSLg Wayland and XWayland clients each exposed seven expected roles in their own AT-SPI tree, including a horizontal separator, a compact panel, a table, and a tree item. Both used the winit software renderer at scale 1. The checks cover the named fixture and exclude screen-reader speech and physical Linux desktops. With a separately saved executable for each protocol, run the corresponding command in the Fedora desktop test slot:

```sh
export SLINT_BACKEND=winit-software SLINT_SCALE_FACTOR=1
python3 -B tools/linux/atspi.py wayland tools/linux/atspi/combined-semantics.json /path/to/client-wayland --combined
python3 -B tools/linux/atspi.py x11 tools/linux/atspi/combined-semantics.json /path/to/client-x11 --combined
```

For responsive Tabs, bind one public `TabPanel` per key to `Tabs.effective-selected-key`, `Tabs.collapsed` through the panel's `compact` input, and `Tabs.active-panel-name` through `accessible-name`. In the extended build the existing panel node switches from tab panel to group in the compact layout. Stock keeps the tab panel role and the same child state at both widths. The adapter reads its new flag at the dedicated TabPanel role-mapping arm, alongside the other pinned changes. [Stateful panel verification](disclosure-verification.md#stateful-responsive-tabpanel)

To adopt this overlay in another application, use its patched source directories from the application's top-level Cargo manifest and set the Chrovelleaf build dependency to the prepared Chrovelleaf directory. Use the sample's `build.rs` and regular import path. Cargo applies `[patch.crates-io]` at the workspace root. Keep the resulting application lockfile and source preparation instructions together. [Cargo patch reference](https://doc.rust-lang.org/cargo/reference/overriding-dependencies.html#the-patch-section)

An optional fourth positional argument selects the candidate checkout for the consumer fixture and lockfile. `--menus` selects the Menu, Picker and ComboBox fixture and can be used with or without that checkout. See [native menu accessibility](menus-accessibility.md) for roles, actions and verification commands.

The native semantics consumer accepts `--disclosure` for a separate Disclosure and keyed Accordion fixture. See [native Disclosure accessibility](disclosure-accessibility.md) for stock and extended probes.

## Exercise a Popover in the same prepared application

The extended setup applies the Popover pointer-routing changes to the same compiler and core sources used by the accessibility adapters. Archives containing the `OverlayLayer.pointer-interactive` property receive the live Popover behavior. Older archives retain their existing exit behavior. The staged source directories include a modification notice listing the affected files. Stock mode uses the archive as supplied.

To run the combined fixture, select the consumer's overlays example when preparing a fresh destination. The fixture includes an ordinary Divider and an interactive child inside a closing Popover. The UI Automation probe can require the native separator role in the same window before invoking the child and exercising the underlying pointer targets.

```powershell
node tools/native-semantics/prepare.mjs extended $archive $destination --overlays
cargo build --offline --manifest-path "$destination/consumer/Cargo.toml" --example overlays
$exe = "$destination/consumer/target/debug/examples/overlays.exe"
./tools/with-desktop.ps1 -Program pwsh -ArgumentList @('-NoProfile', '-File', 'tools/overlay-pointer-gate/check-uia.ps1', '-Executable', $exe, '-ExpectSeparator')
```

For a Wayland-only or X11-only build, add `--no-default-features --features wayland` or `--no-default-features --features x11`. Use the Fedora desktop wrapper to invoke `python3 -B tools/overlay-pointer-gate/check-atspi.py <wayland|x11> <executable> --expect-separator`. [Popover routing contract and probe scope](popover-general-hit-testing.md)

At `c1d7f08`, the Windows downstream build used the 163-member archive with SHA-256 `bfcb3a7010cd4d4b4fdb3f31e1a488614b49e5178d02274fbbfa9407d68a12dc`. UI Automation found the named separator in the same window as the closing Popover, invoked its renamed child during exit, observed the action, then observed removal. The child reported focusable and unfocused. In a second successful run the probe checked the native window at each pointer position. The underlying controls received the real click and wheel while the child was still present. Both runs used 24× animation slowdown. Two earlier attempts that activated the title bar before dismissal lost the child before the probe could invoke it.

At `ad96b77` the independently prepared Windows consumer used the corrected hover and drop routing from PR 192. The audited archive contained 163 members with SHA-256 `4b9a64fba9847feb0ede967e033919364834b0939e404bc9049db1384a26dcbf`. The general Popover fixture exercised nested controls, scroll, reversal and reduced motion. All eight directed drag cases passed across the in-window source and backend drop paths. A stationary release after closing canceled the old negotiation. After pointer movement a rejecting target received no drop, and an accepting target received the payload and returned copy.

The same executable exposed the Divider as a UI Automation separator. The guarded desktop probe invoked the renamed Popover child, delivered a real click and wheel to the underlying controls during exit, observed child removal, and restored the foreground window and cursor. The child reported focusable and unfocused during the native probe.

On Fedora 44 after storage recovery, the same audited archive supplied separate Wayland-only and X11-only downstream builds. On both WSLg paths the AT-SPI probe found the named separator, invoked the renamed child during the 24× slowed exit, observed delivery, and confirmed removal. Both providers reported the child focused when sampled. The Wayland executable had SHA-256 `0f5e806f184600cd30ee98fc04f39685071d3d7ced77a9349d774ebfbc5cad2f` and the XWayland executable had SHA-256 `2d2c3feffb7386cf5ff83cfb90f5a8d13cde41d69d60e597858f265871585289`. The combined Fedora probe covers provider invocation and removal. The real click and wheel evidence above was collected on Windows. [General Popover acceptance](https://github.com/recelilious/chrovelleaf/issues/182)

### Form and Popover in the same application

After integrating the form validation adapter, revision `f8fbd72e16129bccb7353ea6f8a66013f34b6dd2` produced a 163-member archive with SHA-256 `8c7c7fa7748fefa1df7df5e80bee69ed1ea827f223aefe13660f106035667e2f`. The external test application added the following form beside the named Divider in the general Popover fixture. Import `Form` and `TextField` from `@chrovelleaf` in that fixture.

```slint
combined-form := Form {
    x: 446px; y: 12px; width: 180px; height: 100px;
    accessible-label: "Combination form";
    TextField {
        form-context: combined-form.field-context;
        label: "Combination title"; required: true; invalid: true;
        error-message: "Combination title required";
    }
}
```

Inspect the named editor before invoking the Popover origin. On Windows 11, UI Automation returned `IsRequiredForForm=True`, an explicit `IsDataValidForForm=False` and one `DescribedBy` element named “Combination title required”. On WSLg Wayland and XWayland, AT-SPI returned the required and invalid-entry states and one described-by relation to the same error. All three clients exposed the separator, delivered the action on the renamed child during exit and subsequently removed the child. Windows also delivered the guarded desktop click and wheel to the controls underneath. [Provider property checks](form-validation-verification.md) · [Popover probe](popover-general-hit-testing.md)

## Probe the existing native tree

On Windows, use a Visual Studio x64 Developer PowerShell. This sequence prepares and builds both consumers, saves the two executables before reusing Cargo's output path, and runs each fixture under the project's desktop mutex. Choose a fresh output directory if the consumer directories already exist.

```powershell
$out = 'E:/Dev/chrovelleaf/.project-local/native-semantics'
$env:CARGO_TARGET_DIR = 'E:/Dev/chrovelleaf/.project-local/cargo-target'
New-Item -ItemType Directory -Path $out -Force | Out-Null
cargo package --locked --no-verify
if ($LASTEXITCODE) { throw 'Failed to create the Chrovelleaf archive' }
$archive = Join-Path $env:CARGO_TARGET_DIR 'package/chrovelleaf-0.1.0.crate'
foreach ($mode in @('stock', 'extended')) {
    $dir = Join-Path $out "win-$mode"
    node tools/native-semantics/prepare.mjs $mode $archive $dir
    if ($LASTEXITCODE) { throw "Could not prepare $mode consumer" }
    cargo build --offline --manifest-path "$dir/consumer/Cargo.toml"
    if ($LASTEXITCODE) { throw "Could not build $mode consumer" }
    Copy-Item -LiteralPath "$env:CARGO_TARGET_DIR/debug/chrovelleaf-native-semantics.exe" -Destination "$out/$mode-client.exe"
}
cl /nologo /std:c++17 /EHsc /W4 tools/native-semantics/uia.cpp "/Fo$out/uia.obj" "/Fe$out/uia.exe" /link Ole32.lib OleAut32.lib Uiautomationcore.lib User32.lib
if ($LASTEXITCODE) { throw 'Could not build the UIA probe' }
foreach ($mode in @('stock', 'extended')) {
    & ./tools/with-desktop.ps1 -Program pwsh -ArgumentList @(
        '-NoProfile', '-File', 'tools/native-semantics/probe-uia.ps1',
        '-Client', "$out/$mode-client.exe", '-Probe', "$out/uia.exe", '-Mode', $mode
    )
    if ($LASTEXITCODE) { throw "$mode UIA probe failed" }
}
```

The probe finds the fixture window by process ID and title. It re-resolves the UIA root until the known ordinary Button appears or its 15-second readiness deadline expires. After that it checks the exact node counts, real UIA control types, orientations, author IDs, heading level, meter range, and checkbox state transitions through TogglePattern.

On Fedora WSLg, use the system Python and [AT-SPI probe prerequisites](linux-accessibility.md). Each run starts a private D-Bus accessibility service and attaches by PID. Build a dedicated executable per protocol using `--no-default-features --features wayland` or `--no-default-features --features x11`. Preserve each executable before building the next. The fixture uses a frameless window and winit/software.

```sh
for protocol in wayland x11; do
  /usr/bin/python3 tools/native-semantics/probe-atspi.py stock "$protocol" "/path/to/stock-client-$protocol"
  /usr/bin/python3 tools/native-semantics/probe-atspi.py extended "$protocol" "/path/to/extended-client-$protocol"
done
```

## Observations

On December 2, 2026, the host ran stock and extended external consumers on Windows 11 build 26200.8655 and Fedora 44 WSL2 with WSLg 1.0.73 and AT-SPI 2.60.6. The Cargo archive used source tree `fddbd2f444aedb43587514ebed4a362d67777f7b`, the tree merged in Chrovelleaf `fba888e`.

| Control | Stock | Extended UIA | Extended AT-SPI on Wayland and XWayland |
| --- | --- | --- | --- |
| Divider | Zero separators. Both test author IDs appear on custom UIA nodes with unspecified orientation. | Two unnamed, non-focusable Separator controls with horizontal and vertical orientation. The author IDs remain intact. | Two unnamed, non-focusable separators with horizontal and vertical states. |
| Heading | Labeled text with no heading level. | One Text control with ARIA role `heading` and HeadingLevel4. | One heading with the `level=4` object attribute. |
| Meter | A progress indicator. | ARIA role `meter` on the UIA ProgressBar control type, with read-only range `10…90` and value `42`. | Role `level-bar`, range `10…90` and value `42`. AT-SPI acknowledges a set-value request, but the value remains `42`. |
| Checkbox | Checked or unchecked. It starts unchecked with the mixed input set. | Initial ToggleState Indeterminate, then On and Off through native actions. | Initial indeterminate, then checked and unchecked through native actions. |

Hidden and skeleton headings are absent from both trees. Each probe checks the original ordinary Button and a single instance of each named element. Three fresh Windows launches per mode passed. A separate fixture with the ordinary Button renamed reached the readiness timeout and exited with code 1. The AT-SPI probe also checks one application node for the fixture PID. macOS, native Linux outside WSLg, screen-reader speech, braille output and other Slint backends were untested.

## Source and distribution

The runtime Cargo archive contains the stock Apache-2.0 Chrovelleaf sources and its existing notices. This repository holds the opt-in installer and source changes. Cargo retrieves the exact Slint 1.19.1 archives from commit `5d235f5fbf237c74d18c1c6af4dd1821fe46acd0` and AccessKit adapter archives from commit `f3026222559c7f5f46d8f25cb7404de68eb149f0`. The installer retains the source headers and Slint license files, and supplies the AccessKit Apache, MIT and Chromium license texts from the pinned revision. [Slint source license](https://github.com/slint-ui/slint/blob/5d235f5fbf237c74d18c1c6af4dd1821fe46acd0/LICENSE.md) · [AccessKit source licenses](https://github.com/AccessKit/accesskit/tree/f3026222559c7f5f46d8f25cb7404de68eb149f0)

For distributing an extended binary under Slint's GPL-3.0-only option, provide the corresponding source, including the pinned source archives, changes, notices and build instructions. An application using a different Slint license needs to satisfy its chosen terms, including the terms governing modified Slint sources and attribution. The overlay has no independently published third-party fork or replacement toolkit crate.
