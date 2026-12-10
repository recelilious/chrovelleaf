# Verify a packaged application on Fedora

Build the `public-api` example from a retained Cargo archive. It opens a winit window, visits all 20 control families and checks a rendered marker on each page. The verifier builds one Wayland executable and one X11 executable. Each run uses either the two WSLg displays or a private Weston and Xvfb pair. [Fedora setup](linux-wslg.md#provision-fedora) · [Private display prerequisites](linux-servers.md#provision-and-run)

## Keep the archive and display records together

Run the current verifier from the repository root in the Fedora session. Set `archive` to the verified crate and `private` to the main checkout's ignored `.project-local` directory. The archive must match the checkout's distribution inventory and generated assets. Use the [source audit](distribution.md#reproduce-the-source-audit) to check a retained file. Keep the build and log directories outside `/tmp` because the private servers mount their own temporary filesystem.

```bash
export CARGO_TARGET_DIR="$HOME/.cache/chrovelleaf/linux-public-consumer"
run=$(mktemp -d "$private/public-api.XXXXXX")
node tools/check-consumer-package.mjs --archive "$archive" \
  --example public-api --features public-api \
  --wslg --require-exit --wslg-logs "$run/projected"
node tools/check-consumer-package.mjs --archive "$archive" \
  --example public-api --features public-api --linux-servers "$run/private"
```

Use the [desktop guard](desktop-tests.md) for the projected run. Each command needs a new output directory. For both commands above, the verifier checks that each client exited successfully, logged every family once in order and reached the final Collection assertion. It writes `source-audit.json` after both protocols pass.

1. Compare the SHA-256 in each `source-audit.json` with the original crate.
2. Inspect `wayland/wayland.receipt.json` and `x11/x11.receipt.json` alongside the client logs. Each receipt records the executable digest, server, connected socket, window, software frame and completion mode.
3. Look for `require-exit` and exit code 0. A WSLg run without `--require-exit` can stop after its first frame. That mode skips the page checks.

## Reproduce the original private display run

From PowerShell, set `$mainCheckout` to the main project checkout. Set `private` inside the command to the Fedora path of that checkout's ignored `.project-local` directory. Run the command from the worktree for this check. `CARGO_TARGET_DIR` keeps the staged executable outside the private `/tmp` mount. Run without `-Desktop` to leave the desktop input lock available.

```powershell
$command = @'
set -euo pipefail
test "$(id -u)" -ne 0
private=/mnt/e/path/to/chrovelleaf/.project-local
revision=2e668893f10d90a67a88286c564cce9bc050896c
archive="$private/distributions/$revision/chrovelleaf-0.1.0.crate"
printf '%s  %s\n' 0902266bedcf6674c428805056f6723b396c6da0b3542b21143019e38fcc81b7 "$archive" | sha256sum -c -
export RUSTUP_TOOLCHAIN=1.96.0
export CARGO_TARGET_DIR="$HOME/.cache/chrovelleaf/linux-public-consumer"
mkdir -p "$private/linux-public-consumer"
run=$(mktemp -d "$private/linux-public-consumer/run-XXXXXX")
node tools/check-consumer-package.mjs --archive "$archive" \
  --example public-api --features public-api --linux-servers "$run/protocols"
'@
& (Join-Path $mainCheckout tools/with-linux.ps1) -Worktree $PWD -Command $command
```

The verifier audits and extracts the supplied archive, rewrites the standalone fixture's Chrovelleaf dependency to the extracted crate, and builds with the fixture lockfile. It selects one Slint winit protocol per build. The existing `--linux-servers … --divider-reference …` form still runs the separate Divider comparison.

The private-server probe requires a socket connection, window evidence, software frames and a clean client exit. The current public API fixture checks a snapshot marker and the initialization events from the actual controls on each page. It requires 136 unique component instances. ListView reads the row key from its bound `Collection`, bringing the total to 137 scoped imports. Older runs checked the page markers and counted names in the generated page model.

## Local results

On 2026-12-02, the 150-file archive above passed on Fedora 44 x86-64 under WSL2 kernel `6.6.114.1-microsoft-standard-WSL2`. The Linux queue ran the checks as an ordinary Fedora user with Rust 1.96.0 and Slint 1.19.1. Both servers provided a private virtual 1920 × 1440 display. The 810 × 490 logical-pixel fixture used Slint scale factor 1 and `C.UTF-8`.

| Server | Protocol and window evidence | Fixture result |
| --- | --- | --- |
| Weston 15.0.1 headless with Pixman | The Wayland client connected to the private socket, committed a shared-memory buffer on the configured top-level surface, and received its compositor frame callback. Slint reported software rendering and a nonzero frame count. | All 20 expected page markers matched in order. All 136 component instances and the Collection row binding passed. Client exit status 0. |
| X.Org Xvfb 21.1.26 | The X11 client connected to the private `:93` socket on standalone X.Org. The server lacked the `XWAYLAND` extension, and the traced client's window reached `IsViewable`. Slint reported software rendering and a nonzero frame count. | All 20 expected page markers matched in order. All 136 component instances and the Collection row binding passed. Client exit status 0. |

The protocol logs under the selected artifact directory preserve the per-client and server observations. Page marker assertions use the Slint client snapshots. The server observations establish a drawable surface and frames through each virtual protocol. WSLg projection has [separate verification](release-verification.md#downstream-public-api-smoke). Physical Linux displays, compositor presentation timing, physical input latency, desktop accessibility, and per-component parity remain outside this check.
