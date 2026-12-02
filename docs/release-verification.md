# Release verification

Run the following commands at the candidate Git revision. The delivery report joins the named Slint exports to all scoped upstream controls and parts, their owning issues, and per-platform evidence. Re-export aliases count under the name used by downstream callers. Supplemental enums, theme globals and artwork stay outside the upstream count.

```sh
node tools/delivery-status.mjs
node tools/delivery-status.mjs --json
node tools/delivery-status.mjs --require-all-exports
```

The last command exits unsuccessfully while any public surface is missing. A public export can still have observable differences. Review the evidence links and the component guides for keyboard, accessibility, motion, typography and platform gaps. The report retains the separate statuses for source compilation, launch, behavior tests and reference comparison on each backend.

Build the candidate with its pinned inputs, generate the browser captures and run the local verification suite on that exact revision. Retain the `.crate` and SHA-256 after exercising an unpacked standalone application. Run the backend-specific comparisons and check the contents and attribution notices of the actual archive. Native macOS and Linux desktop observations belong in their corresponding platform records. WSLg and isolated virtual displays supply distinct evidence. [Build and archive commands](build.md) · [Local checks](local-ci.md) · [Coverage matrix](../research/coverage.json) · [Project release task](https://github.com/recelilious/chrovelleaf/issues/11)

## Downstream public API smoke

The public consumer imports all 137 names from the locked upstream scope through
`@chrovelleaf`. It instantiates 136 components and binds `Collection` as a Slint
struct whose row model feeds a ListView. One window activates 20 family pages in
sequence. The client samples a software-rendered marker inside each active page,
checks the Collection row key, and exits successfully only after it has visited
every component once. These checks cover public import, construction and frame
rendering. Family-specific interaction, accessibility and appearance evidence
remains in the coverage matrix.

```sh
node tools/generate-public-consumer.mjs --check
node tools/check-consumer-package.mjs --example public-api --features public-api
```

The archive verifier audits and extracts the candidate crate into temporary
storage, copies the existing standalone Rust example, and points its only
Chrovelleaf build dependency at the extracted archive. To reuse a retained and
audited artifact, pass `--archive ABSOLUTE_PATH`. To save the exact candidate
and print its SHA-256, pass `--save-archive DIRECTORY` from a clean checkout.

On the Windows desktop, verify all pages with the project's desktop wrapper.

```powershell
& ./tools/with-desktop.ps1 -Program node -ArgumentList @(
    'tools/check-consumer-package.mjs', '--example', 'public-api',
    '--features', 'public-api', '--run'
)
```

Queue the two Fedora WSLg runs from Windows. `--require-exit` keeps the WSLg
probe running until the client completes after the probe has observed its
native window. The example uses a borderless window and sends no system input.

```powershell
& ./tools/with-linux.ps1 -Worktree $PWD -Desktop -Command 'node tools/check-consumer-package.mjs --example public-api --features public-api --wslg --require-exit'
```

Regenerate the fixture with `node tools/generate-public-consumer.mjs` when the
upstream inventory or family assignments change.
