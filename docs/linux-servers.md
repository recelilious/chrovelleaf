# Isolated Fedora Wayland and X11 verification

This procedure builds two clients from the unpacked Cargo distribution. The standalone consumer opens its example window. The Divider matrix captures both themes and checks Tab and Shift+Tab within its own Slint window. The same archive supplies the Slint imports for both clients.

## Provision and run

Start with the [Fedora provisioning steps](linux-wslg.md#provision-fedora). Install the distribution's Weston and Xvfb packages and the tools that provide the private display environment.

```bash
sudo dnf install weston xorg-x11-server-Xvfb xorg-x11-xauth bubblewrap
```

Run from the repository root. Use the pinned [Divider reference capture](reference.md) and install the reference project's Node dependencies for the comparator. For a Git worktree, `private` should point to the main checkout's ignored `.project-local` directory and `reference` to the local browser artifacts. `NODE_PATH` may point to the main checkout's `reference/node_modules` if it already contains the dependencies.

```bash
export RUSTUP_TOOLCHAIN=1.96.0
export CARGO_TARGET_DIR="$HOME/.cache/chrovelleaf/linux-servers"
mkdir -p "$private/linux-servers"
node tools/check-consumer-package.mjs \
  --linux-servers "$private/linux-servers/run-1" \
  --divider-reference "$reference"
```

Use a fresh output directory per run. Add `--save-archive "$private/distributions/<revision>"` from a clean checkout to retain the exact tested crate and print its SHA-256. Build and execution use Slint's individual `wayland` and `x11` features. Linux WSLg continues to use `--wslg`. [Cargo verification modes](build.md#verify-the-package-archive)

Run the display-independent evidence tests with `python3 -B tools/linux/test_smoke.py`.

## What a pass requires

- The launcher starts a fresh server per invocation. Bubblewrap provides private process and network namespaces and a private `/tmp`. An owner-only `XDG_RUNTIME_DIR` supplies the Weston socket or the Xauthority file. Xvfb uses `DISPLAY=:93` inside that namespace, requires the generated Xauthority cookie, and disables TCP. Logs and captures stay in the supplied local artifact directory.
- The Wayland server log must identify Weston and show the headless backend and an enabled output. Weston starts with the Pixman software compositor. The traced client must connect to the private Wayland socket, acknowledge top-level configure and commit a shared-memory buffer to that surface. Weston must acknowledge the frame callback for that commit.
- The X11 server must identify as X.Org and expose the expected private socket. The launcher verifies that the server has no `XWAYLAND` extension. The traced client must connect and its PID must own an `IsViewable` X11 window. Xvfb renders into a virtual framebuffer.
- Both clients on each server must report the Slint software renderer and emit a nonzero frame report with Slint's full-refresh diagnostic enabled. This proves client rendering activity under the test conditions. The launcher checks for a successful exit after collecting the protocol and render evidence. The matrix must write both raw captures and succeed at its in-process focus assertions. The existing comparator checks their geometry and color against the pinned browser reference.
- The launcher shuts down its own client and server on completion or failure. It sends no system-wide mouse or keyboard input.

[Weston Fedora package](https://packages.fedoraproject.org/pkgs/weston/weston/) · [Xvfb Fedora package](https://packages.fedoraproject.org/pkgs/xorg-x11-server/xorg-x11-server-Xvfb/)

## Local results

Recorded on 2026-12-02 in Fedora 44 x86-64 under WSL2 with kernel `6.6.114.1-microsoft-standard-WSL2`, Rust 1.96.0 and Slint 1.19.1. Both virtual outputs were 1920 × 1440. Weston used a scale-1 headless output and a nominal 60 Hz mode. Xvfb used depth 24, 96 DPI and a simulated 60 Hz mode. The consumer used Slint scale 1 and the 900 × 680 logical pixel matrix used scale 2 (1800 × 1360 device pixels). The harness set `C.UTF-8`.

| Server | Consumer and matrix evidence |
| --- | --- |
| Weston 15.0.1 headless / Pixman | Both connected to the private Wayland socket and committed shared-memory buffers on their configured top-level surfaces. Weston acknowledged both frame callbacks. Slint reported software rendering and a frame. |
| X.Org Xvfb 21.1.26 | Both connected to the private X11 socket and were mapped as `IsViewable` on a standalone X server. Slint reported software rendering and a frame. |

Both matrix executions passed the 74 browser comparisons, 20 additional native cases and the Tab and Shift+Tab assertions. The expected and observed pixel deltas are in [Divider platform evidence](divider.md#local-platform-evidence).

The display servers are Fedora Linux processes in WSL2. The screen and refresh modes are virtual. Native Linux hardware and desktop compositors, DRM/KMS presentation, physical refresh and input latency, real keyboard and pointer routing, desktop IME and assistive technology remain unmeasured. [Separate WSLg evidence](linux-wslg.md#local-evidence)

Use the [archived public API procedure](linux-public-consumer.md) to exercise all 137 scoped imports on the same servers.
