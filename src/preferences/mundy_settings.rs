use super::{ColorScheme, SystemPreferences};
use std::sync::Arc;

pub(super) struct Subscription {
    _alive: Arc<()>,
    _subscription: mundy::Subscription,
}

fn snapshot(preferences: mundy::Preferences) -> SystemPreferences {
    SystemPreferences {
        color_scheme: match preferences.color_scheme {
            mundy::ColorScheme::Light => Some(ColorScheme::Light),
            mundy::ColorScheme::Dark => Some(ColorScheme::Dark),
            mundy::ColorScheme::NoPreference => None,
        },
        reduced_motion: preferences.reduced_motion.is_reduce().then_some(true),
        forced_colors: None,
    }
}

pub(super) fn watch(on_change: impl Fn(SystemPreferences) + Send + Sync + 'static) -> Subscription {
    let alive = Arc::new(());
    let weak = Arc::downgrade(&alive);
    let on_change = Arc::new(on_change);
    let subscription = mundy::Preferences::subscribe(
        mundy::Interest::ColorScheme | mundy::Interest::ReducedMotion,
        move |preferences| {
            let weak = weak.clone();
            let on_change = on_change.clone();
            let _ = slint::invoke_from_event_loop(move || {
                if let Some(_delivery) = weak.upgrade() {
                    on_change(snapshot(preferences));
                }
            });
        },
    );
    Subscription {
        _alive: alive,
        _subscription: subscription,
    }
}
