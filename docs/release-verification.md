# Release verification

Run the following commands at the candidate Git revision. The delivery report joins the named Slint exports to all scoped upstream controls and parts, their owning issues, and per-platform evidence. Re-export aliases count under the name used by downstream callers. Supplemental enums, theme globals and artwork stay outside the upstream count.

```sh
node tools/delivery-status.mjs
node tools/delivery-status.mjs --json
node tools/delivery-status.mjs --require-all-exports
```

The last command exits unsuccessfully while any public surface is missing. A public export can still have observable differences. Review the evidence links and the component guides for keyboard, accessibility, motion, typography and platform gaps. The report retains the separate statuses for source compilation, launch, behavior tests and reference comparison on each backend.

Build the candidate with its pinned inputs, generate the browser captures and run the local verification suite on that exact revision. Retain the `.crate` and SHA-256 after exercising an unpacked standalone application. Run the backend-specific comparisons and check the contents and attribution notices of the actual archive. Native macOS and Linux desktop observations belong in their corresponding platform records. WSLg and isolated virtual displays supply distinct evidence. [Build and archive commands](build.md) · [Local checks](local-ci.md) · [Coverage matrix](../research/coverage.json) · [Project release task](https://github.com/recelilious/chrovelleaf/issues/11)

For an executable or installer, retain the build-specific license inventory and notices with the release evidence. [Native application license inventory](release-licenses.md)
