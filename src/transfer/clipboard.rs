use i_slint_core::{api::Window, platform::Clipboard, window::WindowInner};

/// Read the default clipboard through the backend of a live Slint window.
///
/// Preserve an available empty string. None means the backend could not
/// provide plain text. This helper never reads the primary selection.
pub fn read_clipboard_text(window: &Window) -> Option<String> {
    WindowInner::from_pub(window)
        .context()
        .platform()
        .clipboard_text(Clipboard::DefaultClipboard)
}
