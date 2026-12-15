use crate::{NumbersExample, NumericFocusModality, NumericStepperRepeatState};
use chrovelleaf::numeric_window_input::{
    EventResult, WindowInput, WindowInputState, WinitWindowAccessor,
};
use slint::ComponentHandle;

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
            if let Some(state) = input.observe(window, event) {
                let (modality, repeat) = bindings(state);
                app.set_window_modality(modality);
                app.set_window_stepper_repeat(repeat);
            }
        }
        EventResult::Propagate
    });
}
