//! Native appearance and accessibility preferences for a Slint host.

mod system_colors;
pub use system_colors::{Rgb, SystemColors};

#[cfg(target_os = "windows")]
mod windows;
#[cfg(target_os = "windows")]
pub use windows::read_windows_preferences;

#[cfg(not(target_os = "windows"))]
#[path = "mundy_settings.rs"]
mod platform;
#[cfg(target_os = "windows")]
use windows as platform;

/// The native application's appearance, including a Windows contrast theme when active.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ColorScheme {
    Light,
    Dark,
}

/// Whether the platform supplies a forced-color palette for application content.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ForcedColors {
    Inactive,
    Active(SystemColors),
}

/// The native settings known at the time of the snapshot.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct SystemPreferences {
    pub color_scheme: Option<ColorScheme>,
    /// A platform that conflates normal motion with unavailable settings reports `None` for both.
    pub reduced_motion: Option<bool>,
    pub forced_colors: Option<ForcedColors>,
}

/// Keeps system preference updates running. Drop it on the UI thread to stop delivery.
#[must_use = "keep the subscription alive to receive preference changes"]
pub struct PreferenceSubscription {
    _subscription: platform::Subscription,
}

/// Observe native preferences on the Slint UI thread.
///
/// Call this after initializing Slint on the thread that runs its event loop. Windows delivers
/// its initial value immediately. Other platforms deliver asynchronously once the event loop
/// can process notifications. Capture weak UI handles if a window may close before the subscription.
pub fn watch(
    on_change: impl Fn(SystemPreferences) + Send + Sync + 'static,
) -> PreferenceSubscription {
    PreferenceSubscription {
        _subscription: platform::watch(on_change),
    }
}
