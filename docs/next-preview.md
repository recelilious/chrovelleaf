# Preview 8 release and verification

[Release tracking](https://github.com/recelilious/chrovelleaf/issues/11) · [Full parity backlog](release-acceptance.md) · [Published Preview 7](https://github.com/recelilious/chrovelleaf/releases/tag/v0.1.0-preview.7)

**[Download Preview 8](https://github.com/recelilious/chrovelleaf/releases/tag/v0.1.0-preview.8)** · [SHA-256 checksums](https://github.com/recelilious/chrovelleaf/releases/download/v0.1.0-preview.8/SHA256SUMS)

All six downstream checks passed on the [frozen source at `3d3ed4f7`](https://github.com/recelilious/chrovelleaf/commit/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a). The four public downloads match the files retained for acceptance.

## Use the candidate

The [first-window guide](build.md#build-the-first-window) pins this revision under `[build-dependencies]`. Keep Slint and `slint-build` at `=1.19.1`.

```toml
chrovelleaf = { git = "https://github.com/recelilious/chrovelleaf", rev = "3d3ed4f76a6848f28ac4eca8c3fbcc231647761a", default-features = false }
```

For the exact inputs used in acceptance, choose one of the following archives. Both previews use the same filenames. Check the [file sizes and SHA-256 digests](https://github.com/recelilious/chrovelleaf/issues/11#issuecomment-7881449331) and use a fresh directory.

| Choose | When to use it |
| --- | --- |
| Stock crate | Start here for a regular Slint application. Run `tar -xf chrovelleaf-0.1.0.crate` in the parent of your application directory. In the dependency above, replace `git` and `rev` with `path = "../chrovelleaf-0.1.0"`. |
| [Extended kit](extended-workspace.md) | Use `chrovelleaf-extended-0.1.0-v1.tar.gz` for the additional native accessibility and overlay behavior. It includes the same crate, the preparation tools, fractional Divider placement and Windows Unicode keyboard packet support. |

## Downstream results

The [acceptance record](https://github.com/recelilious/chrovelleaf/issues/11#issuecomment-7881668893) covers six external applications built from the frozen archives. Each ran with winit and the software renderer, rendered the same 20 pages, mounted 136 controls, verified the `Collection` binding and exited successfully.

| Platform | Stock | Extended | Observed on this candidate |
| --- | --- | --- | --- |
| Windows 11 x64 · **Supported** | Pass | Pass | Both processes owned visible windows. In the first-window example Tab focused **Save** and Space changed it to **Saved** without losing focus. |
| Fedora 44 · WSLg Wayland · **Beta** | Pass | Pass | Wayland socket, buffer and frame callback. |
| Fedora 44 · WSLg XWayland · **Beta** | Pass | Pass | X11 socket and mapped client window. |
| macOS · **Unsupported** | Untested | Untested | Earlier Intel and Apple Silicon compile checks only. |

The integrated Windows checks also covered [keyed ListView row focus](listview-windows-row-focus.md) and the [ActionBar example’s focus fallback](action-bar-restoration-anchor.md). On each WSLg path, a rejected AT-SPI `SelectChild(0)` request left focus on Copy, kept the selection empty and emitted no selection change. The platform rows above exclude virtual displays tested on older builds.

## Pre-freeze fixes

All three changes passed their targeted checks and merged. The [release record](https://github.com/recelilious/chrovelleaf/issues/11#issuecomment-7881262928) identifies the merge commits. The first packaging attempt caught a missing guide link. [PR #593](https://github.com/recelilious/chrovelleaf/pull/593) corrected it before the freeze.

| Risk | Passing result |
| --- | --- |
| [Windows ListView focus](https://github.com/recelilious/chrovelleaf/pull/590) · [#585](https://github.com/recelilious/chrovelleaf/issues/585) | In each selection mode, UI Automation can focus either enabled row and cannot focus the disabled row. The focus indicator, provider and next keyboard action agree on the live key. Focus alone preserves selection. A legacy or rejecting callback cannot activate a different row, select the first row on entry or restore a retired target. Existing Rust input matches and named Slint imports still compile. |
| [Linux ListView selection](https://github.com/recelilious/chrovelleaf/pull/582) · [#580](https://github.com/recelilious/chrovelleaf/issues/580) | On both WSLg protocols, the extended ListView matches the pinned Chromium replies to individual, bulk, boundary and invalid requests. No unintended row, checkbox, focus, membership or parent-event changes occur. Real row actions still work. An unrelated single-column grid retains its own selection behavior. |
| [ActionBar keyboard traversal](https://github.com/recelilious/chrovelleaf/pull/587) · [#220](https://github.com/recelilious/chrovelleaf/issues/220) | In the collection example, removing the trigger before or during exit leaves no active row. Tab reaches After, Shift+Tab visits Item 1 then Before, and ArrowDown leaves the list untouched. A live trigger regains focus. Check the real key delivery control and the documented native wrap on Windows and both WSLg paths. This gate covers the example's restoration logic. |

Use the reviewed changes in the integrated source. Reuse a passing result when the tested version, environment and purpose agree. Record the source or artifact digest, platform, renderer and input case. A lost foreground window makes that input case inconclusive. Retry just the affected case. A documentation change does not require a new interaction run when the tested code, binary and inputs are unchanged.

## Freeze once, then verify the downloads

1. After the three fixes pass review and merge, record a clean commit, the Cargo archive, the extended bundle, the source audit and their SHA-256 digests under [#11](https://github.com/recelilious/chrovelleaf/issues/11). Check the embedded source and tool revisions, archive inventory, dependency pins, third-party notices and Inter license. Use these retained bytes throughout acceptance.
2. Stage clean consumer projects outside the checkout. Use the [stock crate](release-verification.md#run-a-retained-stock-build) and the [extracted extended kit](extended-workspace-verification.md#render-all-public-imports-from-an-extended-bundle) as the only Chrovelleaf inputs. Verify the build and runtime dependency paths and the prepared compiler. Build offline with the resolved lock. Development reference tooling must stay out of the application.
3. For each profile run one Windows, one WSLg Wayland and one WSLg XWayland client with winit and software rendering. Verify the visible window or projected socket, frame, ordered 20 pages, 136 visual controls, Collection binding and successful exit. [Compare saved runs](release-verification.md#compare-saved-runs-across-clients) per profile. Check the first-window Save action with Tab and Space on Windows and exercise the changed paths in the integrated consumer.
4. Record the candidate checks, exceptions and decision together. Count an existing matching receipt once. A failed setup or interrupted probe can resume against the same digests. A code fix requires a new candidate identity and the affected regression checks. Never attribute a previous build's launch to a changed executable.

## Track separately

**NumberField keyboard navigation** — In stock Slint, disabling the focused editor can make the next Tab or Shift+Tab start at the window boundary. The [optional host integration](numberfield-stock-tab.md) is available in development builds only. The six frozen clients did not test that sequence.

**After the freeze** — Development builds add [direct ListView focus on Linux](listview-linux-row-focus.md) and [locale-aware typeahead](collections.md#typeahead). These changes are outside the Preview 8 downloads and their six-client acceptance record.

**NumberField on XWayland** — The frozen stepper and window observer match the source that reproduced [a held key restarting after window restoration](numberfield-wslg-hold.md#retaining-focus-on-increase). The reproducer used a later development archive. The six candidate checks did not exercise this sequence. Replay protection requires the updated observer and the new `stepper-key-replayed` binding, both outside Preview 8.

**NumberField editor on Linux** — The [parked pointer comparison](numberfield-wslg-restore.md) found different focus outlines on Wayland and XWayland. The fix uses `pointer-restore-generation` in the development observer and editor. The tested archive and the fix are outside Preview 8.

The [acceptance index](release-acceptance.md) retains per-control gaps. In particular, keep the [DragPreview ink and sibling offsets](transfer.md#dragpreview-wrapped-text-advance), fractional Divider placement, font differences, [Switch timing under load](https://github.com/recelilious/chrovelleaf/issues/340), extreme workloads and physical presentation latency visible. Further screen-reader combinations and the order of Linux focus events remain open. Native Linux desktops, high-refresh displays, physical touch, mixed-DPI monitor changes and Mac runtime testing still need hardware. [Platform evidence](platform-gaps.md)

An import or startup failure, a wrong keyboard action, unintended selection or missing distribution notice found during acceptance blocks that candidate. The preview does not claim complete visual or behavior parity. Preview 8 is available as a GitHub pre-release. There is no crates.io release.
