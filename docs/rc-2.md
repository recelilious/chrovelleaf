# RC2 stabilization

[Tracking issue](https://github.com/recelilious/chrovelleaf/issues/734) · [Published RC1](rc-1.md)

The development target is `0.1.0-rc.2`. Keep the public documentation site on RC1 until a separate release decision. Only the following changes are in scope.

## Acceptance order

1. Fix the reverse Tab regression after a host explicitly clears its focused sibling. In the pinned Slint 1.19.1 numbers fixture, insert a visible Image between Amount and the cleared scope. The preceding eligible field must receive Shift+Tab just as it does when the scope keeps focus. Forward Tab still reaches Last. Preserve the original blur, eligibility and invalidation rules. Avoid per-frame work and new public methods.
2. Make the package guide and website checks work with both prerelease and stable versions. Distinguish published downloads from a local checkout and reject stale filenames, links and Cargo pins. Verify the stable path without making a release.
3. After both fixes, address low-risk integration issues within the existing API. Keep the stock and extended choices explicit and preserve defaults. Defer platform adapter changes that need new native event routing or provider semantics.

Use the [RC1 results](rc-1.md#frozen-candidate) for unchanged behavior. Limit new checks to the affected paths. Candidate freezing, live distribution and new platform support are separate decisions.
