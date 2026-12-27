# RC2 stabilization

[Tracking issue](https://github.com/recelilious/chrovelleaf/issues/734) · [Published RC1](rc-1.md)

The development target is `0.1.0-rc.2`. Keep the public documentation site on RC1 until a separate release decision. Only the following changes are in scope.

## Acceptance order

1. Fix the reverse Tab regression after a host explicitly clears its focused sibling. In the pinned Slint 1.19.1 numbers fixture, insert a visible Image between Amount and the cleared scope. The preceding eligible field must receive Shift+Tab just as it does when the scope keeps focus. Forward Tab still reaches Last. Preserve the original blur, eligibility and invalidation rules. Avoid per-frame work and new public methods.
2. Make the package guide and website checks work with both prerelease and stable versions. Distinguish published downloads from a local checkout and reject stale filenames, links and Cargo pins. Verify the stable path without making a release.
3. After both fixes, address low-risk integration issues within the existing API. Keep the stock and extended choices explicit and preserve defaults. Defer platform adapter changes that need new native event routing or provider semantics.

Use the [RC1 results](rc-1.md#frozen-candidate) for unchanged behavior. Limit new checks to the affected paths. Candidate freezing, live distribution and new platform support are separate decisions.

## Results

Both release blockers are resolved on the development branch. [PR #739](https://github.com/recelilious/chrovelleaf/pull/739) contains the implementation and regression fixtures.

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
- The next release decision is whether to freeze the candidate and verify those exact files in clean downstream applications. RC1 remains public.
