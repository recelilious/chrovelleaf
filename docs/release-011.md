# Preparing Chrovelleaf 0.1.1

[Tracking issue](https://github.com/recelilious/chrovelleaf/issues/752) · [Current GitHub release](release-010.md)

Keep the 0.1.0 Slint imports, Cargo features, standard runtime and extended patches. Limit source edits to packaging, documentation, version pins and the yanked transitive dependency. Preserve Windows 11 x64 support, Linux Beta and the existing macOS limitation.

Before publishing, verify the packaged inventory and licenses, compare public signatures to 0.1.0, build the documented Rust APIs and check an independent consumer with a fresh lockfile. Require the locked registry dry run to reproduce the accepted stock archive with no yanked dependencies. Keep the extended workspace a separate GitHub download. Check the site locally and keep its public version on 0.1.0 until publication. This preparation does not create a tag or authorize an upload.
