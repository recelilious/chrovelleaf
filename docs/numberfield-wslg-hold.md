# NumberField held keys on WSLg

When a user holds **Space** or **Enter** on Increase and moves focus to a sibling, the original stepper still needs to see the release. Bind the [window input observer](numbers-contract.md) before dispatch. With this binding the stepper can repeat while the sibling has focus and cancel even if the release goes to the sibling.

**All 48 sibling cases passed** on Fedora 44 WSLg with Slint 1.19.1, winit 0.30.13 and software rendering at scale 1. Two separate XWayland checks found [limits on window restoration](#where-the-result-changes).

## What was measured

Each stock and extended client ran in light and dark themes. Each theme used both activation keys and three sequences. The test sent system key edges through the projected window. The consumer set focus on Increase, then moved it to Before after the first callback. The field started at 3, stepped by 2 and had a maximum of 15.

| Sequence | Passing observation |
| --- | --- |
| Release before 400 ms | One change to 5. No additional callback over the next 520 ms. |
| Release during repeat | The first repeat arrived on the sibling 401–416 ms after the initial change, rounded to milliseconds. No additional callback followed the release. |
| Minimize during repeat | Cancel on a reported window loss or the preceding synthetic release. Hold the key through at least 560 ms minimized and 520 ms after restoration. Before keeps focus on return. No callback until the next fresh press, which advances exactly once. |

Every cancellation occurred below the value limit. The observer logged binding generation, value and current sibling focus at each pre-dispatch edge and each change callback. This distinguishes a final tick **before** the edge from an extra change afterwards. The verifier also checks projected input replies, the loaded executable, the native socket connection, and the Wayland surface or X11 window identity.

- On Wayland, all eight deactivations stopped first at `Focused(false)`. The client recorded keyboard leave and enter for the same surface. Some driver releases did not reach winit after restoration.
- On XWayland an owned X11 peer received keyboard focus. A synthetic release came first six times, and window loss came first twice. Both events advance the repeat generation. A synthetic press followed by a non-repeating key-down was visible again on restoration. Before did not act on that key.

The [pinned browser and Windows records](numbers-verification.md#window-modality-and-blur-follow-up) use a different counter range. Compare the start, repeat, release and callback sequence. Chromium 141.0.7390.37 continued by one step during a trusted document blur in the headed clock-controlled test. Native cancellation on reported deactivation protects against a lost key-up. See Adobe's [press handling](https://github.com/adobe/react-spectrum/blob/740c6c5c4a717ca8c82fc4d15d199f6166cd42dc/packages/react-aria/src/interactions/usePress.ts) and [spin button](https://github.com/adobe/react-spectrum/blob/740c6c5c4a717ca8c82fc4d15d199f6166cd42dc/packages/react-aria/src/spinbutton/useSpinButton.ts).

## Where the result changes

Two light-theme controls ran separately on both builds. The sibling verifier excludes these captures.

1. **Only the Windows projection minimizes.** With no test peer on XWayland, Windows reported the projection minimized and another foreground window. X11 still reported the source XID as focused, map state 2 and an empty `_NET_WM_STATE`. No winit focus loss reached the application. Holding Space advanced from the observed repeat at 7 to the limit of 15. Saturation cannot prove cancellation. Track this under [#221](https://github.com/recelilious/chrovelleaf/issues/221).
2. **The stepper keeps item focus.** With a real window loss, both clients canceled the original hold. In the tested revision Wayland stayed at 9. XWayland reported a synthetic press and then a new key-down for the still-held key. Both Space and Enter restarted the focused stepper and reached 15. See [#625](https://github.com/recelilious/chrovelleaf/issues/625).

The probe uses injected system keys, a host-directed item transfer and actual projected window changes. Physical keyboards, standalone Linux desktops, IME interaction, other compositors and macOS remain unverified. The timings describe callback observations on this host.

## Reproduce the comparison

The [instrumented downstream example](https://github.com/recelilious/chrovelleaf/tree/45d12f3256e1057729c696482a9e3f6c4b13f9bb/examples/numbers) used the [audited source archive](https://github.com/recelilious/chrovelleaf/tree/cbaa7646ea77bfe117a1b6bfb16480c6b848c2fc) with SHA-256 `6dabc1957d60856f073b34498a3ce36b019e03668436b1896c90c72d81c0d7c7`. Its library sources and native patches match the example checkout. Three TSV inputs required by the compiled fixture were copied from the example into each external consumer. The [preparation fix](https://github.com/recelilious/chrovelleaf/commit/ff0e10634aacc5e77ab9db16456b7b7ff76cd626) now does that automatically.

| Binary | SHA-256 on this host |
| --- | --- |
| Stock Wayland | `765921d64e1ae7fc63875a25b01aa7151a9b2bd33aecd3ac7a9b37ca5f46eba4` |
| Stock XWayland | `35e1876e48185609aa31b87669bd6aaf3cc0f72c4e04ddbe0429e46fd10ca797` |
| Extended Wayland | `625b074efa3f7682ca05283e6f70ced303d1e60a6b205461fd0b8c4f9e32919e` |
| Extended XWayland | `45d6a3b15fc3d3bdc2c97a03bd6cb1afb5effe904c2b4b518069687dba796fdf` |

Use the [local wrappers](desktop-tests.md) with a fresh workspace. For a new snapshot, run `node tools/check-consumer-package.mjs --audit --save-archive <directory>` on a clean checkout. Set `archive` to the crate path and `stage` to a new external directory. Set `mode` to `stock` or `extended`, and `protocol` to `wayland` or `x11`. Prepare once per mode, then use separate target directories for the two builds.

```bash
set -euo pipefail
flags=()
if [[ "$mode" == extended ]]; then flags=(--divider-placement --windows-unicode-packets); fi
node tools/native-semantics/prepare.mjs "$mode" "$archive" "$stage" --numbers "${flags[@]}"
manifest="$stage/consumer/Cargo.toml"
if [[ "$mode" == extended ]]; then cargo update --offline --workspace --manifest-path "$manifest"; fi
cargo build --offline --locked --manifest-path "$manifest" --no-default-features \
  --features "$protocol,fixture,window-input" --target-dir "$stage/target-$protocol"
exe="$stage/target-$protocol/debug/chrovelleaf-numbers"
```

Run one case at a time through `tools/with-linux.ps1 -Desktop`. Use `strace`, Python 3, and on XWayland `python3-xlib`, `xprop` and `xdpyinfo`. Set `out` to a fresh private directory and `theme` to `light` or `dark`. Keep the client in the foreground during setup. The driver releases its keys on cleanup.

```bash
mkdir -p "$out"
binary_hash=$(sha256sum "$exe" | cut -d' ' -f1)
archive_hash=$(sha256sum "$archive" | cut -d' ' -f1)
strace -f -e trace=connect -s 160 -o "$out/socket.connect" \
  python3 -B tools/linux/check-numberfield-wslg-input.py "$protocol" "$exe" "$out/capture" \
  --archive "$archive" --held-stepper "$theme"
python3 -B tools/linux/numberfield_hold_check.py "$out" "$binary_hash" "$archive_hash"
```

For a separate diagnostic, append `--projected-only` on XWayland or `--retain-stepper` on either path to the capture command. Inspect `rows.json`, `hold.tsv`, `winit.log` and `rail-actions.jsonl` under `capture`. A completed capture alone makes no correctness claim.
