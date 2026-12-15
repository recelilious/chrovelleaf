//! Named Slint library paths, reusable collection state, and opt-in native settings.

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
