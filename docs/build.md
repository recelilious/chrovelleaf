# Quick start

Build a native window with a **Save** button using the Chrovelleaf `0.1.2` source. You need Rust 1.95 or newer and the build tools for your target. On Windows use the MSVC toolchain with the Visual Studio C++ build tools and Windows SDK. Cargo loads Chrovelleaf from your local copy and fetches Slint 1.19.1 and its dependencies on the first build.

[Registry setup](#use-a-registry-dependency) · [Build the first window](#build-the-first-window) · [Choose a runtime](#choose-a-runtime) · [Verify a local archive](#use-the-release-archive) · [Browse components](components.md) · [Published tutorials](#published-release-documentation)

## Platform support

0.1.0 supports **Windows 11 x64** with Slint 1.19.1, winit and software rendering. The 0.1.0 stock and extended applications also passed on Fedora 44 under WSLg with Wayland and XWayland. Earlier builds ran on private Weston and Xvfb. Linux remains **Beta** and physical Linux desktops remain untested. macOS is **unsupported**, with earlier Intel and Apple Silicon compile checks only. [0.1.0 downstream results](https://github.com/recelilious/chrovelleaf/blob/main/docs/release-010.md#frozen-candidate) · [Earlier virtual display results](https://github.com/recelilious/chrovelleaf/blob/main/docs/linux-servers.md#local-results) · [Fedora build dependencies](https://github.com/recelilious/chrovelleaf/blob/main/docs/linux-wslg.md)

## Use a registry dependency

When `0.1.2` is on crates.io, use this entry under `[build-dependencies]` in place of the local path entry in the complete example below.

```toml
chrovelleaf = { version = "=0.1.2", default-features = false }
```

Keep the Slint and `slint-build` pins below. If you use a runtime feature such as `windows-host`, add a matching entry in `[dependencies]` with that feature and the same package source. For a local build or a version awaiting publication, follow the path example. The extended workspace uses the matching GitHub bundle.

## Build the first window

### 1. Create the application

Start in the parent directory of your local Chrovelleaf source. With the Cargo archive, [verify and unpack it first](#use-the-release-archive). For a source checkout, substitute the name of your checkout directory for `chrovelleaf-0.1.2` in the dependency path below. Create your application beside that directory.

```sh
cargo new --bin spectrum-example
cd spectrum-example
mkdir ui
```

In `Cargo.toml`, keep the generated `[package]` section and replace the empty `[dependencies]` table with these two tables.

```toml
[dependencies]
slint = { version = "=1.19.1", default-features = false, features = [
    "accessibility",
    "backend-winit",
    "compat-1-2",
    "renderer-software",
    "software-renderer-path",
    "software-renderer-systemfonts",
    "std",
] }

[build-dependencies]
chrovelleaf = { path = "../chrovelleaf-0.1.2", version = "=0.1.2", default-features = false }
slint-build = "=1.19.1"
```

### 2. Register the Slint library

Create `build.rs` beside `Cargo.toml` to register the packaged Slint entry file.

```rust
fn main() {
    let config =
        slint_build::CompilerConfiguration::new().with_library_paths(chrovelleaf::library_paths());
    slint_build::compile_with_config("ui/main.slint", config).expect("compile the consumer UI");
}
```

### 3. Add the controls

Create `ui/main.slint`. The window stores the saved state and passes its value to the button.

```slint
import { Button, Divider } from "@chrovelleaf";

export component AppWindow inherits Window {
    title: "Chrovelleaf example";
    width: 300px;
    height: 120px;
    property <bool> saved;
    VerticalLayout {
        padding: 16px;
        spacing: 8px;
        Button {
            text: root.saved ? "Saved" : "Save";
            activated => { root.saved = true; }
        }
        Divider {}
    }
}
```

### 4. Run the window

Use this entry point in `src/main.rs` to run the window with winit and the software renderer.

```rust
slint::include_modules!();

fn main() -> Result<(), slint::PlatformError> {
    slint::BackendSelector::new()
        .backend_name("winit".into())
        .renderer_name("software".into())
        .select()?;
    AppWindow::new()?.run()
}
```

From the application directory, run the following command.

```sh
cargo run
```

Click **Save**, or focus the button with Tab and press Space. Its label changes to **Saved**. Commit the `Cargo.lock` that Cargo creates on the first build. It records the versions of transitive dependencies for your application. Rebuild those versions with `cargo build --locked`. [Run the matching checkout examples](#run-the-checkout-examples) · [Find your next control](components.md)

### Next, edit two files

[Run the two-file editor](two-files/README.md) from this package. Move keyboard focus to the other file, activate it, then let the host change the active document. After each step, predict which buffer will receive the next edit. The [integration guide](editor-integration.md) explains why the file tree, tabs, editor and permission controls have different state.

Use the same prepared project for two optional exercises. [Live updates](two-files/updates.md) counts progress, label and status writes against a 14,600-line preview. [Control choices](two-files/choices.md) lets you send a local sample request and inspect what the host actually received.

The [component index](components.md) links to all 21 family APIs locally. Read the Markdown, source and screenshots offline. Cargo needs a populated dependency cache and an installed toolchain for an offline build. The family comparison programs, raw measurements and upstream sources live in the linked repositories.

## Use the release archive

Use `chrovelleaf-0.1.2.crate` and `SHA256SUMS` from the same release or candidate directory. In PowerShell 7, run the following from that directory.

```powershell
$archive = 'chrovelleaf-0.1.2.crate'
$entry = @(Select-String -LiteralPath ./SHA256SUMS -Pattern ('^([0-9a-f]{64}) [ *]' + [regex]::Escape($archive) + '$'))
if ($entry.Count -ne 1 -or (Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash -ne $entry[0].Matches[0].Groups[1].Value) {
    throw "Missing or incorrect checksum for $archive"
}
```

On Linux, use `sha256sum chrovelleaf-0.1.2.crate` and compare the result with that filename's entry. Once it matches, extract the archive in a working directory that does not already contain `chrovelleaf-0.1.2`. The command creates that folder beside your app directory.

```sh
tar -xf chrovelleaf-0.1.2.crate
```

Continue with [Build the first window](#build-the-first-window). If your Rust code also uses a Chrovelleaf runtime feature, use the same path and exact version in `[dependencies]`. For the optional prepared workspace, use a matching local `chrovelleaf-extended-0.1.2-v1.tar.gz`. Verify its own entry in `SHA256SUMS` and follow the README inside that bundle. [Generate the Rust API reference](distribution.md#generate-the-rust-api-reference)

## Run the checkout examples

From the root of a source checkout with package version `0.1.2`, use the example's own lockfile.

```sh
cargo run --locked --manifest-path examples/consumer/Cargo.toml
```

The stock archive includes the library used by the first-window tutorial. The repository checkout also includes the example programs. [Windows print preview example](windows-host.md#run-the-checkout-example)

## Verify the first window on Windows

For an automated check, run `cargo build --locked` in the example after its first build. In PowerShell 7, open a [source checkout](https://github.com/recelilious/chrovelleaf) on the interactive desktop. Set `$example` to the executable you built and run the following from the checkout root.

```powershell
$example = 'C:\dev\spectrum-example\target\debug\spectrum-example.exe'
./tools/with-desktop.ps1 -Program pwsh.exe -ArgumentList @(
    '-NoProfile', '-File', './tools/check-first-window.ps1', '-Fixture', $example, '-FocusWithTab'
)
```

The probe opens the example and sends Tab and Space directly to its window. UI Automation checks that Tab focuses **Save** and that the same button retains focus when its label changes to **Saved**. Omit `-FocusWithTab` to set focus through UI Automation before testing Space. [Windows probe](https://github.com/recelilious/chrovelleaf/blob/main/tools/check-first-window.ps1)

## Choose a Linux window protocol

On Fedora under WSLg, Slint 1.19.1 selects X11 when both winit protocols are compiled. The dual-protocol binary requires an accessible X server on that host. To select Wayland explicitly, replace `backend-winit` with `backend-winit-wayland` in the application manifest. Use `backend-winit-x11` for an X11-only build. Both profiles keep the same Slint source and Rust entry point.

### Verify the first window on Fedora WSLg

Earlier first-window runs changed the accessible button name from **Save** to **Saved** through AT-SPI on both WSLg protocols. The 0.1.0 stock and extended downstream applications also opened and rendered on both WSLg protocols. [Earlier first-window runs](https://github.com/recelilious/chrovelleaf/blob/main/docs/release-verification.md#source-preview-7-at-4afdc7c) · [0.1.0 downstream results](https://github.com/recelilious/chrovelleaf/blob/main/docs/release-010.md#frozen-candidate)

Build each protocol profile and keep its executable before switching profiles. From a source checkout with the Fedora desktop test dependencies, run the following in the serialized Fedora desktop session. Replace the executable path with the absolute path for that profile, and use `x11` for the XWayland build. The probe opens the application on an isolated accessibility bus, invokes **Save** and checks that the same process now exposes **Saved**. [Desktop test setup](https://github.com/recelilious/chrovelleaf/blob/main/docs/desktop-tests.md)

```sh
printf '%s\n' '[{"role":"button","name":"Save","count":1}]' > before.json
printf '%s\n' '[{"role":"button","name":"Saved","count":1},{"name":"Save","count":0}]' > after.json
python3 tools/linux/atspi.py --activate Save --after after.json wayland before.json -- /absolute/path/to/spectrum-example
```

## Choose a runtime

Start with the stock archive for the first window. Use the [extended workspace](https://github.com/recelilious/chrovelleaf/blob/main/docs/extended-workspace.md) if you need one of the behaviors in the last column. It prepares matching patched dependencies for the whole application. Both use the same `@chrovelleaf` imports.

| Interaction | Stock Slint 1.19.1 | Extended workspace |
| --- | --- | --- |
| [Undo a selection replacement and adjacent typing](https://github.com/recelilious/chrovelleaf/blob/main/docs/text-fields-verification.md#selection-replacement-history) | Two undo steps | One undo step |
| [Open a modal dialog](overlays.md) | Guard background commands. Disabled controls can remain in the accessibility tree. | Keep the guards. The provider also excludes the background during the modal. |
| [Inspect an exiting ActionBar](https://github.com/recelilious/chrovelleaf/blob/main/docs/action-bar-offscreen.md) | Fully clipped buttons can disappear before dismissal. | Retained buttons keep their identity and report offscreen until they reappear or the bar closes. |
| [Find a table cell](https://github.com/recelilious/chrovelleaf/blob/main/docs/tables-accessibility.md#adapter-limits) | Query visible row and cell labels. | Use UI Automation Grid and GridItem or AT-SPI coordinate attributes. |
| Read TableView headers on Windows | Query visible labels. | Use UI Automation Table and TableItem to find the realized row and column headers. |

Neither TableView profile exposes the AT-SPI Table interface. After scrolling a virtualized table, query the current cells again. A previous handle may now represent different data.

## Add features to your application

For one Windows window, start with the [combined host](windows-host.md). It handles menu capture loss, NumberField input and system preferences on the same event loop. In Slint, bind covered controls to the [modal eligibility rules](overlays.md). The [print preview example](windows-host.md#run-the-checkout-example) shows the two parts together. Use the individual integrations below when managing several windows or installing your own event filters.

| When you need… | What to do |
| --- | --- |
| Typography and nested themes | Import the content controls through the same library entry point. [Content and provider API](content-contract.md) |
| Progress indicators | Keep `software-renderer-path` enabled for `ProgressCircle` with the software renderer. [Indicator API](indicators-contract.md) · [Example and verification](indicators-verification.md) |
| Localized menu filtering and keyboard navigation | Add Chrovelleaf at the same revision to `[dependencies]` with its default features. Install `chrovelleaf::install_menu_logic!` after creating each window. [Menu setup](menus.md) |
| Search results in a development checkout | Enable `search-highlights` on the matching runtime dependency for [UTF-8 hit ranges](collections.md#highlight-search-results). [Password entry and scroll position](editor-c03-c05.md) only require the regular Slint import. These additions are absent from the retained 0.1.1 archive. |
| Combine menu capture, NumberField navigation and system preferences on Windows | Enable `windows-host` on the runtime dependency. [Single-window setup](windows-host.md) |
| Cancel interrupted menu presses on Windows | Enable `windows-menu-capture` on the runtime dependency. Use `WindowsMenuCapture::run` for a single window or install a guard per window. [Windows menu setup](menus.md#windows-host-capture-integration) |
| Disable ActionBar commands under a dialog | Bind `enabled` to the background's input eligibility or the guarded parent layer's `actions-enabled` output. [ActionBar binding](actions.md#actionbar-behind-a-modal) |
| Hand off Tab from a disabled NumberField | Opt in to the stock keyboard adapter. If a custom sibling clears itself, [save its Tab position first](https://github.com/recelilious/chrovelleaf/blob/main/docs/numberfield-stock-tab.md#when-the-host-explicitly-clears-a-sibling). [NumberField setup](windows-host.md) |
| Drop files into several Windows zones | Enable `windows-drop-target` with either runtime. [Route files by pointer position](transfer.md#incoming-windows-files) |
| Animated overlay dismissal | Enable the `overlay-exit-paint` runtime feature and register the window sampler. [Retained overlay paint](overlays.md#retained-exit-paint) |
| Native appearance and accessibility preferences | Enable the host preference feature in a runtime dependency. [Native host preferences](preferences.md) |
| To distribute the binary | Check the Slint license for your application and the notices for its dependencies. [Distribution guide](distribution.md#application-binaries) |

## Divider accessibility modes

The standard Cargo archive works with stock Slint 1.19.1. Divider stays out of Tab order and exposes no separator role or orientation. Enabling Slint's `accessibility` feature activates the existing native tree. The set of roles is defined by the selected Slint version.

Applications that need the separator role can opt in to the pinned native semantics overlay. It prepares a copy of the Chrovelleaf archive and patches the Slint compiler and platform adapters in the consuming workspace. Use the same `@chrovelleaf` import and `chrovelleaf::library_paths()` configuration, and keep `slint` and `slint-build` on the same patched version. The overlay extends the existing winit/AccessKit tree and has been verified on Windows UI Automation and WSLg AT-SPI over Wayland and XWayland. Follow the preparation and licensing instructions before distributing that build. [Opt-in setup and test evidence](https://github.com/recelilious/chrovelleaf/blob/main/docs/native-semantics.md) · [PR #78](https://github.com/recelilious/chrovelleaf/pull/78)

## Verify the package archive

Maintainers can reproduce the package checks from a checkout with Rust 1.95 or newer, Node 24 and `tar` on `PATH`.

<details>
<summary>Package verifier commands, fixture options and desktop probes</summary>


```sh
node tools/check-consumer-package.mjs
node tools/check-consumer-package.mjs --run
node tools/check-consumer-package.mjs --fixture artwork
node tools/check-consumer-package.mjs --content
node tools/check-consumer-package.mjs --indicators
node tools/check-consumer-package.mjs --fixture selection
node tools/check-consumer-package.mjs --fixture consumer --example divider-matrix
```

The verifier inspects the actual Cargo archive, extracts it beside a standalone fixture and builds the fixture with its lockfile. Build is the default. Select a directory under `examples/` with `--fixture`. Each fixture declares a Chrovelleaf path build dependency pointing to the checkout root. The runner redirects matching runtime, build, dev and target-specific declarations to the extracted crate and preserves their Cargo options and other dependency paths. The runner selects the fixture's only binary or Cargo's `default-run` target. Pass `--bin NAME` to select a named executable or `--example NAME` for a Cargo example target. Use Cargo-compatible `--features LIST` and `--no-default-features` when the fixture requires them.

With `--run`, the runner launches the built executable using `SLINT_BACKEND=winit-software`. The default consumer displays the dark theme and horizontal and vertical dividers, then exits after eight seconds. Pass arguments after `--` to replace the fixture's smoke arguments. Use absolute paths for input or output arguments because the executable runs from the staged fixture. Wrap Windows foreground runs in the desktop mutex. [Desktop test setup](https://github.com/recelilious/chrovelleaf/blob/main/docs/desktop-tests.md)

```powershell
& ./tools/with-desktop.ps1 -Program node -ArgumentList @(
    'tools/check-consumer-package.mjs', '--run', '--fixture', 'consumer', '--example', 'divider-matrix', '--', '--probe'
)
```

Use `--wslg` inside the provisioned Fedora distribution to build and exercise Wayland and X11 separately. The Content smoke opens a frameless window on Wayland. The `--indicators` shortcut uses the five-second compact smoke window with either `--run` or `--wslg`. `--artwork`, `--button`, `--button-trace`, `--button-matrix` and `--wslg --button-wslg-output DIRECTORY` retain their shorthand behavior. [WSLg protocol setup](https://github.com/recelilious/chrovelleaf/blob/main/docs/linux-wslg.md)

The `--preferences` shortcut launches the `native-preferences` Cargo example with that feature enabled and passes `--smoke`. [Preferences demo and comparison](preferences.md#run-the-downstream-example)

Use `--linux-servers ARTIFACTS --divider-reference REFERENCE` to build the consumer and Divider matrix for isolated Weston and Xvfb servers. [Isolated Fedora display-server setup](https://github.com/recelilious/chrovelleaf/blob/main/docs/linux-servers.md)

The archive, compilation intermediates and executable are private to each invocation. Set `CARGO_TARGET_DIR` to choose where the temporary build directories are created. Cargo still uses its registry cache and any configured compiler wrapper. Use a clean checkout and pass `--save-archive DIRECTORY` to retain a verified archive and print its SHA-256. Pass `--archive FILE` to use an already-created archive from the matching source revision. The verifier requires the same package version and distribution inventory. [Package and binary license audit](distribution.md)

</details>

## Published release documentation

Check the [latest GitHub release](https://github.com/recelilious/chrovelleaf/releases/latest) and follow the tutorial for the same version. [First window](https://recelilious.github.io/chrovelleaf/guides/first-window/) · [Settings panel](https://recelilious.github.io/chrovelleaf/guides/settings-panel/) · [Agent instructions](https://recelilious.github.io/chrovelleaf/agents/)
