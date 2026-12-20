# NumberField held keys on WSLg

When a user holds **Space** or **Enter** on Increase and moves focus to a sibling, the original stepper still needs to see the release. Bind the [window input observer](numbers-contract.md) before dispatch. With this binding the stepper can repeat while the sibling has focus and cancel even if the release goes to the sibling.

**A held key no longer restarts Increase after a reported X11 focus loss** when the host binds `stepper-key-replayed`. The [replay regression](#retaining-focus-on-increase) passed on both WSLg protocols. Minimizing a projection can still [leave X11 focus unchanged](#where-the-result-changes).

## Retaining focus on Increase

The focused stepper originally advanced from 9 to 15 on XWayland after restoration. The input log showed a synthetic key-down followed by an ordinary press with `repeat: false`. The driver had never released the key. The [window observer](numbers-contract.md#winit-integration-in-a-downstream-application) now identifies this sequence by physical key. Both steppers consume the replay locally. An editor or host shortcut still receives its normal events.

On Fedora 44 WSLg, Slint 1.19.1, winit 0.30.13, software rendering and scale 1, the [fixed archive](https://github.com/recelilious/chrovelleaf/commit/5edbbebbbe6f50a4fe67cac2aa13f6f26342ab47) passed **8 retained-focus cases**. The driver kept the same item focused, held Space or Enter across a real deactivation, released it after restoration and pressed it once more. All runs used the light theme.

| Client | First cancellation | On return while held | After release | Next press |
| --- | --- | --- | --- | --- |
| Stock XWayland | Window loss | Replay observed, stayed at 9 | 9 | 11 |
| Extended XWayland | Synthetic release | Replay observed, stayed at 9 | 9 | 11 |
| Stock and extended Wayland | Window loss | Stayed at 9 | 9 | 11 |

The callback values were exactly **5, 7, 9, 11** in each case. Both XWayland clients delivered the real release. On both Wayland clients winit reported the Space release but omitted the Enter release. The first new Enter still worked. The stock clients also passed **12 sibling regressions** across the two protocols. On Windows the early release, late release and deactivation probe stopped at 1, 3 and 4. The two-window consumer delivered one F6 shortcut and one value callback per window.

The audited archive SHA-256 was `037dccc9a697c857f86ff15dc04330e4444a91b1f83a1ea3ec0b982fcf5772a2`. Use the [capture and verification tools](https://github.com/recelilious/chrovelleaf/tree/c67bbbc61d6cb7cd36e254c008930868be40f561/tools/linux) with this revision of the consumer.

| Fixed binary | SHA-256 on this host |
| --- | --- |
| Stock Wayland | `cbf2a328f7e23937d2854ef053be93c6deafd1b6e551940e40114e12cb02b88f` |
| Stock XWayland | `d25209e66e982241dca540ec548c8d847b1f01378796621baddd917f7ef55c94` |
| Extended Wayland | `d5971782abf742bdb81a5bf61fba0393c8ed8a1cc324682ffba532caab8b7341` |
| Extended XWayland | `e6f15240f2fcaa6233487c7fa752634cf7f3a12e88950593cb16149badf44d48` |

### Focus at the replayed key-down

An [instrumented consumer](https://github.com/recelilious/chrovelleaf/tree/184f25e8472b60a25f0361f8e205b4e025d2c3d7/examples/numbers) used the **same archive** for a second observation of the four XWayland cases. It recorded the exact focused item and the replay flag before Slint dispatched each key. All four showed Increase receiving both the synthetic press and the ordinary replay with the flag set. The real release and the next press both had the flag cleared.

| Build | Key | At cancellation | After restoration and release | Fresh press |
| --- | --- | --- | --- | --- |
| Stock | Space | 9 | 9 | 11 |
| Stock | Enter | 7 | 7 | 9 |
| Extended | Space and Enter | 9 | 9 | 11 |

Stock Enter lost focus one tick earlier. The [verifier](https://github.com/recelilious/chrovelleaf/blob/a96026cf1b6424e6c1699ea5683565e4982ed311/tools/linux/numberfield_hold_check.py) uses the value at the cancellation edge, so an earlier interruption still requires zero further changes until a fresh press.

| XWayland binary with focus logging | SHA-256 on this host |
| --- | --- |
| Stock | `97c85f3b3d0b08954a13c6b5ebeaa6f8dacafe5a8dd72030f170d73e009390d9` |
| Extended | `b839ae2cdf56c86114a05147f2b4f625ca4598dd00c1a1dfb8ec38f4bea516a7` |

## Sibling baseline before the replay fix

All 48 original sibling cases passed in the same host environment. The updated verifier also accepted the saved traces.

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

Two light-theme diagnostics ran separately on both original builds. The sibling verifier excludes these captures.

1. **Only the Windows projection minimizes.** With no test peer on XWayland, Windows reported the projection minimized and another foreground window. X11 still reported the source XID as focused, map state 2 and an empty `_NET_WM_STATE`. No winit focus loss reached the application. Holding Space advanced from the observed repeat at 7 to the limit of 15. Saturation cannot prove cancellation. Track this under [#221](https://github.com/recelilious/chrovelleaf/issues/221).
2. **The stepper keeps item focus.** In the original [#625](https://github.com/recelilious/chrovelleaf/issues/625) reproducer, Wayland stayed at 9 and XWayland reached 15. The [fixed run](#retaining-focus-on-increase) also verifies the first fresh press. A release and re-press entirely while away remain indistinguishable from an uninterrupted hold if the same key is down on return.

The probe uses injected system keys, a host-directed item transfer and actual projected window changes. Physical keyboards, standalone Linux desktops, IME interaction, other compositors and macOS remain unverified. The timings describe callback observations on this host.

## Original archive and binaries

The [instrumented downstream example](https://github.com/recelilious/chrovelleaf/tree/45d12f3256e1057729c696482a9e3f6c4b13f9bb/examples/numbers) used the [audited source archive](https://github.com/recelilious/chrovelleaf/tree/cbaa7646ea77bfe117a1b6bfb16480c6b848c2fc) with SHA-256 `6dabc1957d60856f073b34498a3ce36b019e03668436b1896c90c72d81c0d7c7`. Its library sources and native patches match the example checkout. Three TSV inputs required by the compiled fixture were copied from the example into each external consumer. The [preparation fix](https://github.com/recelilious/chrovelleaf/commit/ff0e10634aacc5e77ab9db16456b7b7ff76cd626) now does that automatically.

| Binary | SHA-256 on this host |
| --- | --- |
| Stock Wayland | `765921d64e1ae7fc63875a25b01aa7151a9b2bd33aecd3ac7a9b37ca5f46eba4` |
| Stock XWayland | `35e1876e48185609aa31b87669bd6aaf3cc0f72c4e04ddbe0429e46fd10ca797` |
| Extended Wayland | `625b074efa3f7682ca05283e6f70ced303d1e60a6b205461fd0b8c4f9e32919e` |
| Extended XWayland | `45d6a3b15fc3d3bdc2c97a03bd6cb1afb5effe904c2b4b518069687dba796fdf` |

## Reproduce the comparison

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

For the **retained-focus regression**, append `--retain-stepper` to **both** Python commands and use a fresh output directory. Use the consumer with focus logging for the current XWayland verifier. It requires the focused Increase stepper, a synthetic press, an ordinary press before driver release, a real release and exactly one new step on the fresh press. A missing replay fails the check.

For the separate projection-only diagnostic, append `--projected-only` to the XWayland capture command. Inspect `rows.json`, `hold.tsv`, `winit.log` and `rail-actions.jsonl` under `capture`. This mode has no pass verdict.
