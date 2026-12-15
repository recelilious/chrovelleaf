# Extended workspace distribution verification

Run the tests with the retained source bundle and all registry archives named in its manifest. The release bundle provides its own preparation command. The test application sources in the development checkout are inputs to the audit. The audit stages the application's files in a separate directory before using the extracted bundle.

```powershell
$env:CHROVELLEAF_TEST_EXTENDED_BUNDLE = '<absolute path to the retained bundle>'
$env:CHROVELLEAF_TEST_EXTENDED_INPUTS = '<absolute path to the fetched registry archives>'
node --test tools/native-semantics/workspace.test.mjs
```

The test checks the original bundle, deterministic retry, rejection of changed registry, bundle and prepared files, rejection of an incompatible Cargo version, and the application's build and runtime edges. It creates a standalone app and a two-member workspace with a root lock. It verifies selection by manifest and by package name. It rejects missing member edges, backend features supplied only by a sibling or by the build graph, and a compiler reached only through a runtime proc macro. The test compares each application manifest before and after preparation.

The test runs the extracted command through a directory link. On Windows it uses a junction. It first requires an incomplete preparation command to fail with usage information, then checks the actual prepared sources and Cargo configuration. On Windows with Node 24.19.0, both the standard and fractional Divider bundles passed this sequence using the library archive from `490af7a` and preparation tools from `9c79290`. [Directory link regression](https://github.com/recelilious/chrovelleaf/pull/349)

To build the native test app, extract the bundle in a separate directory and use `stage-external-app.mjs` to create the app or workspace. Set `$outside` to a directory outside the development checkout.

```powershell
$cli = "$outside/release/tools/native-semantics/workspace.mjs"
$prepared = "$outside/prepared sources"
$app = "$outside/external workspace"
node tools/native-semantics/stage-external-app.mjs workspace $app $prepared
node $cli prepare $prepared $env:CHROVELLEAF_TEST_EXTENDED_INPUTS
Push-Location $app
try {
  cargo fetch --config "$prepared/cargo-overlay.toml"
  node $cli verify $prepared "$app/Cargo.toml" --package independent-overlay-client
  cargo build --workspace --locked --offline --config "$prepared/cargo-overlay.toml"
} finally { Pop-Location }
```

Use `single` in place of `workspace` to stage a standalone package. The fixture chooses winit with software rendering and has its own entry point. On Fedora, select `--no-default-features --features independent-overlay-client/wayland` for both Cargo build and verification when preparing a Wayland-only workspace. Select `independent-overlay-client/x11` instead for XWayland. Run Fedora compilation through the guarded build slot.

After building, run the Windows UI Automation checker under the desktop guard with `-ExpectSeparator` and the actual external executable. Run `tools/overlay-pointer-gate/check-atspi.py wayland <external-executable> --expect-separator` through a guarded Fedora desktop session, passing `x11` for the XWayland build. The Windows checker verifies the native separator, keeps an accessible child live during Popover exit, and checks that the underlying controls receive the pointer click and wheel. The Fedora checker verifies the native separator and invokes the exiting child through the private AT-SPI bus.

## Render all public imports from an extended bundle

Use this check after changing an adapter or a bundled Slint patch. It builds the
[public API example](release-verification.md#downstream-public-api-smoke) as
an independent application. The example imports all 137 names, mounts 136
component instances across 20 pages and checks the Collection data separately.

Start with a [verified, extracted bundle and prepared sources](extended-workspace.md#release-bundle-contract).
Run the command from the development checkout with Node 24 and a populated
Cargo cache. Use the same prepared path you passed to the preparation command.
Choose a new output directory outside the checkout on the same drive as the
prepared sources. Its parent must already exist.

On Windows, use the default winit backend.

```powershell
node tools/native-semantics/check-public-api.mjs "$outside/release" "$prepared" "$outside/public-win"
```

On Linux, build each winit client separately.

```sh
node tools/native-semantics/check-public-api.mjs "$outside/release" "$prepared" "$outside/public-wayland" wayland
node tools/native-semantics/check-public-api.mjs "$outside/release" "$prepared" "$outside/public-x11" x11
```

The check enables `native-preferences` to exercise both the build and runtime
dependencies on Chrovelleaf. The bundle verifier checks the prepared tree,
compiler and runtime graph before Cargo builds the locked example offline.
The example draws into a software buffer. The runner checks the ordered page
log and final data assertion before writing `receipt.json`. Keep that receipt
with `pages.log`, the staged lockfile and the executable.

### Launch the same executable on a desktop

Use the output you just built locally. The launcher checks the bundle manifest,
lockfile, offscreen page log and executable against the build receipt. These
hashes detect a changed file. They cannot authenticate a downloaded executable.
Choose a fresh log directory for each run. No Cargo rebuild is involved.

On Windows, run the following command from the development checkout with
PowerShell 7 on `PATH`. The probe observes the client process's visible window,
checks the software renderer's frame report and waits for a successful exit.

```powershell
& ./tools/with-desktop.ps1 -Program node -ArgumentList @(
    'tools/native-semantics/launch-public-api.mjs',
    "$outside/release", "$outside/public-win", "$outside/live-win"
)
```

On Fedora WSLg, run the following commands in the
[serialized desktop session](desktop-tests.md). Set `outside` to the same
Linux directory as in the build step. The [Linux probes](linux-public-consumer.md)
check the projected socket and trace the executable. Wayland requires a frame
callback for a committed top-level buffer. X11 requires the XWAYLAND extension
and a viewable window belonging to the client.

```sh
for backend in wayland x11; do
  node tools/native-semantics/launch-public-api.mjs "$outside/release" \
    "$outside/public-$backend" "$outside/live-$backend" "$backend" || exit 1
done
```

Each successful run writes `native.json` alongside the local logs after the
client reports a positive frame rate, renders all 20 pages in order, checks
the Collection row and exits successfully. Keep raw logs local. For the
standard package use the [retained stock build](release-verification.md#run-a-retained-stock-build).

### Integrated check at 364b59b

On December 11, 2026, Windows 11 and Fedora 44 WSL2 produced identical files
from [364b59b](https://github.com/recelilious/chrovelleaf/commit/364b59ba8e7b36ab49d9af79cff377c3b5a68ae4).
The standard package and both extended configurations each completed the
offscreen and native checks on Windows, WSLg Wayland and WSLg XWayland.
The six extended executables also passed the launch procedure above.

| Source artifact | SHA-256 |
| --- | --- |
| Standard Cargo archive, 173 files | `68338d7d7a1202549393a94bb51bcff864ef2e1c3724a4a28cd78aa69fea39b8` |
| Extended bundle | `25b5029af8bb6b4d4758fadcd8bad39442f4b2c17750b1a2b0472da940cbcd32` |
| Extended bundle with optional Divider placement | `5d6391f2bc1a4bb4b4a246e4dfe26a67378be415e670d2ae5568f5aa1766efaa` |

The nine clients used winit and software rendering. These observations establish
import, initialization and native rendering. Per-control visual comparisons,
input behavior and display latency require separate checks. Native Linux
desktops and macOS were outside this run.

## Source and downstream checks at 036ac8a5

Windows and Fedora independently built the stock crate, the extended kit and the Divider placement kit from this revision. The three corresponding pairs were byte-identical. Each kit contains the audited stock crate, and its manifest identifies the same source and tool revision. [Artifact digests and runtime evidence](https://github.com/recelilious/chrovelleaf/issues/11#issuecomment-7649087552)

On Windows 11, the stock and extended examples each imported all 137 names, rendered 136 components across 20 pages and verified the `Collection` model. Both executables completed a visible winit/software run. A separate Cargo workspace under a Unicode path with spaces used the extended resolver, verified the selected member and built offline with its lock intact.

In that workspace, UI Automation found the native separator and invoked the Popover child during its exit animation. A mouse click and wheel reached the underlying controls, then the exiting child left the accessibility tree.

## Merged release candidate

The merged runtime at `893dc71ecd85dd6b1b2dbce9585105b135efcc4c` supplied the 164-member source archive with SHA-256 `1dc0ba4fb33fa9902c172f66bb37f9fabefef9001909caaffd7f7e2214d876e2`. The revised 24-member version 1 bundle had SHA-256 `79177a87657926d36b88f7ff16e50525c8fb9b457c4b7a6dc9b21ec6eab6afe7` in two independent assemblies. The role-specific revision changed the bundled guide and verifier. The prepared tree, workspace locks and provider-tested executable digests matched the original evidence. All 22 distribution, composition, independent workspace and license inventory tests passed with the revised bundle.

The separate `408980c` reproduction was verified against its own rebuilt bundle and the same prepared tree. The verifier rejected the app's missing runtime backend when winit and accessibility were enabled by its build dependency.

Windows 11 build 26200 built the single package, two-member workspace and stock client with locked offline Cargo. The extended builds resolved Chrovelleaf for the build helper and the application's runtime. The stock build resolved registry Slint. UI Automation verified the separator, invoked the renamed child during Popover exit and observed its removal. The underlying controls received a real click and wheel while the child remained present at 24× animation slowdown.

Fedora 44 on WSL2 verified the same prepared source digest and built the workspace for WSLg Wayland and XWayland with winit and software rendering. Both clients exposed a horizontal separator and delivered the exiting child's action through a private AT-SPI bus before removing it. The receipt includes the prepared tree, crate and workspace locks, and the executable digests. Testing covers development builds and projected WSLg. Physical Linux desktops, macOS and release-profile binaries require separate evidence. [Merged release preparation receipt](../research/extended-workspace-893dc71.json)

## Pre-merge candidate

The source archive for `816d184564fcc6dfc6601ff34d78e07c4070cc32` contained 164 members and had SHA-256 `a6c795ade0f13204a5a1eb43906395227546792ed6379eda90e2175b2d176d85`. Two independent Windows bundles contained the same 24 members and had SHA-256 `819992c83bae6b1fdc8d36821f6f6c2740603f99f6cfadad40111063e0fd8528`. Windows and Fedora verified the same prepared source tree digest from that bundle. The receipt records all seven registry archive pins, workspace lock digests, resolved edges and executable digests. [Release preparation receipt](../research/extended-workspace-816d184.json)

Windows 11 build 26200 compiled a standalone client and the two-member workspace in the development profile. Cargo resolved the prepared Chrovelleaf source for both build and runtime. The workspace lock stayed at the root. The standalone application also built with the unmodified source archive and registry Slint. Four tests passed across independent preparation, composed developer fixtures and license inventory.

Windows UI Automation found the separator in the extended workspace client, invoked the renamed child during Popover exit and observed its removal. At 24× animation slowdown, the guarded real mouse click and wheel reached the underlying controls while the child was still present. The probe restored the foreground window and cursor.

Fedora 44 on WSL2 built the two-member workspace for WSLg Wayland with winit and software rendering. The private AT-SPI bus observed a horizontal separator in the same window and delivered the exiting child's native action before removal at 24× slowdown. The Fedora probe covered semantic actions. Native pointer passage was measured on Windows. XWayland, macOS, physical Linux desktops and release-profile binaries remain outside this receipt.

## ActionBar adapter candidate

The 164-member source archive at `875d44746a7b7f4f624865e17d7a88467808cae5` has SHA-256 `c40869202c79eea0e00ba1dc77ab5c219da7d98c2e4402876c77811bd3154b64`. Two assemblies produced the same 25-member bundle, SHA-256 `9db8b254bab6e8dead0811a8785ccabc080ddd7aa562133fe3eecae6d3d8420d`. The bundle includes `action-bar-patches.mjs` in its exact inventory. The real-bundle regression prepares both workspace layouts and rejects a missing ActionBar patch module. The `893dc71` and `408980c` receipts continue to identify their own separately built candidates.

The extracted kit prepared the same source tree on Windows and Fedora. For the native ActionBar check, each host built the actions example as a member of an independent two-member workspace with a fresh root lock. Point both Chrovelleaf dependency paths at the prepared source and pass the kit's `cargo-overlay.toml` to Cargo. The kit verifier checked the selected member's compiler and runtime edge roles. The Windows, Wayland and XWayland executables passed the directed lifecycle test and the guarded late provider action test. [ActionBar candidate receipt](../research/extended-workspace-875d447.json)

## Portable release envelopes

Windows 11 and Fedora 44 on WSL2 independently assembled the same bundles with Cargo 1.96.0 and Node 24.19.0. For each candidate the complete compressed bytes matched across hosts. Each host extracted its own output and passed the independent single-package and multi-member Cargo workspace regression, including the changed-input rejection cases.

| Frozen source | Members | Bytes | Bundle SHA-256 |
| --- | ---: | ---: | --- |
| `408980c` | 24 | 820,105 | `9f9789deed4d7f10e596e8bb2407a44ae99cb6e9d17af8547f25500c64a3303c` |
| `875d447` | 25 | 823,998 | `646317311471d59d015acfb53ba73f169a178a04134a6f97bab6a7ba151b6206` |

The 25-member kit includes the ActionBar adapter. Both new containers retain every prepared source byte from their respective provider-tested kits. In each case the new assembly instructions changed the bundled README and its digest in the manifest. The release helper sets the archive metadata independently of the filesystem. Its fixture checks member modes, owner and group, timestamps, order, gzip metadata and refusal to overwrite an existing output. [Frozen revisions, payload and prepared-source digests](../research/extended-bundle-reproduction.json)

## Apple desktop graph and cross-target checks

The combined kit from `d9f7cb75` used the Divider placement and Windows Unicode packet options and was unpacked outside the development checkout. Windows x64 with Rust and Cargo 1.96.0 prepared the kit from checksum-verified cached inputs. For each Apple desktop triple, the selected member of a two-member Cargo workspace passed `resolve --offline` and locked `verify`. The normal tree connected the prepared Slint backend to crates.io `accesskit_winit` 0.34.2 and `accesskit_macos` 0.27.2. The adapter reached the prepared AccessKit consumer and core, and the host `slint-build` edge reached the prepared compiler.

An isolated workspace selected a local copy of the same `accesskit_macos` 0.27.2 package. Locked Cargo metadata reported the path source, and the verifier rejected it for both Apple triples. The existing Windows, Linux Wayland and Linux X11 target graphs also passed. These were target graph checks on Windows. [Graph and archive receipt](../research/extended-workspace-macos-d9f7cb75.json)

| Apple target | Locked and offline Cargo check on Windows | Result |
| --- | --- | --- |
| `aarch64-apple-darwin` | `cargo +1.96.0 check --locked --offline --config PREPARED/cargo-overlay.toml --package independent-overlay-client --target aarch64-apple-darwin` | Passed twice |
| `x86_64-apple-darwin` | `cargo +1.96.0 check --locked --offline --config PREPARED/cargo-overlay.toml --package independent-overlay-client --target x86_64-apple-darwin` | Passed twice |

The checks produced application Rust metadata without linking a Mac executable. No Apple SDK override was configured. Native linking, launching, VoiceOver, IME, display presentation and physical input acceptance remain open, and the macOS release status remains unsupported. [Target commands](extended-workspace.md#check-the-extended-apple-desktop-targets) · [Rust cross-compilation requirements](https://doc.rust-lang.org/rustc/platform-support/apple-darwin.html#cross-compilation-toolchains-and-c-code)
