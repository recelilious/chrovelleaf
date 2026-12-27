# RC1 stabilization

[Tracking issue](https://github.com/recelilious/chrovelleaf/issues/722) · [Published Beta 2](beta-2.md)

The development target is `0.1.0-rc.1`. The supported configuration is Windows x64 with Slint 1.19.1 and winit. Linux remains Beta and macOS remains unsupported. The published tag, download bytes and public tutorials stay on Beta 2 until a separate release decision.

## Before changing interactions

1. [Compatibility](https://github.com/recelilious/chrovelleaf/issues/723). Compare against the fixed Beta 2 source, independently of the website. Check Slint exports, indexed signatures and functions, Cargo features and an unchanged Rust application. Keep the existing host entry points.
2. [Minimum Rust](https://github.com/recelilious/chrovelleaf/issues/724). Declare the tested minimum. Build the packaged first-window tutorial with that compiler from an empty downstream project, with no preselected dependency lock.
3. [Archive instructions](https://github.com/recelilious/chrovelleaf/issues/725). Check the actual Cargo archive against its guides and reject stale package links or versions. The instructions must work before a tag or public download exists.

## Interaction acceptance

Compare the affected transitions with the pinned Adobe reference and preserve unrelated host behavior. Track [replacement undo](https://github.com/recelilious/chrovelleaf/issues/726), [table cancellation](https://github.com/recelilious/chrovelleaf/issues/727) and [focus traversal](https://github.com/recelilious/chrovelleaf/issues/728) separately. Cover the nearest unchanged path for each fix. Avoid global input hooks, per-frame work and full-document snapshots on normal edits.

Use the [Beta 2 evidence](beta-2.md#frozen-candidate) for unchanged paths. This development pass does not repeat the six-client release matrix, measure physical presentation or publish artifacts.
