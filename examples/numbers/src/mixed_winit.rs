use crate::{window_input::WindowInput, NumericBehavior};
use i_slint_backend_testing::ElementHandle;
use slint::winit_030::{EventResult, WinitWindowAccessor};
use slint::{ComponentHandle, Timer, TimerMode};
use std::{
    fs,
    io::Write,
    path::{Path, PathBuf},
    time::Duration,
};

fn append(path: &Path, message: impl std::fmt::Display) {
    writeln!(
        fs::OpenOptions::new().append(true).open(path).unwrap(),
        "{message}"
    )
    .unwrap();
}

pub fn run(output: PathBuf) -> Result<(), Box<dyn std::error::Error>> {
    fs::create_dir_all(&output)?;
    let log = output.join("winit-modality.log");
    let command = output.join("command.txt");
    fs::write(&log, "")?;
    fs::write(&command, "")?;
    let app = NumericBehavior::new()?;
    app.invoke_configure();
    app.set_focus_fixture(true);
    let mut state = WindowInput::default();
    app.set_window_modality(state.modality);
    app.set_window_stepper_repeat(state.repeat.clone());
    let weak = app.as_weak();
    let event_log = log.clone();
    app.window().on_winit_window_event(move |_, event| {
        if let Some(app) = weak.upgrade() {
            let previous = state.modality;
            if state.observe(event) {
                app.set_window_modality(state.modality);
                app.set_window_stepper_repeat(state.repeat.clone());
                if previous != state.modality {
                    append(&event_log, format_args!("modality {:?}", state.modality));
                }
            }
        }
        EventResult::Propagate
    });
    app.show()?;
    let target = ElementHandle::find_by_accessible_label(&app, "Amount")
        .next()
        .expect("Amount editor");
    let y = (target.absolute_position().y + target.size().height / 2.).round() as usize;
    append(&log, "ready");

    // A timer lets the external witness ask the host to move focus without
    // injecting another input event that would change the window modality.
    let timer = Timer::default();
    let weak = app.as_weak();
    let mut last = 0;
    timer.start(TimerMode::Repeated, Duration::from_millis(16), move || {
        let Ok(message) = fs::read_to_string(&command) else {
            return;
        };
        let Some((id, action)) = message.trim().split_once(' ') else {
            return;
        };
        let Ok(id) = id.parse::<u32>() else { return };
        if id <= last {
            return;
        }
        let app = weak.unwrap();
        match action {
            "editor" => app.invoke_focus_number(),
            "sibling" => app.invoke_focus_after(),
            "sample" => {}
            _ => return,
        }
        last = id;
        let frame = app.window().take_snapshot().unwrap();
        let sample = |x| {
            let offset = (y * frame.width() as usize + x) * 4;
            &frame.as_bytes()[offset..offset + 3]
        };
        let stroke: Vec<_> = (11..16).filter(|x| sample(*x) == [75, 117, 255]).collect();
        assert!(
            stroke.is_empty() || stroke == [12, 13],
            "unexpected stroke {stroke:?}"
        );
        append(
            &log,
            format_args!(
                "sample {id} {:?} {} {} {}",
                app.get_window_modality(),
                app.get_number_focused(),
                app.get_after_focused(),
                stroke.len()
            ),
        );
    });
    slint::run_event_loop()?;
    Ok(())
}
