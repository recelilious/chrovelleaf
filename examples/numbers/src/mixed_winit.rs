use crate::{window_input::bindings, NumericBehavior};
use chrovelleaf::numeric_window_input::{winit, EventResult, WindowInput, WinitWindowAccessor};
use i_slint_backend_testing::ElementHandle;
use slint::{ComponentHandle, Timer, TimerMode};
use std::{
    fs,
    io::Write,
    path::{Path, PathBuf},
    time::Duration,
};
use winit::{
    event::WindowEvent,
    keyboard::{Key, NamedKey},
    raw_window_handle::{HasWindowHandle, RawWindowHandle},
};

fn append(path: &Path, message: impl std::fmt::Display) {
    writeln!(
        fs::OpenOptions::new().append(true).open(path).unwrap(),
        "{message}"
    )
    .unwrap();
}

pub fn run(output: PathBuf, frameless: bool) -> Result<(), Box<dyn std::error::Error>> {
    fs::create_dir_all(&output)?;
    let log = output.join("winit-modality.log");
    let command = output.join("command.txt");
    fs::write(&log, "")?;
    fs::write(&command, "")?;
    let app = NumericBehavior::new()?;
    app.invoke_configure();
    app.set_focus_fixture(true);
    app.set_frameless(frameless);
    let mut state = WindowInput::default();
    let (modality, repeat) = bindings(state.state());
    app.set_window_modality(modality);
    app.set_window_stepper_repeat(repeat);
    let weak = app.as_weak();
    let event_log = log.clone();
    app.window().on_winit_window_event(move |window, event| {
        if let Some(app) = weak.upgrade() {
            let sibling = app.get_after_focused();
            match event {
                WindowEvent::CursorMoved { position, .. } => {
                    let (x, y) = (position.x, position.y);
                    append(&event_log, format_args!("cursor {x:.1} {y:.1} {sibling}"));
                }
                WindowEvent::KeyboardInput {
                    event,
                    is_synthetic,
                    ..
                } if event.logical_key == Key::Named(NamedKey::Escape) => {
                    let state = event.state;
                    append(
                        &event_log,
                        format_args!("escape {state:?} {is_synthetic} {sibling}"),
                    );
                }
                _ => {}
            }
            let previous = state.state().pointer;
            if let Some(state) = state.observe(window, event) {
                let (modality, repeat) = bindings(state);
                app.set_window_modality(modality);
                app.set_window_stepper_repeat(repeat);
                if previous != state.pointer {
                    append(&event_log, format_args!("modality {modality:?}"));
                }
            }
        }
        EventResult::Propagate
    });
    app.show()?;
    let weak = app.as_weak();
    let ready_log = log.clone();
    slint::spawn_local(async move {
        let app = weak.unwrap();
        let window = app
            .window()
            .winit_window()
            .await
            .expect("winit fixture window");
        let protocol = match window
            .window_handle()
            .expect("native fixture window")
            .as_raw()
        {
            RawWindowHandle::Wayland(_) => "wayland".into(),
            RawWindowHandle::Xlib(handle) => format!("x11 {:#x}", handle.window),
            RawWindowHandle::Xcb(handle) => format!("x11 {:#x}", handle.window),
            RawWindowHandle::Win32(_) => "win32".into(),
            other => format!("{other:?}"),
        };
        append(&ready_log, format_args!("protocol {protocol}"));
        append(&ready_log, "ready");
    })?;
    let target = ElementHandle::find_by_accessible_label(&app, "Amount")
        .next()
        .expect("Amount editor");
    let y = (target.absolute_position().y + target.size().height / 2.).round() as usize;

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
