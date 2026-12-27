# RC1 API stability

The compatibility baseline is the published Beta 2 source at
[`8d7736d0`](https://github.com/recelilious/chrovelleaf/tree/8d7736d01afac08d92515330426a41ffcf0f0eb7).
The release check pins this commit independently of the documentation site.

## Consumer contract

Keep the package name `chrovelleaf`, the `@chrovelleaf` Slint import and the
`chrovelleaf::library_paths()` build-script entry point. Import names exported
through `@chrovelleaf` are stable, including aliases and globals. Existing public
property types and directions, callback and function signatures, and enum and
struct shapes are part of the contract. Inherited public members have the same
guarantees as members declared on the component itself.

Keep documented defaults and interaction semantics, including callback timing,
action order, focus movement and restoration, and which event edges the host
consumes. Programmatic property updates continue to follow the documented
callback rules. Review required bindings and slots in the control's contract
when changing behavior.

Existing Cargo feature names remain available. The default set is `menu-locale`.
Existing public Rust entry points and documented low-level adapters remain
supported on their applicable targets alongside the combined `windows-host`
helper. This includes standalone menu capture, per-window numeric input and Tab
handoff, and native preferences. Applications can own their event loop and
select their own Slint backend and renderer through their Slint dependency.

The supported Slint integration pin is **1.19.1**. Some optional adapters use
Slint and winit internals at that version, including NumberField focus traversal.
Revalidate affected adapters before changing the pin. The extended workspace uses
its matching source manifest and patches. Private Slint imports, internal item
trees, toolkit implementation types and packaged helper files can change between
releases. Consult [platform support](platform-gaps.md) for the
verification extent on each target.

## Compatible changes and release checks

Prefer additive APIs with opt-in behavior. A proposed incompatible change to a
signature, default or event contract needs a documented migration, explicit
release review, and a targeted downstream regression. Treat additional enum
variants and struct fields as possible source breaks for exhaustive matches and
Rust struct literals. Behavior and defaults require source review and an affected
regression when they change.

From a full checkout, point the checker at the unpacked candidate crate. Omit
the path for a source-only check. To compare against a different release, supply
the Git revision explicitly with `--baseline REVISION`.

```powershell
node tools/check-release-api.mjs PATH_TO_UNPACKED_CRATE
node tools/check-release-api.mjs PATH_TO_UNPACKED_CRATE --windows-host
node --test tools/check-release-api.test.mjs
```

The static check compares the shipped Slint declarations and Cargo feature
names and default membership. Review bindings, callback order, geometry and
platform behavior separately. On Windows, `--windows-host` also compiles the
frozen Beta 2 print preview and a low-level Rust host probe in a temporary
downstream application. Both the build-script and runtime dependencies point to
the supplied candidate. Cargo uses its offline cache and respects an optional
`CARGO_TARGET_DIR`. Run this compile-only check against the frozen candidate and
exercise any runtime behavior affected by the candidate's changes separately.
