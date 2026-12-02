# Archived public API on isolated Fedora displays

This check builds the `public-api` example from one retained Chrovelleaf Cargo archive and runs it once on each of the private display servers from [issue #55](https://github.com/recelilious/chrovelleaf/issues/55). Use the [Fedora server prerequisites](linux-servers.md#provision-and-run) and the project's Linux queue. The fixture comes from [issue #90](https://github.com/recelilious/chrovelleaf/issues/90).

## Reproduce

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

The existing private-server probe requires a socket connection, window evidence, software frames, and a clean client exit. The public API fixture checks the expected page count and the `Collection` row key. Each page passes a snapshot pixel assertion before the fixture prints its marker and advances. The final assertion counts 136 unique component instances. `Collection` is a data binding, bringing the total to 137 scoped imports.

## Local results

On 2026-12-02, the 150-file archive above passed on Fedora 44 x86-64 under WSL2 kernel `6.6.114.1-microsoft-standard-WSL2`. The Linux queue ran the checks as an ordinary Fedora user with Rust 1.96.0 and Slint 1.19.1. Both servers provided a private virtual 1920 × 1440 display. The 810 × 490 logical-pixel fixture used Slint scale factor 1 and `C.UTF-8`.

| Server | Protocol and window evidence | Fixture result |
| --- | --- | --- |
| Weston 15.0.1 headless with Pixman | The Wayland client connected to the private socket, committed a shared-memory buffer on the configured top-level surface, and received its compositor frame callback. Slint reported software rendering and a nonzero frame count. | All 20 expected page markers matched in order. All 136 component instances and the Collection row binding passed. Client exit status 0. |
| X.Org Xvfb 21.1.26 | The X11 client connected to the private `:93` socket on standalone X.Org. The server lacked the `XWAYLAND` extension, and the traced client's window reached `IsViewable`. Slint reported software rendering and a nonzero frame count. | All 20 expected page markers matched in order. All 136 component instances and the Collection row binding passed. Client exit status 0. |

The protocol logs under the selected artifact directory preserve the per-client and server observations. Page marker assertions use the Slint client snapshots. The server observations establish a drawable surface and frames through each virtual protocol. WSLg projection has [separate verification](release-verification.md#downstream-public-api-smoke). Physical Linux displays, compositor presentation timing, physical input latency, desktop accessibility, and per-component parity remain outside this check.
