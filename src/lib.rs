//! Native Spectrum 2 controls for Rust and Slint desktop applications.
//!
//! # Add controls to an existing Slint application
//!
//! Use this crate as a build dependency with Slint 1.19.1 and Rust 1.95 or newer.
//! Pass [`library_paths`] to `slint_build::CompilerConfiguration::with_library_paths`
//! before compiling your application's Slint entry file. In that file, use
//! `import { Button, Divider } from "@chrovelleaf";`.
//!
//! [First window](https://recelilious.github.io/chrovelleaf/guides/first-window/) ·
//! [Slint properties, examples and callbacks](https://recelilious.github.io/chrovelleaf/components/)
//!
//! # Host integration
//!
//! Add a matching runtime dependency when using a Rust helper. The `windows-host`
//! feature combines focus handoff, menu capture and desktop preferences. Use
//! `date-locale` for calendar data. The transfer module provides separate features
//! for file dialogs, the clipboard and platform drag and drop.
//! The application selects its own winit backend and renderer.
//!
//! On docs.rs, use the platform selector to switch between Windows and Linux APIs.
//! [Feature and platform guide](https://github.com/recelilious/chrovelleaf/blob/main/docs/build.md#choose-a-runtime)

pub mod collection;

#[cfg(all(
    feature = "search-highlights",
    any(target_os = "windows", target_os = "macos", target_os = "linux")
))]
pub mod search_highlights;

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
/// The Slint compiler reads the entry file and its imports from the crate.
///
/// ```
/// let paths = chrovelleaf::library_paths();
/// assert!(paths["chrovelleaf"].ends_with("ui/chrovelleaf.slint"));
/// assert!(paths["chrovelleaf"].is_file());
/// ```
pub fn library_paths() -> HashMap<String, PathBuf> {
    let entry = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("ui/chrovelleaf.slint");
    HashMap::from([(String::from("chrovelleaf"), entry)])
}
pub mod text_fields;
