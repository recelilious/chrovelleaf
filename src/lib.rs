//! Named Slint library paths and reusable native collection state.

pub mod collection;

use std::{collections::HashMap, path::PathBuf};

pub mod transfer;

/// Maps the Slint import `"@chrovelleaf"` to the library's packaged entry file.
///
/// Pass the map to `slint_build::CompilerConfiguration::with_library_paths`.
pub fn library_paths() -> HashMap<String, PathBuf> {
    let entry = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("ui/chrovelleaf.slint");
    HashMap::from([(String::from("chrovelleaf"), entry)])
}
pub mod text_fields;
