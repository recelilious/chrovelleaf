# ListView row focus through Linux AT-SPI

Spectrum 2 ListView 1.8.2 uses the React Aria GridList inside a Virtualizer. At the pinned React Aria revision, enabled rows have a DOM tab stop and a focus handler that records the focused key. A fully disabled row has no tab stop. Chromium 141.0.7390.37 forwards AT-SPI `Component.GrabFocus` as a browser accessibility focus action. The method's Boolean reply is separate from the resulting focus state. [Spectrum 2 ListView composition](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/ListView.tsx#L329) · [React Aria GridList row](https://github.com/adobe/react-spectrum/blob/740c6c5c4a717ca8c82fc4d15d199f6166cd42dc/packages/react-aria/src/gridlist/useGridListItem.ts#L374) · [React Aria focus handler](https://github.com/adobe/react-spectrum/blob/740c6c5c4a717ca8c82fc4d15d199f6166cd42dc/packages/react-aria/src/selection/useSelectableItem.ts#L201) · [Chromium Linux focus action](https://github.com/chromium/chromium/blob/141.0.7390.37/ui/accessibility/platform/ax_platform_node_auralinux.cc#L4132)

In an extended Linux application, enabled realized ListView rows now advertise native focus and dispatch requests through the existing keyed row-focus handler. The Slint view accepts a controller-managed move when the handler reports success, publishes the corresponding index and the same enabled key is current. The next key press starts from that row. Disabled and retired objects and handlers that reject or leave the index unpublished preserve the current focus. Legacy consumers use the existing direct-focus path without adopting the target as their controller's keyboard position. See the [overlay source](../tools/native-semantics/listview-grid-patches.mjs) and [ListView contract](collections.md#grid-accessibility-comparison).

## Measured behavior

The reference and prepared fixtures contain Copy and a 320 × 176 logical-pixel ListView with two enabled rows, Alpha and Charlie, and disabled Bravo between them. They use checkbox selection style. The initial selections are empty in `none`, Alpha in `single`, and Alpha plus Charlie in `multiple`. Each request starts with real provider focus on Copy in the active projected window. The reference uses a 640 × 400 viewport at DPR 1 with `en-US`. Native uses Slint 1.19.1, winit/software and scale 1.

On Fedora 44 under WSLg, Chromium gave these results on both its Wayland and XWayland clients, in all three selection modes.

| Requested row | Initially focusable | GrabFocus reply | Focus and event outcome | Next simulated key and target |
| --- | --- | --- | --- | --- |
| Alpha | Yes | `true` | Copy loses focus and the exact Alpha row gains it | Down reaches Charlie |
| Bravo | No | `true` | Copy keeps focus, with no focus event | Down keeps Copy focused |
| Charlie | Yes | `true` | Copy loses focus and the exact Charlie row gains it | Up reaches Alpha |

The checksum-verified Preview 8 client from revision `3d3ed4f76a6848f28ac4eca8c3fbcc231647761a` returned `true` and kept Copy focused in all nine cases on each backend. Its enabled rows did not advertise `focusable`. Both providers preserved the seeded rows and checkbox states. Chromium sends focus loss before focus gain. The AccessKit AT-SPI adapter sends focus gain before focus loss. The comparison requires both events from the exact objects and records the provider order.

The prepared clients repeated all nine cases on both backends with the reference's focused row and keyboard destination. Managed handlers that rejected Charlie or accepted without publishing its index kept focus on Copy. A held Charlie object was retired after removal and could no longer take focus. The legacy callback kept actual provider focus on Charlie through Arrow Up without assigning the controller a focused key. Both tests ran on Fedora 44, WSL2 kernel 6.6.114.1 and WSLg 1.0.73. Standalone Linux desktops and macOS were untested for this change. Earlier Windows UI Automation results cover the shared controller route under [issue 585](https://github.com/recelilious/chrovelleaf/issues/585).

## Repeat the comparison

1. On Fedora install the locked fixtures with `npm ci --prefix reference` and `reference/node_modules/.bin/playwright install chromium --no-shell`. The reference launch checks Spectrum 2 and Chromium against the locks. Use `LISTVIEW_REFERENCE_DIR` and `PLAYWRIGHT_BROWSERS_PATH` to reuse an existing installation of those same versions.
2. Prepare the collections example from the audited Cargo archive using the overlay tools from this checkout. Through `tools/with-linux.ps1 -BuildOnly`, build separate extended clients for `--no-default-features --features wayland` and `--no-default-features --features x11` with `--locked`. Save the executable identities and SHA-256 digests. To reproduce the original divergence, use the reviewed Preview 8 executables and verify them against their retained checksums. [Collections preparation](collections.md#grid-accessibility-comparison)
3. Keep receipts under the main checkout's ignored `.project-local` directory. Run the following shell commands from the worktree with `tools/with-linux.ps1 -Desktop -Worktree <worktree> -Command <shell command>`. Set `receipts`, `wayland_client` and `x11_client` to the Fedora paths for the receipt directory and the respective executables. Run with `strace`, Python libatspi GI bindings and the normal WSLg socket environment. Check quota before launching the sequence and between independent cases. The probe acquires a new projected window for each case and sends only the keyboard edge to the foreground window. A loss of foreground ownership makes the affected case inconclusive. Reuse completed cases with valid foreground evidence.

```bash
set -euo pipefail
export SLINT_SCALE_FACTOR=1

record() {
    local kind=$1 protocol=$2 mode=$3 row=$4
    shift 4
    local base="$receipts/$kind-$protocol-$mode-$row"
    strace -f -e trace=connect -s 180 -o "$base.connect" \
        python3 -B tools/collections/listview-table-atspi.py "$protocol" "$base.json" \
        --row-focus "$mode" "$row" "$@"
}

for protocol in wayland x11; do
    client=$wayland_client
    if [[ "$protocol" == x11 ]]; then client=$x11_client; fi
    for mode in none single multiple; do
        for row in Alpha Bravo Charlie; do
            record browser "$protocol" "$mode" "$row"
            record after "$protocol" "$mode" "$row" --mode extended --client "$client"
        done
    done
    for mode in reject-highlight unpublished-highlight legacy-highlight stale; do
        record after "$protocol" "$mode" Charlie --mode extended --client "$client"
    done
done
node tools/collections/compare-listview-row-focus.mjs "$receipts"
```

The receipt keeps the provider's process ID, requested AT-SPI object path, initial states, direct reply, actual focused path at each step, raw focus events and selection. The comparator verifies a successful display socket connection by the same PID. The trace uses `/mnt/wslg/runtime-dir/wayland-0` or `/tmp/.X11-unix/X0`, according to the client. The Windows input helper sends a simulated arrow key through the foreground WSLg window. The reference also records the active DOM element and document focus, and the prepared fixture records the controller key, selection, user change count and row actions.

To check the original divergence, call `record before` with the corresponding Preview 8 executable for each of the nine cases per protocol and add `--before` to the comparator command.
