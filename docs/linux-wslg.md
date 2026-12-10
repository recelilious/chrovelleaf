# Fedora WSLg protocol smoke

This check exercises a Slint window through both WSLg client transports. The standalone fixture in [tools/linux/fixture](../tools/linux/fixture) pins Slint 1.19.1, winit 0.30.13 and softbuffer 0.4.8 through its Cargo lock. It selects the winit backend and the Slint software renderer and enables system fonts and accessibility support.

## Provision Fedora

From Windows PowerShell, confirm the existing `FedoraLinux-44` distribution is WSL2 and that WSLg is installed. Open the distribution from an interactive Windows desktop session.

```powershell
wsl --list --verbose
wsl --version
wsl --distribution FedoraLinux-44
```

Use the repository root inside Fedora. Install [rustup](https://rustup.rs/) first if it is missing. The provisioning script uses sudo for Fedora RPMs and installs the Rust 1.96.0 toolchain as the current user. The font is DejaVu Sans from Fedora.

```bash
bash tools/linux/provision-fedora.sh
```

## Reproduce both runs

Use the WSLg-provided `DISPLAY`, `WAYLAND_DISPLAY` and `XDG_RUNTIME_DIR`. When Slint 1.19.1 detects WSL with both winit protocols compiled in, it forces X11 even if `DISPLAY` is unset. Build the same fixture once per protocol to exercise both paths. [Slint winit source](https://github.com/slint-ui/slint/blob/v1.19.1/internal/backends/winit/lib.rs#L509-L528)

```bash
export CARGO_TARGET_DIR="$HOME/.cache/chrovelleaf/linux-smoke"
(
    set -e
    for protocol in wayland x11; do
        cargo +1.96.0 build --locked --features "$protocol" \
            --manifest-path tools/linux/fixture/Cargo.toml
        python3 tools/linux/smoke.py "$protocol" -- "$CARGO_TARGET_DIR/debug/chrovelleaf-wslg-fixture"
    done
)
```

The harness unsets the other protocol's display variables for each launch. It requires a successful Unix-domain `connect` to the selected WSLg-projected socket and evidence of a drawable top-level window.

- For **Wayland**, the client must acknowledge configuration on the `xdg_surface` for the toplevel and attach and commit a `wl_shm` buffer on the corresponding `wl_surface`.
- For **X11**, the server must advertise the `XWAYLAND` extension. `xprop` and `xwininfo` must identify an `IsViewable` window owned by the traced client PID.
- On **both paths**, Slint itself must report `Backend: software` and emit a frame report. The diagnostic starts reporting after the first frame and uses lazy refresh. [Slint software renderer](https://github.com/slint-ui/slint/blob/v1.19.1/internal/renderers/software/api.rs#L210-L217) · [Slint rendering metrics](https://github.com/slint-ui/slint/blob/v1.19.1/internal/core/graphics/rendering_metrics_collector.rs#L117-L134)

The harness closes the client after collecting evidence or reaching the timeout. It prints a private local directory for the connection trace and client output. Check these logs for missing-library or display errors. The smoke run sends no mouse or keyboard input.

### Missing Wayland runtime directory

If WSLg exposes its socket but the user's runtime directory is missing, use a private directory for the client. Set `binary` to a Wayland-only executable and `private` to the main checkout's ignored `.project-local` directory. The loop above leaves the X11 build at the shared executable path, so rebuild with `--features wayland` if reusing that fixture.

```bash
python3 - "$binary" "$private" <<'PY'
import os, subprocess, sys, tempfile
from pathlib import Path

socket = Path("/mnt/wslg/runtime-dir/wayland-0")
if not socket.is_socket():
    raise SystemExit("WSLg has no projected Wayland socket")
capture = Path(tempfile.mkdtemp(dir=sys.argv[2], prefix="wayland-"))
with tempfile.TemporaryDirectory() as runtime:
    (Path(runtime) / socket.name).symlink_to(socket)
    env = dict(os.environ, XDG_RUNTIME_DIR=runtime, WAYLAND_DISPLAY=socket.name)
    subprocess.run([sys.executable, "-B", "tools/linux/smoke.py", "--logs",
                    str(capture / "logs"), "--timeout", "45", "wayland", "--",
                    sys.argv[1]], env=env, check=True)
PY
```

Check that the recorded connection resolves to `/mnt/wslg/runtime-dir/wayland-0`. The runtime directory is removed after the probe. The logs and receipt remain in the capture directory. This procedure does not start a user bus or supply portal services. Verify those separately for settings and accessibility tests.

## Run an external consumer

Pass a built Linux executable directly, followed by any arguments. The app should leave a top-level window open long enough for Slint's frame report and use Slint 1.19.1's winit/software configuration. For a consumer pinned to Slint 1.19.1, build the Wayland variant with Slint default features disabled and only the Wayland winit feature enabled. Cargo feature unification can re-enable X11 through another dependency. Use `both` with a client that can honor each isolated environment from the same executable.

```bash
python3 tools/linux/smoke.py --timeout 20 wayland -- /path/to/consumer-wayland [args...]
python3 tools/linux/smoke.py --timeout 20 x11 -- /path/to/consumer-x11 [args...]
```

## Keep a receipt beside an interaction trace

Use `--logs DIRECTORY` before the protocol argument when collecting evidence for a specific run. Give the client a fresh capture directory under the main checkout's ignored `.project-local` directory, then use a new child directory for the smoke artifacts. For example, run an already-built, matching-protocol Disclosure example through the Fedora session slot with the following command.

```bash
capture=$(mktemp -d "$private/accordion-wayland.XXXXXX")
python3 -B tools/linux/smoke.py --logs "$capture/smoke" --require-exit \
    --timeout 30 wayland -- "$binary" --accordion-parts "$capture"
```

The interaction trace and captures are under `$capture`. The successful probe writes `$capture/smoke/wayland.receipt.json` alongside the raw connection trace and combined client log. Select `x11` with the X11 build for the corresponding XWayland receipt. The receipt records the traced process's loaded executable path and SHA-256, the display variable and socket connection, drawable-window and Slint software-frame evidence, and relative names for the raw logs. The digest comes from the process image after the window is observed, so an `env` launch wrapper does not replace the client's identity in the record.

With `--require-exit`, publication waits for the client's exit status 0. The default `frame-only` mode records a null `verified_exit_code` and can stop the client once the evidence is collected. Each protocol publishes its own receipt after passing. A failed protocol keeps any raw logs it produced. The harness rejects an existing log directory before launch, so retries can use a fresh capture directory and preserve the earlier run. Omit `--logs` for the original temporary-log behavior. Direct Python callers that opt in to receipts also need unused artifact names for the selected protocol, even when the directory itself already exists.

The receipt and raw logs are local evidence. Keep them out of tracked files. The frame diagnostic describes the client renderer on the projected WSLg path. Physical presentation and input timing have separate verification.

## Local evidence

To verify a standalone application from the distribution archive on both protocols, run the command below from the repository root in Fedora with Node.js installed. It packages the crate, validates its contents, extracts it outside the checkout and compiles the example against those files for each protocol. Both resulting winit/software clients passed the socket and drawable-window checks on the launch host with the theme-only consumer on 2026-12-02.

```bash
export CARGO_TARGET_DIR="$HOME/.cache/chrovelleaf/linux-smoke"
node tools/check-consumer-package.mjs --wslg
```

On 2026-12-02, the Fedora provisioning script completed on Fedora 44 x86-64 with Rust 1.96.0, GCC 16.0.1 and Fontconfig 2.17.0. The host ran Windows 11 build 26200.8655, WSL 2.7.3.0, kernel `6.6.114.1-microsoft-standard-WSL2` and WSLg 1.0.73. WSLg used Weston 9.0.0 with its RDP backend. The X server advertised `XWAYLAND` and reported X.Org 24.1.6 with a 4480×1440, 96 DPI X screen. [WSLg architecture](https://github.com/microsoft/wslg#wslg-architecture-overview)

| Path | Observed protocol evidence | Slint render evidence |
| --- | --- | --- |
| Wayland | `wayland-0` resolved to `/mnt/wslg/runtime-dir/wayland-0`. The traced client connected and committed a 320×160 shared-memory buffer on its configured top-level surface. | Debug build reported software and a rendered frame. |
| X11 | `DISPLAY=:0` resolved through `/tmp/.X11-unix/X0` to `/mnt/wslg/.X11-unix/X0`. The traced client connected and its own X11 window reached `IsViewable`. | Debug build reported software and a rendered frame. |

The fixture reported scale factor 1 and 320×160 physical pixels on both paths. It requested DejaVu Sans Regular with `C.UTF-8` set by the harness. These runs cover window startup, protocol, and client-side rendering. Host presentation timing, native Linux compositor behavior, input, clipboard, popup placement, IME, accessibility behavior, and component parity remain unmeasured here.

Use the [isolated Fedora display server procedure](linux-servers.md) to test Weston headless and standalone Xvfb.

Use the [Fedora indicator preference fixture](linux-indicator-portal.md) to test the installed desktop portal and indicator paint with an external consumer on both projected protocols.

## Queue tests from Windows

Run `tools/with-linux.ps1` from PowerShell 7. Worktrees share a Fedora session slot for builds that prepare a live fixture and for window tests. An additional `-BuildOnly` slot can run an independent compilation while the session slot is occupied. It sets `CARGO_TARGET_DIR` to a separate user cache at `$HOME/.cache/chrovelleaf/build-only`, and supports one build at a time. Use this slot for work such as `cargo check` that finishes without launching a client or writing into another running job's output. Add `-Desktop` only for the command that takes keyboard or pointer control.

The quota gate must be open when the helper enters either queue. If the gate becomes unavailable or stale while the helper is still queued for a Fedora slot, it releases any acquired slot and rechecks the local gate every five seconds for up to 90 seconds. It requires a fresh open gate after reacquiring the slot. Threshold and backend closures end the wait immediately with status `75`, as does a transient closure that outlasts the wait. The later system-launcher checks and the final check after acquiring the Windows desktop mutex fail immediately on any closure. For a quota pause, follow the existing checkpoint procedure. [Quota checkpoints](quota.md#dispatch-and-checkpoints)

```powershell
& ./tools/with-linux.ps1 -Worktree $PWD -Command 'export CARGO_TARGET_DIR="$HOME/.cache/chrovelleaf/linux-smoke"; node tools/check-consumer-package.mjs --wslg'
```

The default launcher uses the ordinary WSL user in FedoraLinux-44. On the launch host on December 2, the usual distro entry point stalled while the running Fedora session and WSLg remained accessible. The local fallback uses the WSL system launcher to identify the running Fedora init by filesystem identity and PID namespace. It enters that session, drops privileges to the configured Fedora user, and runs the supplied command in the specified worktree with the user's graphics sockets. It requires a running Fedora session, PowerShell 7 and util-linux. It does not restart WSL.

To select this mode on the affected host, put `{"mode":"system-launcher","distro":"FedoraLinux-44","uid":1000}` in the primary checkout's ignored `.project-local/linux-launcher.json`, substituting the real ordinary Fedora UID. Remove the setting to use the standard launcher again. During recovery, the text-field Wayland client committed a shared-memory buffer and the XWayland card window became viewable, both with Slint's software renderer.
