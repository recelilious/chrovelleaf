//! Named Slint library paths and native control support for Slint hosts.

use std::{collections::HashMap, path::PathBuf};

pub mod collection;
pub mod notifications;

#[cfg(all(
    feature = "native-preferences",
    any(target_os = "windows", target_os = "macos", target_os = "linux")
))]
pub mod preferences;
pub mod text_fields;
pub mod transfer;

/// Maps the Slint import `"@chrovelleaf"` to the library's packaged entry file.
///
/// Pass the map to `slint_build::CompilerConfiguration::with_library_paths`.
pub fn library_paths() -> HashMap<String, PathBuf> {
    let entry = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("ui/chrovelleaf.slint");
    HashMap::from([(String::from("chrovelleaf"), entry)])
}
