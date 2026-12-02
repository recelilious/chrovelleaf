# Archived public API on isolated Fedora displays

This check builds the `public-api` example from one retained Chrovelleaf Cargo archive and runs it once on each of the private display servers from [issue #55](https://github.com/recelilious/chrovelleaf/issues/55). Use the [Fedora server prerequisites](linux-servers.md#provision-and-run) and the project's Linux queue. The fixture comes from [issue #90](https://github.com/recelilious/chrovelleaf/issues/90).

## Reproduce

From PowerShell, set `$mainCheckout` to the main project checkout. Set `private` inside the command to the Fedora path of that checkout's ignored `.project-local` directory. Run the command from the worktree for this check. `CARGO_TARGET_DIR` keeps the staged executable outside the private `/tmp` mount. The invocation does not take the desktop input lock.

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
