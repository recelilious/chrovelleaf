# Overlays and dialogs

Issue #31 provides eleven Slint imports for in-window overlays. Render the trigger alongside application content, and declare the overlay later in the window's paint order. Slint `absolute-position` gives an anchor in window-local logical pixels. Use the public `anchor` output when the trigger is a `DialogTrigger`. The window hosts both the trigger and panel. [Native API contract](overlays-contract.md)

```slint
import { Button, Dialog, DialogTrigger } from "@chrovelleaf";

export component Example inherits Window {
    width: 640px;
    height: 440px;

    origin := DialogTrigger { x: 24px; y: 24px; label: "Open"; }
    dialog := Dialog {
        open <=> origin.open;
        heading: "Edit settings";
        restore-focus => { origin.restore-focus(); }
        focus-content-first => { done.focus(); }
        focus-content-last => { done.focus(); }

        done := Button {
            text: "Done";
            activated => { dialog.dismiss(); }
        }
    }
}
```

Place a nested overlay after its parent. Bind the parent layer's `active-layer` to false while its child is open. The parent keeps its rendered surface and the child owns keyboard dismissal and pointer interception. Closing the child restores its own origin. Supply explicit fallback focus when the original trigger may be hidden, disabled or removed. To programmatically close both layers, close the child before its parent. With arbitrary child layouts, wire the first/last focus callbacks to enabled descendants. An empty layout retains focus on the named surface. AlertDialog wires its own action endpoints.

`DialogContainer` owns a programmatic binding and exposes explicit `show()` and `dismiss()` calls. When the bound surface dismisses itself, observe its `closed(reason)` callback. State written through `open` remains silent. `TooltipTrigger` wraps a host trigger and binds its `hovered`, `focus-visible` and `pressed` signals. Bind the passive Tooltip to the state owner, and supply its text as the anchor's accessible description while showing if the anchor supports it. Tooltip adds no tab stop. For a tooltip hovered while focus is outside the wrapper, a window-level Escape handler can call `TooltipTrigger.dismiss()`.

## Runnable consumer

The example uses the same Cargo library path and Slint version as an external consumer. It uses the shared native Button and Pressable for actions, shared Heading for title layout and the shipped Spectrum cross and alert-triangle glyphs. The two shared glyphs use the existing artwork provenance and license. The information, help and notice-square artwork in this family consists of authored Slint shapes. [Shared artwork provenance](artwork-contract.md) · [Cargo consumer setup](build.md) · [Generated overlay token sources](overlays-tokens.json)

```powershell
cargo run --locked --manifest-path examples/consumer/Cargo.toml --example overlays -- --demo dialog
```

The other demo names are `alert`, `custom`, `fullscreen`, `takeover`, `popover`, `help`, `help-popover`, `container`, `tooltip` and `nested`. Use Enter or Space on the trigger, Tab and Shift+Tab within a dialog, and Escape to dismiss. In the tooltip demo, hover for 1.5 seconds or Tab to the Open button.

## Reproduction

Run the quota gate with the main checkout before each validation phase. Use the shared desktop wrapper for launches and keep the output under the main checkout's ignored `.project-local` directory. The browser uses a dedicated headless Chromium page. Native verification uses Slint WindowEvent dispatch targeting the example window.

```powershell
$project = 'E:/Dev/chrovelleaf'
$evidence = "$project/.project-local/overlays"
$env:CARGO_TARGET_DIR = "$project/.project-local/cargo-target"
node "$project/tools/quota/quota.mjs" gate $project
node tools/generate-overlay-tokens.mjs --check "$project/.project-local"
npm ci --prefix reference
node reference/overlays.mjs "$evidence/reference"
cargo build --locked --manifest-path examples/consumer/Cargo.toml --example overlays
$exe = "$env:CARGO_TARGET_DIR/debug/examples/overlays.exe"
& "$project/tools/with-desktop.ps1" -Program pwsh -ArgumentList @(
    '-NoProfile', '-File', 'tools/check-overlays-windows.ps1', '-Executable', $exe, '-Output', "$evidence/windows"
)
& "$project/tools/with-desktop.ps1" -Program powershell.exe -ArgumentList @(
    '-NoProfile', '-File', 'tools/check-overlays-uia.ps1', '-Executable', $exe
)
node tools/compare-overlays.mjs "$evidence/reference" "$evidence/windows" "$evidence/windows/comparison.json"
```

For Fedora WSLg, invoke each protocol from Windows using the same mutex. The script builds the locked consumer with the selected protocol, injects directed events, captures both scale factors and verifies a drawable winit/software window on the selected WSLg socket. [WSLg tooling](linux-wslg.md)

```powershell
foreach ($protocol in 'wayland', 'x11') {
    & "$project/tools/with-desktop.ps1" -Program wsl -ArgumentList @(
        '-d', 'FedoraLinux-44', '--cd', '/mnt/e/Dev/chrovelleaf-work/overlays', '--', 'bash',
        'tools/check-overlays-wslg.sh', $protocol, "/mnt/e/Dev/chrovelleaf/.project-local/overlays/$protocol"
    )
    node tools/compare-overlays.mjs "$evidence/reference" "$evidence/$protocol" "$evidence/$protocol/comparison.json"
}
```

The browser fixture saves settled screenshots, DOM geometry and styles in both themes at DPR 1 and 2 with a 640 × 440 CSS-pixel viewport. It also saves observations of focus, outside dismissal, alert action order, nested Escape, disabled and removed origins, and tooltip cold hover. The native fixture saves RGBA framebuffers and surface rectangles at scales 1 and 2. The comparator asserts sampled interior and modal backdrop colors and reports the geometry delta for each case. Text, shadow and arrow rasterization remain visible in the artifacts for further comparison.
