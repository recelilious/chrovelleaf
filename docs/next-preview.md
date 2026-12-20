# Next preview

[Release tracking](https://github.com/recelilious/chrovelleaf/issues/11) · [Full parity backlog](release-acceptance.md) · [Published Preview 7](https://github.com/recelilious/chrovelleaf/releases/tag/v0.1.0-preview.7)

Windows is supported. Linux is in beta on the tested WSLg paths. macOS remains unsupported. This plan covers the next source preview. The published Preview 7 tag and downloads stay fixed.

## Pre-freeze fixes

All three changes passed their targeted checks and merged. The [release record](https://github.com/recelilious/chrovelleaf/issues/11#issuecomment-7881262928) identifies the merge commits. The archive audit and clean downstream runs determine whether the integrated build is ready.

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

The [acceptance index](release-acceptance.md) retains per-control gaps. In particular, keep the [DragPreview ink and sibling offsets](transfer.md#dragpreview-wrapped-text-advance), fractional Divider placement, font differences, [Switch timing under load](https://github.com/recelilious/chrovelleaf/issues/340), extreme workloads and physical presentation latency visible. Further screen-reader combinations and Linux direct row focus are follow-ups. Native Linux desktops, high-refresh displays, physical touch, mixed-DPI monitor changes and Mac runtime testing still need hardware. [Platform evidence](platform-gaps.md)

An import or startup failure, a wrong keyboard action, unintended selection or missing distribution notice found during acceptance blocks that candidate. The preview does not claim complete visual or behavior parity. Publishing to GitHub or crates.io is a separate decision.
