use raw_window_handle::{HasDisplayHandle, HasWindowHandle};
use std::{future::Future, path::PathBuf};

/// An owned snapshot of the options passed when a FileTrigger opens.
#[derive(Clone, Debug, Default)]
pub struct FileDialogOptions {
    pub title: Option<String>,
    pub start_directory: Option<PathBuf>,
    pub accepted_file_types: Vec<String>,
    pub allows_multiple: bool,
    pub accept_directory: bool,
}

fn extensions(types: &[String]) -> Option<Vec<String>> {
    let mut extensions = Vec::new();
    for file_type in types {
        let file_type = file_type.trim().to_ascii_lowercase();
        if let Some(extension) = file_type.strip_prefix('.') {
            if !extension.split('.').all(|segment| {
                !segment.is_empty()
                    && segment
                        .chars()
                        .all(|c| c.is_ascii_alphanumeric() || c == '-')
            }) {
                return None;
            }
            extensions.push(extension.to_owned());
            continue;
        }
        if file_type.starts_with("*/") {
            return None;
        }
        // If a MIME hint is unknown, keep the requested types reachable.
        let values = mime_guess::get_mime_extensions_str(&file_type)?;
        extensions.extend(values.iter().map(|entry| (*entry).to_owned()));
    }
    extensions.sort_unstable();
    extensions.dedup();
    (!extensions.is_empty()).then_some(extensions)
}

/// Open a native dialog. Keep the parent alive until the future resolves.
///
/// The backend returns an empty vector for dismissal or failure. The caller
/// owns the selected paths and decides whether to access their contents.
pub fn choose_paths<W: HasDisplayHandle + HasWindowHandle + ?Sized>(
    parent: &W,
    options: FileDialogOptions,
) -> impl Future<Output = Vec<PathBuf>> + use<W> {
    let mut dialog = rfd::AsyncFileDialog::new().set_parent(parent);
    if let Some(title) = options.title {
        dialog = dialog.set_title(title);
    }
    if let Some(directory) = options.start_directory {
        // The Windows shell parser expects the native absolute path syntax.
        #[cfg(windows)]
        let directory = std::path::absolute(&directory).unwrap_or(directory);
        dialog = dialog.set_directory(directory);
    }
    if !options.accept_directory {
        if let Some(extensions) = extensions(&options.accepted_file_types) {
            dialog = dialog.add_filter("Accepted files", &extensions);
        }
    }

    async move {
        let result = match (options.accept_directory, options.allows_multiple) {
            (false, false) => dialog.pick_file().await.map(|file| vec![file]),
            (false, true) => dialog.pick_files().await,
            (true, false) => dialog.pick_folder().await.map(|folder| vec![folder]),
            (true, true) => dialog.pick_folders().await,
        };
        result
            .unwrap_or_default()
            .into_iter()
            .map(|entry| entry.path().to_owned())
            .collect()
    }
}

#[cfg(test)]
mod tests {
    use super::extensions;

    #[test]
    fn chooser_filters_map_hints_and_leave_unknown_types_selectable() {
        let types = |items: &[&str]| items.iter().map(|x| (*x).to_owned()).collect::<Vec<_>>();
        let mapped = extensions(&types(&[" .PNG ", "image/png", "IMAGE/JPEG", ".tar.gz"])).unwrap();
        for extension in ["jpeg", "jpg", "png", "tar.gz"] {
            assert_eq!(
                mapped
                    .iter()
                    .filter(|value| value.as_str() == extension)
                    .count(),
                1
            );
        }
        let wildcard = extensions(&types(&["image/*"])).unwrap();
        assert!(wildcard.contains(&"png".into()));
        assert!(!wildcard.contains(&"txt".into()));
        assert_eq!(
            extensions(&types(&["image/png", "image/example-unknown"])),
            None
        );
        assert_eq!(extensions(&types(&["image/png", "*/*"])), None);
        assert_eq!(extensions(&types(&["."])), None);
        assert_eq!(extensions(&types(&[".x;*.y"])), None);
        assert_eq!(extensions(&[]), None);
    }
}
