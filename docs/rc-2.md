# RC2 release and verification

**[Download RC2](https://github.com/recelilious/chrovelleaf/releases/tag/v0.1.0-rc.2)** · [Release notes](rc-2-release-notes.md) · [RC2 first window](https://github.com/recelilious/chrovelleaf/blob/446b57166e9ecad10dc4c1427e0b846af9a13aa3/docs/wiki/First-Window.md) · [Stable 0.1.0](release-010.md) · [Previous release](rc-1.md)

Chrovelleaf `0.1.0-rc.2` is a GitHub pre-release for Windows 11 x64. Linux remains Beta and macOS is unsupported. RC2 fixes Shift+Tab traversal across a decorative image after a custom control clears its focus. Existing RC1 imports and Cargo features remain available. No package was uploaded to crates.io.

## Frozen candidate

The public tag [`v0.1.0-rc.2`](https://github.com/recelilious/chrovelleaf/tree/v0.1.0-rc.2) points to [`02e0b35e`](https://github.com/recelilious/chrovelleaf/commit/02e0b35e532ee26d4f05ca40a08863e7935cf273), the exact source used for [downstream acceptance](https://github.com/recelilious/chrovelleaf/issues/740). All four files were published unchanged on December 27, 2026 UTC. The README inside the tag and crate predates publication. Use the [RC2 installation guide](build.md#use-the-release-archive) for these downloads.

| File | Bytes | SHA-256 |
| --- | ---: | --- |
| `SHA256SUMS` | 287 | `639c3ac9e1d7321f03d5cbdf24ea2a959f29c87f8a0fd2039ffd6daec7a899a2` |
| `chrovelleaf-0.1.0-rc.2.crate` | 1,048,830 | `8388db04470e9dc605928888fcedd6168bb8c2beee8f096e0118e15e990bb604` |
| `chrovelleaf-extended-0.1.0-rc.2-v1.tar.gz` | 1,186,551 | `d46789c60d107b77096f3c7c5c36526d6b41b2d8072e171c9de31310466c899c` |
| `source-audit.json` | 86,326 | `b7751db0a03a43ad8335481057393066b5d25eb6c50c9873182368b1c2742dd0` |

The stock package passed Cargo verification and the source audit. The extended manifest covered 49 files. On both hosts the embedded crate and audit matched the standalone files. The workspace prepared all 12 pinned inputs with fractional Divider placement and Windows Unicode packet handling enabled.

### Clean application results

Each application built offline outside the checkout with Rust 1.96.0, Slint 1.19.1, winit and software rendering. Each used its own Cargo target. We checked the dependency graph, rendered offscreen and matched the executable's SHA-256 to the live launch.

| Client | Stock | Extended | Live evidence |
| --- | --- | --- | --- |
| Windows 11 x64 | Pass | Pass | Visible HWND owned by the tested process, software frames and successful exit |
| Fedora 44 on WSLg Wayland | Pass | Pass | Projected socket connection, committed shared-memory buffer and compositor frame callback |
| Fedora 44 on WSLg XWayland | Pass | Pass | XWayland connection and a viewable X11 window owned by the tested process |

All six distinct executables imported 137 public names, mounted 136 visual controls across 20 pages in order and verified the Collection model. The lockfiles matched within each profile. All six page logs matched RC1. These logs verify traversal and instance counts. They do not measure pixels or input latency.

The Windows first-window tutorial also built from the packaged guide on Rust 1.95.0 with no initial lockfile. The first Tab probe timed out without recording foreground ownership. Diagnostic runs found the window in the background and stopped before input. The [desktop probe](../tools/check-first-window.ps1) now checks foreground ownership. On the same executable, UI Automation verified that Tab focused **Save**, Space changed it to **Saved** and the button retained its identity and keyboard focus. Only the test harness changed.

Fedora warned that the systemd user session failed to start. We used the projected WSLg sockets and staged Linux builds on a mounted Windows drive. The stock Wayland launcher reported a nonempty temporary directory during cleanup after the client exited successfully. The retained trace and receipt passed independent replay. We counted that launch once.

The only stock file that changed since the [development package](#development-package) was Cargo's revision metadata. The extended bundle changed its README revision links and embedded crate and audit. All tools, patches, licenses and pins matched. We reused the focused NumberField, static API and version checks below.

[Stock procedure](release-verification.md#run-a-retained-stock-build) · [Extended procedure](extended-workspace-verification.md#render-all-public-imports-from-an-extended-bundle) · [Compare launch records](release-verification.md#compare-saved-runs-across-clients) · [Machine-readable evidence](../project/schedule.json)

## Publication checklist

| Check | Result |
| --- | --- |
| Source identity | The remote tag, Cargo source audit and extended bundle identify the same accepted commit. |
| Public downloads | All four anonymous downloads matched the frozen sizes and SHA-256 values. The embedded stock crate, audit and bundle manifest also matched acceptance. |
| Tutorials | Both the first window and the settings panel built on Windows from the public stock download in a new Cargo application. |
| Compatibility | The stock tutorial passed on Rust 1.95.0. RC2 preserves the [existing API contract](rc1-api.md). |
| Distribution | GitHub pre-release only. See the [license and attribution guide](distribution.md). |
| Documentation | [Archived RC2 documentation](https://github.com/recelilious/chrovelleaf/tree/446b57166e9ecad10dc4c1427e0b846af9a13aa3/docs/wiki) preserves the original tutorials. The live site now follows the [stable release](release-010.md). |

The [Pages deployment](https://github.com/recelilious/chrovelleaf/commit/994a299d3f3cf5cb5dddf4f3577256e6073f5eed) used [the reviewed documentation sources](https://github.com/recelilious/chrovelleaf/tree/c0ca5960ec827e01a83d3053442b983caf9c5d03/website). Local checks covered 144 pages, 8,820 references and 137 Adobe React Spectrum demos. We matched 28 public site files and all five Wiki files to the local copies. Chrome at 1512 px in light mode and Edge at 390 px in dark mode loaded the home, first-window, NumberField, agent and platform pages. The NumberField reference demo loaded in both browsers. The native application evidence is recorded above.

## Acceptance order

1. Fix the reverse Tab regression after a host explicitly clears its focused sibling. In the pinned Slint 1.19.1 numbers fixture, insert a visible Image between Amount and the cleared scope. The preceding eligible field must receive Shift+Tab just as it does when the scope keeps focus. Forward Tab still reaches Last. Preserve the original blur, eligibility and invalidation rules. Avoid per-frame work and new public methods.
2. Make the package guide and website checks work with both prerelease and stable versions. Distinguish published downloads from a local checkout and reject stale filenames, links and Cargo pins. Verify the stable path without making a release.
3. After both fixes, address low-risk integration issues within the existing API. Keep the stock and extended choices explicit and preserve defaults. Defer platform adapter changes that need new native event routing or provider semantics.

Use the [RC1 results](rc-1.md#frozen-candidate) for unchanged behavior. Limit new checks to the affected paths.

## Results

Both release blockers are resolved. [PR #739](https://github.com/recelilious/chrovelleaf/pull/739) contains the implementation and regression fixtures.

| Priority | Change | Evidence |
| --- | --- | --- |
| P0 | [Reverse Tab after explicit clear](numberfield-stock-tab.md#rc2-regression-with-a-decorative-image) | The RC1 probe reached Last across an image. RC2 reached Amount. The offscreen checks covered forward navigation, a newly inserted stop and invalidation. All six samples on the affected Windows desktop route matched the existing Chromium reference. |
| P0 | [Package identity](../tools/distribution/distribution.test.mjs) and [published documentation](../website/test-publication.mjs) | RC2 and simulated stable `0.1.0` setup passed. Negative cases rejected old pins, filenames and links. The site still selected RC1. All 342 output files matched the prior RC1 build byte for byte. The 144 pages passed 8,820 static checks. |
| P1 | [Choosing a runtime](build.md#choose-a-runtime) and [Windows file drops](transfer.md#incoming-windows-files) | Checked the feature flags, OLE registration lifetime, zone coordinates and rejection path against the two-zone example. Documented the existing provider and undo behavior. No input or accessibility defaults changed. |

## Development package

The local integration build at [`145d9b4e`](https://github.com/recelilious/chrovelleaf/commit/145d9b4e80cc9fdbd03d546c470579e6f6dc1e87) passed the source audit. The stock archive retained the same 189 member paths as RC1. Its SHA-256 matched the crate inside the extended bundle, prepared with the RC1 divider placement and Windows Unicode packet options. The static compatibility check against `85367d70` retained 320 Slint exports, 5,230 Slint signatures and 16 Cargo feature entries.

The only changed runtime source in the archive is `src/numeric_window_input.rs`. New type checks run during reverse traversal from a saved scope. No paint, layout, scrolling or ordinary typing paths changed. No performance benchmark or full downstream acceptance run was repeated.

## Remaining boundaries

- Unknown custom items and fields wholly outside a Flickable can still fall back to ordinary Tab traversal. The decorated desktop route was checked on Windows x64 in light mode. Linux, macOS and physical keyboard coverage did not change.
- Stock Slint can omit fully clipped ActionBar controls. The extended workspace retains the original nodes during exit. Neither profile adds UI Automation Table or TableItem patterns or the AT-SPI Table interface. Keep these limits visible to consumers.
- Windows 11 x64 is supported. Linux remains Beta. Physical Linux desktops and macOS were unavailable. macOS remains unsupported.
