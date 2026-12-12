use crate::{NumericValue, UnicodePacketWindow};
use serde_json::{json, Value};
use slint::platform::{Key, WindowEvent};
use slint::{winit_030::WinitWindowAccessor, ComponentHandle, Timer, TimerMode};
use std::{cell::RefCell, fs, path::PathBuf, rc::Rc, time::Duration};
use windows_sys::Win32::UI::WindowsAndMessaging::{
    GetForegroundWindow, GetWindowThreadProcessId, SetForegroundWindow,
};

fn snapshot(app: &UnicodePacketWindow, events: &[Value]) -> Value {
    let model = app.get_model();
    json!({
        "editor": app.get_editor().as_str(), "single": app.get_single().as_str(),
        "multiline": app.get_multiline().as_str(), "plain": app.get_plain().as_str(),
        "readonly": app.get_readonly_text().as_str(), "draft": app.get_draft().as_str(),
        "model": model.has_value.then_some(model.value), "events": events,
    })
}

fn select_backend() -> Result<(), slint::PlatformError> {
    slint::BackendSelector::new()
        .backend_name("winit".into())
        .renderer_name("software".into())
        .select()
}

pub(super) fn restore_foreground(previous: isize, owner: u32) {
    // The active fixture can return foreground permission before destroying its two windows.
    // Verify both owners in case either window changed during the guarded test.
    unsafe {
        let mut foreground_owner = 0;
        let mut previous_owner = 0;
        GetWindowThreadProcessId(GetForegroundWindow(), &mut foreground_owner);
        GetWindowThreadProcessId(previous, &mut previous_owner);
        if foreground_owner == std::process::id() && previous_owner == owner && owner != 0 {
            SetForegroundWindow(previous);
        }
    }
}

pub fn run(directory: PathBuf, previous: isize, owner: u32) -> Result<(), slint::PlatformError> {
    select_backend()?;
    let first = UnicodePacketWindow::new()?;
    let second = UnicodePacketWindow::new()?;
    first.set_window_name("A".into());
    second.set_window_name("B".into());
    first.show()?;

    let apps = [first.as_weak(), second.as_weak()];
    let mut events = Vec::new();
    for app in [&first, &second] {
        let log = Rc::new(RefCell::new(Vec::new()));
        let edits = log.clone();
        app.on_applied(move |editor, value| {
            edits
                .borrow_mut()
                .push(json!([editor.as_str(), value.as_str()]))
        });
        let numbers = log.clone();
        app.on_number_changed(move |value| {
            numbers
                .borrow_mut()
                .push(json!(["number", value.has_value.then_some(value.value)]))
        });
        events.push(log);
    }
    let mut next = 0;
    let timer = Timer::default();
    timer.start(TimerMode::Repeated, Duration::from_millis(16), move || {
        let Ok(request) = fs::read(directory.join(format!("{next}.req"))) else {
            return;
        };
        let request: Value = serde_json::from_slice(&request).expect("read the fixture request");
        let id = request["window"].as_u64().unwrap_or(0) as usize;
        let app = apps[id].unwrap();
        let editor = request["editor"].as_str().unwrap_or("single");
        match request["op"].as_str().expect("fixture operation") {
            "reset" => {
                let seed = request["seed"].as_str().unwrap_or("seed");
                app.set_single(seed.into());
                app.set_multiline(seed.into());
                app.set_plain(seed.into());
                app.set_readonly_text(seed.into());
                app.set_locale(request["locale"].as_str().unwrap_or("en-US").into());
                app.set_model(NumericValue {
                    has_value: true,
                    value: request["amount"].as_f64().unwrap_or(12.5) as f32,
                });
                app.invoke_focus_editor(editor.into(), true);
                events[id].borrow_mut().clear();
            }
            "focus" => app.invoke_focus_editor(editor.into(), true),
            "activate" => {
                app.show().expect("show the owned fixture window");
                app.window()
                    .with_winit_window(|window| window.focus_window());
            }
            "state" => {}
            "quit" => {
                restore_foreground(previous, owner);
                slint::quit_event_loop().expect("terminate the fixture loop");
            }
            operation => panic!("unknown fixture operation {operation}"),
        }
        let temporary = directory.join(format!("{next}.tmp"));
        let state = snapshot(&app, &events[id].borrow());
        fs::write(&temporary, serde_json::to_vec(&state).unwrap())
            .expect("write the fixture state");
        fs::rename(temporary, directory.join(format!("{next}.json")))
            .expect("publish the fixture state");
        next += 1;
    });
    slint::run_event_loop()
}

pub fn paste() -> Result<(), slint::PlatformError> {
    // The launcher owns the noninteractive station clipboard and provides CF_UNICODETEXT.
    select_backend()?;
    let app = UnicodePacketWindow::new()?;
    app.set_single("replace me".into());
    let edits = Rc::new(RefCell::new(Vec::new()));
    let events = edits.clone();
    app.on_applied(move |editor, text| events.borrow_mut().push((editor, text)));
    app.show()?;
    app.window()
        .dispatch_event(WindowEvent::WindowActiveChanged(true));
    app.invoke_focus_editor("single".into(), true);
    app.window().dispatch_event(WindowEvent::KeyPressed {
        text: Key::Control.into(),
    });
    app.window()
        .dispatch_event(WindowEvent::KeyPressed { text: "v".into() });
    app.window()
        .dispatch_event(WindowEvent::KeyReleased { text: "v".into() });
    app.window().dispatch_event(WindowEvent::KeyReleased {
        text: Key::Control.into(),
    });
    let expected = "A漢١𝟏𞥑𑁧😀";
    assert_eq!(app.get_editor(), "single");
    assert_eq!(app.get_single(), expected);
    assert_eq!(*edits.borrow(), [("single".into(), expected.into())]);
    println!("unicode-packet-paste:win32-clipboard:one-edit");
    app.hide()
}
