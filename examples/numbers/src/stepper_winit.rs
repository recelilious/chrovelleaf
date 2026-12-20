use crate::{fixture::focus_fixture_item, window_input::bindings, NumericBehavior};
use chrovelleaf::numeric_window_input::{winit, EventResult, WindowInput, WinitWindowAccessor};
use i_slint_core::{items::FocusReason, window::WindowInner};
use slint::ComponentHandle;
use std::{fs::OpenOptions, io::Write, path::PathBuf};
use winit::{
    event::{ElementState, WindowEvent},
    keyboard::{Key, NamedKey},
};

fn record(log: &PathBuf, event: &str, value: f32) {
    let mut output = OpenOptions::new().append(true).open(log).unwrap();
    writeln!(output, "{event} {value}").unwrap();
}

pub fn run(log: PathBuf) -> Result<(), Box<dyn std::error::Error>> {
    std::fs::write(&log, "")?;
    let app = NumericBehavior::new()?;
    app.invoke_configure();
    app.set_repeat_fixture(true);
    let weak = app.as_weak();
    let first = focus_fixture_item(app.window(), "Increase First count");
    let output = log.clone();
    let mut state = WindowInput::default();
    let (modality, repeat) = bindings(state.state());
    app.set_window_modality(modality);
    app.set_window_stepper_repeat(repeat);
    app.window().on_winit_window_event(move |window, event| {
        let Some(app) = weak.upgrade() else {
            return EventResult::Propagate;
        };
        let previous_generation = state.state().repeat_generation;
        let update = state.observe(window, event);
        app.set_stepper_key_replayed(state.stepper_key_replayed());
        if let Some(snapshot) = update {
            let (modality, repeat) = bindings(snapshot);
            app.set_pointer_restore_generation(state.pointer_restore_generation());
            app.set_window_modality(modality);
            app.set_window_stepper_repeat(repeat);
        }
        match event {
            WindowEvent::Focused(active) => {
                record(
                    &output,
                    if *active { "active" } else { "inactive" },
                    app.get_first_count().value,
                );
            }
            WindowEvent::KeyboardInput { .. }
                if state.state().repeat_generation != previous_generation =>
            {
                record(&output, "release", app.get_first_count().value);
            }
            // The test driver uses two function keys to move focus while Space
            // is held. Ordinary hosts only need the two observation arms above.
            WindowEvent::KeyboardInput { event, .. } if event.state == ElementState::Pressed => {
                match event.logical_key {
                    Key::Named(NamedKey::F5) => {
                        WindowInner::from_pub(window).set_focus_item(
                            &first,
                            true,
                            FocusReason::Programmatic,
                        );
                        record(&output, "stepper", app.get_first_count().value);
                        return EventResult::PreventDefault;
                    }
                    Key::Named(NamedKey::F6) => {
                        app.invoke_focus_before();
                        record(&output, "outside", app.get_first_count().value);
                        return EventResult::PreventDefault;
                    }
                    _ => {}
                }
            }
            _ => {}
        }
        EventResult::Propagate
    });
    let output = log.clone();
    app.on_first_count_event(move |value| record(&output, "value", value.value));
    app.show()?;
    record(&log, "ready", 0.);
    slint::run_event_loop()?;
    Ok(())
}
