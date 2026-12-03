use crate::ImeEditorWindow;
use serde_json::json;
use slint::winit_030::{
    winit::event::{Ime, WindowEvent},
    EventResult, WinitWindowAccessor,
};
use slint::{ComponentHandle, Timer, TimerMode};
use std::{io::Write, path::PathBuf, time::Duration};

#[link(name = "user32")]
extern "system" {
    fn GetForegroundWindow() -> isize;
    fn GetWindowThreadProcessId(window: isize, process: *mut u32) -> u32;
    fn SetForegroundWindow(window: isize) -> i32;
}

pub fn run(path: PathBuf) -> Result<(), slint::PlatformError> {
    let window = ImeEditorWindow::new()?;
    window.show()?;

    let mut events = std::fs::File::create(path.with_extension("events.jsonl"))
        .expect("create the winit IME trace");
    window.window().on_winit_window_event(move |_, event| {
        let event = match event {
            WindowEvent::Ime(Ime::Preedit(text, range)) => {
                json!({"preedit": text, "selection": range})
            }
            WindowEvent::Ime(Ime::Commit(text)) => json!({"commit": text}),
            WindowEvent::KeyboardInput { event, .. } => json!({
                "key": format!("{:?}", event.logical_key),
                "state": format!("{:?}", event.state),
            }),
            _ => return EventResult::Propagate,
        };
        writeln!(events, "{event}").expect("write the winit IME trace");
        EventResult::Propagate
    });

    let timer = Timer::default();
    let weak = window.as_weak();
    let restore = path.with_extension("restore");
    let mut previous = String::new();
    timer.start(TimerMode::Repeated, Duration::from_millis(25), move || {
        let Some(window) = weak.upgrade() else { return };
        if let Ok(request) = std::fs::read_to_string(&restore) {
            std::fs::remove_file(&restore).expect("consume the focus restoration request");
            if let Ok(original) = request.trim().parse::<isize>() {
                let mut foreground_process = 0;
                // Windows grants foreground activation to the process that currently owns it.
                unsafe {
                    GetWindowThreadProcessId(GetForegroundWindow(), &mut foreground_process);
                    if foreground_process == std::process::id() {
                        SetForegroundWindow(original);
                    }
                }
            }
        }
        let snapshot = json!({
            "title": {"value": window.get_title_value().as_str(), "focused": window.get_title_focused(),
                      "edits": window.get_title_edits(), "accepts": window.get_title_accepts()},
            "notes": {"value": window.get_notes_value().as_str(), "focused": window.get_notes_focused(),
                      "edits": window.get_notes_edits()},
            "slintScale": window.window().scale_factor(),
            "winitScale": window.window().with_winit_window(|native| native.scale_factor()),
        })
        .to_string();
        if snapshot != previous {
            std::fs::write(&path, &snapshot).expect("write the IME editor state");
            previous = snapshot;
        }
    });
    slint::run_event_loop()
}
