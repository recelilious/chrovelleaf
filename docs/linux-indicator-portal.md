# Fedora portal and indicator verification

The fixture uses the installed Fedora desktop portal, its GTK backend and `dconf-service` to drive the public `chrovelleaf::preferences::watch` API in a stock downstream Slint application. The consumer applies the snapshot to `ChrovelleafTheme.system-preferences` on the Slint UI thread. The controls are imported from the crate archive. [Native preference API](preferences.md) · [Indicator motion contract](indicators-contract.md#motion)

The runner initializes a disposable GSettings config, dconf user database and session bus before any settings or portal process starts. Xvfb provides the GTK backend with a private display. The actual indicator window runs separately on the selected projected WSLg display. The runner selects the GTK portal backend explicitly and checks the running executables behind the bus names. All setting writes target the disposable profile. The fixture does not generate keyboard or pointer input.

## Reproduce

Use the provisioned Fedora WSLg session, the repository's Rust toolchain, Node.js and Python 3. Install Fedora's `xdg-desktop-portal`, `xdg-desktop-portal-gtk`, `dconf`, `gsettings-desktop-schemas`, `dbus-daemon`, `glib2`, `fuse3`, `xorg-x11-server-Xvfb`, `xorg-x11-xauth` and the X11 diagnostics listed in the WSLg instructions. Run the complete build and test sequence through the Fedora session guard. [WSLg setup](linux-wslg.md#provision-fedora) · [Fedora session guard](linux-wslg.md#queue-tests-from-windows)

On the development host, save a stock crate archive from a clean checkout. Choose an output under the main checkout's ignored `.project-local` directory.

```powershell
cargo package --locked --no-verify --target-dir $archiveTarget
```

The archive is `$archiveTarget/package/chrovelleaf-0.1.0.crate`. Inside the guarded Fedora session, set `archive` to the corresponding mounted absolute path, `output` to a fresh local results directory and `target` to the Fedora Cargo cache. Stage the same archive for each protocol.

```bash
set -e -o pipefail
mkdir -p "$output"
for protocol in wayland x11; do
    staged="$output/$protocol-build"
    node tools/stage-portal-indicator.mjs "$archive" "$staged"
    cargo +1.96.0 build --locked --manifest-path "$staged/fixture/Cargo.toml" \
        --target-dir "$target" --no-default-features \
        --features "$protocol,indicator-portal" --example indicator-portal \
        2>&1 | tee "$output/$protocol-build.log"
    python3 -B tools/linux/indicator-portal.py "$protocol" \
        "$target/debug/examples/indicator-portal" "$output/$protocol"
done
```

The staging report is `archive.json`. It records the crate digest and source revision. Both Cargo dependencies are relocated to the extracted crate. The run produces the client and portal logs, installed service identities, binary digest, `stages.json` and renderer captures. `session.log` contains activation output and any failure. Use a fresh output directory for another attempt.

## Assertions and measurement boundaries

- Change the appearance light → dark → light and animations enabled → disabled → enabled. Check the real `Settings.Read` and `SettingChanged` replies and the corresponding public UI-thread snapshots. The preference API returns an unspecified motion value again when animations are enabled. The effective theme then allows full motion.
- Both default controls keep moving under either motion preference. Explicitly theme-bound controls stop while reduction is active and resume on restoration. With reduction active, an explicit `false` keeps moving. An explicit `true` stays stationary across reversal.
- Observe a portal signal while the fixture's UI thread is deliberately blocked. Delivery waits for the UI thread. A repeated setting write produces no motion signal or UI callback in the bounded check. A real change while the subscription is dropped leaves the bound UI at the previous value. A fresh subscription reads the new setting and applies it.
- Each paint assertion samples both control regions at three points on the ordinary Slint clock and records `Window::has_active_animations()`. A moving stage requires at least two distinct raster samples for each control. A stationary stage requires identical samples for each control. The canvas color verifies the effective appearance. The Wayland trace checks a configured shared-memory frame. The X11 path checks a client-owned viewable window on XWayland.

The fixture schedules real setting writes against running controls and takes software renderer snapshots. The controlled phase comparisons remain in the indicator matrix. Physical display timing, exact phase across a portal update, other Linux portal backends, native Linux compositors, macOS and Windows are outside this fixture. [Indicator pixel and controlled-phase matrix](indicators-verification.md)

## Observed on 2026-12-04

Fedora 44 x86-64 ran `xdg-desktop-portal` 1.22.1, `xdg-desktop-portal-gtk` 1.15.3 and `dconf` 0.49.0 on a private bus. Both WSLg 1.0.73 client paths used Rust 1.96.0, Slint 1.19.1 and winit/software at scale 1. Each path recorded eight real setting changes, nine UI-thread snapshots and 33 pairs of ProgressBar and ProgressCircle captures. Both completed the three negative cases and the runner exited successfully.

| Path | Display evidence |
| --- | --- |
| Wayland | The client used the projected `wayland-0` socket and committed a shared-memory buffer on a configured toplevel. |
| XWayland | The projected `:0` server advertised `XWAYLAND`, and the fixture's own window reached `IsViewable`. |

Both clients built and ran from crate source revision `080c9a880ba7c04dc6c91f6dad80965a02d8ee6f`, archive SHA-256 `586b497626a7a4befc57d9486f9c41e3881947a91197f53dc0a2c2830903c0c8`. The final fixture updates changed development files. The archived preference reader and indicator implementation passed as shipped.
