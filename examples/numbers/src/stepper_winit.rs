use crate::{fixture::focus_fixture_item, NumericBehavior, NumericStepperRepeatState};
use i_slint_core::{items::FocusReason, window::WindowInner};
use slint::winit_030::winit::{
    event::{ElementState, WindowEvent},
    keyboard::{Key, KeyCode, NamedKey, PhysicalKey},
};
use slint::winit_030::{EventResult, WinitWindowAccessor};
use slint::ComponentHandle;
use std::{fs::OpenOptions, io::Write, path::PathBuf};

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
    let mut state = NumericStepperRepeatState {
        tracked: true,
        ..Default::default()
    };
    app.set_window_stepper_repeat(state.clone());
    app.window().on_winit_window_event(move |window, event| {
        let Some(app) = weak.upgrade() else {
            return EventResult::Propagate;
        };
        match event {
            WindowEvent::Focused(active) => {
                state.active = *active;
                if !active {
                    state.generation = state.generation.wrapping_add(1);
                }
                app.set_window_stepper_repeat(state.clone());
                record(
                    &output,
                    if *active { "active" } else { "inactive" },
                    app.get_first_count().value,
                );
            }
            WindowEvent::KeyboardInput { event, .. }
                if event.state == ElementState::Released
                    && !event.repeat
                    && (matches!(
                        event.logical_key,
                        Key::Named(NamedKey::Space | NamedKey::Enter)
                    ) || event.physical_key == PhysicalKey::Code(KeyCode::Space)) =>
            {
                state.generation = state.generation.wrapping_add(1);
                app.set_window_stepper_repeat(state.clone());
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
