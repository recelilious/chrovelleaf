# RC1 stabilization

[Tracking issue](https://github.com/recelilious/chrovelleaf/issues/722) · [Published Beta 2](beta-2.md)

The development target is `0.1.0-rc.1`. The supported configuration is Windows x64 with Slint 1.19.1 and winit. Linux remains Beta and macOS remains unsupported. The published tag, download bytes and public tutorials stay on Beta 2 until a separate release decision.

## Before changing interactions

1. [Compatibility](https://github.com/recelilious/chrovelleaf/issues/723). Compare against the fixed Beta 2 source, independently of the website. Check Slint exports, indexed signatures and functions, Cargo features and an unchanged Rust application. Keep the existing host entry points.
2. [Minimum Rust](https://github.com/recelilious/chrovelleaf/issues/724). Declare the tested minimum. Build the packaged first-window tutorial with that compiler from an empty downstream project, with no preselected dependency lock.
3. [Archive instructions](https://github.com/recelilious/chrovelleaf/issues/725). Check the actual Cargo archive against its guides and reject stale package links or versions. The instructions must work before a tag or public download exists.

## Prerequisite results

The local development crate for these checks had 189 files and SHA-256 `58fcdf02e5f0a14a7ef202eded955b88ef92d09fac0293ea74439137e36e19bc`. This identifies the pre-interaction build, not a final release artifact.

- The [API check](rc1-api.md) retained 320 Slint exports, 5,228 signatures and enum entries, and 16 Cargo feature entries including the default set. The expanded comparison includes types and functions outside the earlier documentation index. The Beta 2 Windows application and a low-level Rust integration fixture compiled against the unpacked library with Rust 1.95.0.
- The stock tutorial built on Windows x64 MSVC with the declared Rust 1.95.0 floor. Cargo resolved 545 dependencies from the offline cache without an application lockfile, selecting `parlance` 0.1.1 because 0.1.2 requires Rust 1.96. This verifies the stock path, not every optional feature combination.
- The inventory check verified the archive identity and the normalized Rust minimum. The guides keep older public downloads separate from local instructions.

With the minimum Rust toolchain installed in rustup, pass the stock archive and a new application directory outside the checkout. Set `CARGO_NET_OFFLINE=true` to use a populated local cache.

```powershell
node tools/check-minimum-rust.mjs $archive $outside
node tools/check-release-api.mjs "$outside/chrovelleaf-0.1.0-rc.1" --windows-host
```

## Interaction acceptance

Compare the affected transitions with the pinned Adobe reference and preserve unrelated host behavior. Track [replacement undo](https://github.com/recelilious/chrovelleaf/issues/726), [table cancellation](https://github.com/recelilious/chrovelleaf/issues/727) and [focus traversal](https://github.com/recelilious/chrovelleaf/issues/728) separately. Cover the nearest unchanged path for each fix. Avoid global input hooks, per-frame work and full-document snapshots on normal edits.

Use the [Beta 2 evidence](beta-2.md#frozen-candidate) for unchanged paths. This development pass does not repeat the six-client release matrix, measure physical presentation or publish artifacts.
