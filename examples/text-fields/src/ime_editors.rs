use crate::ImeEditorWindow;
use serde_json::json;
use slint::winit_030::{
    winit::event::{Ime, WindowEvent},
    EventResult, WinitWindowAccessor,
};
use slint::{ComponentHandle, Timer, TimerMode};
use std::{cell::RefCell, io::Write, path::PathBuf, rc::Rc, time::Duration};

#[link(name = "user32")]
extern "system" {
    fn GetForegroundWindow() -> isize;
    fn GetWindowThreadProcessId(window: isize, process: *mut u32) -> u32;
    fn SetForegroundWindow(window: isize) -> i32;
}

/// Keep password input out of the ordinary event and key logs.
pub fn masked(path: PathBuf) -> Result<(), slint::PlatformError> {
    let window = crate::PasswordWindow::new()?;
    window.set_password_value("".into());
    window.show()?;
    let composing = Rc::new(std::cell::Cell::new(false));
    let active = composing.clone();
    window.window().on_winit_window_event(move |_, event| {
        match event {
            WindowEvent::Ime(Ime::Preedit(text, _)) => active.set(!text.is_empty()),
            WindowEvent::Ime(Ime::Commit(_) | Ime::Disabled) => active.set(false),
            _ => (),
        }
        EventResult::Propagate
    });
    let timer = Timer::default();
    let weak = window.as_weak();
    let mut previous = String::new();
    timer.start(TimerMode::Repeated, Duration::from_millis(25), move || {
        let Some(window) = weak.upgrade() else { return };
        let snapshot = json!({
            "composing": composing.get(),
            "edits": window.get_password_edits(),
            "empty": window.get_password_value().is_empty(),
            "sampleCommitted": window.get_password_value() == "你好",
        })
        .to_string();
        if snapshot != previous {
            std::fs::write(&path, &snapshot).expect("write masked IME flags");
            previous = snapshot;
        }
    });
    slint::run_event_loop()
}

pub fn run(path: PathBuf, search_only: bool) -> Result<(), slint::PlatformError> {
    let window = ImeEditorWindow::new()?;
    window.set_search_only(search_only);
    window.show()?;

    let events = Rc::new(RefCell::new(
        std::fs::File::create(path.with_extension("events.jsonl"))
            .expect("create the winit IME trace"),
    ));
    if search_only {
        let actions = Rc::clone(&events);
        window.on_query_action(move |action, value| {
            let event =
                json!({"editor": "query", "action": action.as_str(), "value": value.as_str()});
            writeln!(actions.borrow_mut(), "{event}").expect("write the SearchField callback");
        });
    }
    window.window().on_winit_window_event(move |_, event| {
        let mut event = match event {
            WindowEvent::Ime(Ime::Preedit(text, range)) => {
                json!({"preedit": text, "selection": range})
            }
            WindowEvent::Ime(Ime::Commit(text)) => json!({"commit": text}),
            WindowEvent::KeyboardInput { event, .. } => json!({
                "key": format!("{:?}", event.logical_key),
                "state": format!("{:?}", event.state),
            }),
            WindowEvent::MouseInput { state, button, .. } if search_only => json!({
                "button": format!("{button:?}"),
                "state": format!("{state:?}"),
            }),
            _ => return EventResult::Propagate,
        };
        if search_only {
            event["editor"] = json!("query");
        }
        writeln!(events.borrow_mut(), "{event}").expect("write the winit IME trace");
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
            "query": {"value": window.get_query_value().as_str(), "focused": window.get_query_focused(),
                      "edits": window.get_query_edits(), "accepts": window.get_query_searches()},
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
