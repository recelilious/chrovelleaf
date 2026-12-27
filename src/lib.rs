//! Native Spectrum 2 controls for Slint applications.
//!
//! In your Rust build script, pass [`library_paths`] to
//! `slint_build::CompilerConfiguration::with_library_paths`. Your Slint files
//! can then import controls such as `Button` and `Divider` from `"@chrovelleaf"`.
//! The [quick start](https://github.com/recelilious/chrovelleaf/blob/main/docs/build.md)
//! walks through a first window. The [component index](https://github.com/recelilious/chrovelleaf/blob/main/docs/components.md)
//! links to each control's Slint API, examples and verification records.
//!
//! This Rust reference covers build integration and host-side APIs. Its module
//! list depends on the selected target and Cargo features. See the
//! [local API reference guide](https://github.com/recelilious/chrovelleaf/blob/main/docs/distribution.md#generate-the-rust-api-reference)
//! to include optional integrations such as the per-window NumberField observer.

pub mod collection;

#[cfg(feature = "date-locale")]
pub mod date_locale;

#[cfg(all(
    feature = "native-preferences",
    any(target_os = "windows", target_os = "macos", target_os = "linux")
))]
pub mod preferences;

#[cfg(all(
    feature = "overlay-exit-paint",
    any(target_os = "windows", target_os = "macos", target_os = "linux")
))]
pub mod overlays;

pub mod cards;
mod cards_tokens;
pub mod notifications;

#[cfg(all(
    feature = "numeric-window-input",
    any(target_os = "windows", target_os = "macos", target_os = "linux")
))]
pub mod numeric_window_input;

#[cfg(all(target_os = "windows", feature = "windows-host"))]
pub mod windows_host;

use std::{collections::HashMap, path::PathBuf};

pub mod transfer;

pub mod navigation;

pub mod menus;

/// Maps the Slint import `"@chrovelleaf"` to the library's packaged entry file.
///
/// Pass the map to `slint_build::CompilerConfiguration::with_library_paths`.
pub fn library_paths() -> HashMap<String, PathBuf> {
    let entry = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("ui/chrovelleaf.slint");
    HashMap::from([(String::from("chrovelleaf"), entry)])
}
pub mod text_fields;
