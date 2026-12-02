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
        let values: &[&str] = match file_type.as_str() {
            "text/plain" => &["txt", "text"],
            "text/csv" => &["csv"],
            "application/json" => &["json"],
            "application/pdf" => &["pdf"],
            "application/zip" => &["zip"],
            "image/png" => &["png"],
            "image/jpeg" => &["jpg", "jpeg"],
            "image/gif" => &["gif"],
            "image/webp" => &["webp"],
            "image/svg+xml" => &["svg"],
            "audio/mpeg" => &["mp3"],
            "video/mp4" => &["mp4"],
            _ => match file_type.strip_prefix('.') {
                Some(extension)
                    if !extension.is_empty()
                        && extension.split('.').all(|segment| {
                            !segment.is_empty()
                                && segment
                                    .chars()
                                    .all(|c| c.is_ascii_alphanumeric() || c == '-')
                        }) =>
                {
                    extensions.push(extension.to_owned());
                    continue;
                }
                // Keep a chooser with unknown hints usable for all requested types.
                _ => return None,
            },
        };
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
        assert_eq!(
            extensions(&types(&[" .PNG ", "image/png", "IMAGE/JPEG", ".tar.gz"])),
            Some(types(&["jpeg", "jpg", "png", "tar.gz"]))
        );
        assert_eq!(extensions(&types(&["image/png", "image/*"])), None);
        assert_eq!(extensions(&types(&["."])), None);
        assert_eq!(extensions(&types(&[".x;*.y"])), None);
        assert_eq!(extensions(&[]), None);
    }
}
