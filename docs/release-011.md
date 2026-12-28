# Preparing Chrovelleaf 0.1.1

[Tracking issue](https://github.com/recelilious/chrovelleaf/issues/752) · [Current GitHub release](release-010.md)

**Local checks passed. Publication is pending.** For a public download, use [0.1.0](https://github.com/recelilious/chrovelleaf/releases/tag/v0.1.0). The registry instructions in the [README](../README.md) describe the exact dependency to use once 0.1.1 is available.

This patch updates the locked `field-offset` dependency from the yanked 0.3.6 to 0.3.8, aligns downstream pins, and adds package metadata, installation examples and Rust API documentation. The Slint controls, runtime code and extended patches are unchanged. Windows 11 x64 remains supported. Linux is Beta and macOS is unsupported.

## Frozen candidate

Use [`c9bba545`](https://github.com/recelilious/chrovelleaf/commit/c9bba54544022b5082f75bca66e9607bb5c071d8) for the package. Later commits record results and prepare the documentation site. Repackaging a different commit would change the embedded revision.

| Retained file | SHA-256 |
| --- | --- |
| `chrovelleaf-0.1.1.crate` | `84e6cf39320f7e11da1de9400f2f3db2f62d079a43fc7559d36a44b75b56bdf8` |
| `chrovelleaf-extended-0.1.1-v1.tar.gz` | `5bcd74c657d676272d9830129d326c1d01767af55e95b513c06924b64e1d22fa` |
| `source-audit.json` | `b3d4ab2ae8beca8f1a96fcfcccbb458e0a21bfe01f05db198f64613ccca33148` |
| `SHA256SUMS` | `c8fb9baaedaf083ef292e6ab0ec88a0b5333885d3eba1931ccc5a58d8933d3af` |

Only the stock crate is intended for crates.io. The extended workspace remains a separate GitHub artifact. The four-file check covered the embedded crate, source audit, revision and manifest.

## Verification

| Check | Result |
| --- | --- |
| Package and registry | The inventory and license audit covered 190 files. Cargo 1.96.0 on Windows x64 reproduced the retained crate in a clean checkout. `cargo publish --locked --dry-run --registry crates-io` produced the same 1,052,379 bytes with no yanked dependency warning. The receipt records `uploaded: false`. |
| First window | A new Windows app on Rust 1.95.0 started without a lockfile or local path dependency. Cargo fetched the crate once from a temporary loopback registry and built the packaged tutorial. Its lockfile recorded the expected SHA-256 and `field-offset` 0.3.8. |
| Compatibility | The 0.1.0 comparison retained 320 Slint exports, 5,230 Slint signatures and 16 Cargo feature entries. The existing Windows host and low-level consumer compiled. The packaged menu capture link test and `library_paths` doctest passed. |
| Rust API docs | Rust 1.96.0 built the packaged `[package.metadata.docs.rs]` feature selection on Windows MSVC and Fedora 44 under WSL2, both x86-64, with broken intra-doc links treated as errors. The Windows host module appeared only in the Windows index. |
| Website | The public 0.1.0 build and private 0.1.1 preview each passed checks for 144 pages, 8,820 local references and two tutorial listings. Chromium checked dark navigation, history and reduced motion on both. The preview loaded the tutorial, agent guide and Button demo at 390 and 1,440 pixels. |

The [0.1.0 desktop results](release-010.md#frozen-candidate) remain the behavior baseline. This patch did not repeat those six client runs, benchmark the renderer or add native Linux desktop or macOS coverage.

## Reproduce the setup checks

Use the preparation branch or its merged equivalent for the following tools. Supply the retained files and a **new** scratch directory outside the checkout. The registry helper uses Rust 1.95.0 via rustup, serves one package on loopback and leaves the user's Cargo configuration unchanged. Cargo resolves other dependencies normally.

```sh
node tools/check-release-files.mjs release011 <candidate-directory>
node tools/distribution/registry-tutorial.mjs <candidate-directory>/chrovelleaf-0.1.1.crate <new-directory>
```

For a documentation check, extract the stock crate and run `cargo doc --locked --no-deps --target <target> --features <features>` in its root. Use `x86_64-pc-windows-msvc` on Windows and `x86_64-unknown-linux-gnu` on Linux. Pass the comma-separated features listed under `[package.metadata.docs.rs]` in the extracted `Cargo.toml` and set `RUSTDOCFLAGS=-D rustdoc::broken_intra_doc_links`. See the [website instructions](../website/README.md) to build an isolated preview.

## Pending publication

Keep the public installation guide on 0.1.0 until publication is authorized. At that time, confirm registry availability and account access, use the frozen revision, and compare the downloaded registry checksum with the value above. Verify the hosted [docs.rs build](https://docs.rs/about/builds) and both target pages after upload. Update public download links only when the corresponding files are available.
