// SPDX-License-Identifier: Apache-2.0
use crate::ui::PrintWindow;
use chrovelleaf::{
    menus::WindowsMenuCapture,
    numeric_window_input::{
        EventResult, NumberFieldTabOrigin, WindowInput, WindowInputState, WinitWindowAccessor,
    },
    preferences::{self, PreferenceSubscription, SystemPreferences},
};
use slint::ComponentHandle;

#[allow(dead_code)]
fn check_low_level_host(app: &PrintWindow) {
    let _: fn(&PrintWindow) -> Result<(), slint::PlatformError> = WindowsMenuCapture::run;
    let _: fn(&PrintWindow) -> std::io::Result<WindowsMenuCapture> = WindowsMenuCapture::install;
    let _snapshot: SystemPreferences = preferences::read_windows_preferences();
    let _subscription: PreferenceSubscription = preferences::watch(|_: SystemPreferences| {});

    let origin = NumberFieldTabOrigin::default();
    let pending = origin.clone();
    let weak = app.as_weak();
    app.on_remember_tab_origin(move || {
        if let Some(app) = weak.upgrade() {
            pending.remember(app.window(), app.get_focus_generation());
        }
    });
    let weak = app.as_weak();
    let mut input = WindowInput::default();
    let _: WindowInputState = input.state();
    app.window().on_winit_window_event(move |window, event| {
        let _: Option<WindowInputState> = input.observe(window, event);
        let _: bool = input.stepper_key_replayed();
        let _: i32 = input.pointer_restore_generation();
        let _: Option<bool> = input.observe_retained_outline(window, event, true);
        if let Some(app) = weak.upgrade() {
            if input
                .resume_numberfield_tab(window, event, true, &origin, || app.get_focus_generation())
            {
                return EventResult::PreventDefault;
            }
        } else {
            origin.clear();
        }
        EventResult::Propagate
    });
}
