use crate::{NumbersExample, NumericFocusModality, NumericStepperRepeatState};
use chrovelleaf::numeric_window_input::{
    EventResult, WindowInput, WindowInputState, WinitWindowAccessor,
};
use slint::ComponentHandle;

#[cfg(feature = "fixture")]
pub fn install_tab_origin(
    app: &crate::NumericBehavior,
) -> chrovelleaf::numeric_window_input::NumberFieldTabOrigin {
    let origin = chrovelleaf::numeric_window_input::NumberFieldTabOrigin::default();
    let owner = app.as_weak();
    let pending = origin.clone();
    app.on_remember_tab_origin(move || {
        if let Some(app) = owner.upgrade() {
            pending.remember(app.window(), app.get_focus_generation());
        }
    });
    let pending = origin.clone();
    app.on_clear_tab_origin(move || pending.clear());
    origin
}

pub fn bindings(state: WindowInputState) -> (NumericFocusModality, NumericStepperRepeatState) {
    let modality = if state.pointer {
        NumericFocusModality::Pointer
    } else {
        NumericFocusModality::Keyboard
    };
    let repeat = NumericStepperRepeatState {
        tracked: true,
        active: state.active,
        generation: state.repeat_generation,
    };
    (modality, repeat)
}

pub fn watch_example(app: &NumbersExample) {
    let mut input = WindowInput::default();
    let (modality, repeat) = bindings(input.state());
    app.set_window_modality(modality);
    app.set_window_stepper_repeat(repeat);
    let weak = app.as_weak();
    app.window().on_winit_window_event(move |window, event| {
        if let Some(app) = weak.upgrade() {
            let update = input.observe(window, event);
            app.set_stepper_key_replayed(input.stepper_key_replayed());
            if let Some(state) = update {
                app.set_pointer_restore_generation(input.pointer_restore_generation());
                let (modality, repeat) = bindings(state);
                app.set_window_modality(modality);
                app.set_window_stepper_repeat(repeat);
            }
        }
        EventResult::Propagate
    });
}
