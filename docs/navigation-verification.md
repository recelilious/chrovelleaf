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
node tools/check-consumer-package.mjs --navigation
node reference/navigation.mjs "$shared/reference" "$evidence/reference"
cargo run --locked --manifest-path examples/navigation/Cargo.toml -- --capture "$evidence/windows"
node tools/compare-navigation.mjs "$evidence/reference" "$evidence/windows" "$shared/reference"
```

Use `npm ci` in the reference dependencies directory if the locked dependencies are absent. The browser uses Chromium 141.0.7390.37, 640 × 560 at DPR 1, Arial, sRGB, blocked external requests and reduced motion. The five profiles cover light and dark, LTR and RTL, fine and coarse input, narrow and wide layouts and disabled Breadcrumbs. The native window uses the Slint software renderer. The test sends mouse and keyboard events directly to the fixture window and does not move the system pointer. The narrow sequence covers Escape from breadcrumb overflow, branch expansion, the disabled row, retained expansion across the rail and removing a selected tag. Each renderer saves idle, expanded, rail, selected and removed images. The comparison checks shared transitions and reports differing pixels for each paired image.

## WSLg verification

In Fedora 44 WSL2, use Arial at scale factor 1. Build Wayland-only and X11-only clients independently so winit cannot silently switch protocols. The `smoke.py` probe validates the socket and top-level surface. The evidence directory can be passed to the same comparison command on Windows.

```bash
shared=/mnt/e/Dev/chrovelleaf
export CARGO_TARGET_DIR="$HOME/.cache/chrovelleaf/linux-smoke"
export SLINT_SCALE_FACTOR=1
for protocol in wayland x11; do
    node "$shared/tools/quota/quota.mjs" gate "$shared" || break
    cargo build --locked --no-default-features --features "$protocol" \
        --manifest-path examples/navigation/Cargo.toml || break
    executable="$CARGO_TARGET_DIR/debug/chrovelleaf-navigation-example"
    python3 tools/linux/smoke.py "$protocol" -- "$executable" || break
    if [ "$protocol" = wayland ]; then
        env -u DISPLAY "$executable" --capture "$shared/.project-local/navigation/wayland"
    else
        env -u WAYLAND_DISPLAY "$executable" --capture "$shared/.project-local/navigation/x11"
    fi
done
```

## Known differences

- The pinned browser fixture renders `Home`, the folder and `Details` at 200 px. At 600 px it rendered `Home` and the folder in the observed fine and coarse profiles. The native version retains the current item at every width, following the pinned source's visible-suffix rule.
- Native named navigation, tree, list, list item, text and button roles carry available semantic properties. Slint 1.19.1 has no link, treegrid row, menu item or current-page role in this surface. Direct fixture input and screenshots do not verify assistive technology or announcements.
- Native paths draw the breadcrumb chevron, overflow folder and panel glyph. The tag remove mark reuses the licensed Spectrum cross from the [artwork package](artwork-contract.md). Font rasterization, geometric glyphs, popup surface and spacing contribute to per-state pixel differences.
- The panel interpolates width and delays expanded content until the width settles. It does not reproduce React's second-stage view transitions for the row images and staggered section heading fade. The reduced-motion profiles give no evidence on compositor timing, rapid reversals or frame pacing.
- Typeahead uses Unicode lowercase prefix matching and an input buffer. Locale collation, web browser routing modifiers, richer React tag slots and automatic browser link defaults require application behavior or an additional native integration. The host may supply translated accessible, action and empty labels.

macOS, native Wayland, native X11 and physical input or presentation timing require separate evidence.
