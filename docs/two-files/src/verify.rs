use crate::{Result, SharedState, TwoFiles, NOTES, NOTES_TEXT, THEME, THEME_TEXT};
use slint::{
    platform::{Key, WindowEvent},
    ComponentHandle, SharedString, Timer, TimerMode,
};
use std::{cell::RefCell, fs::File, path::Path, rc::Rc, time::Duration};

pub(crate) fn run(ui: &TwoFiles, state: SharedState, destination: &Path) -> Result<()> {
    std::fs::create_dir_all(destination)?;
    let destination = destination.to_owned();
    ui.show()?;
    let weak = ui.as_weak();
    let result = Rc::new(RefCell::new(None));
    let complete = result.clone();
    let mut phase = 0;
    let timer = Timer::default();
    timer.start(TimerMode::Repeated, Duration::from_millis(25), move || {
        if let Err(error) = step(&weak.unwrap(), &state, &destination, phase) {
            complete.replace(Some(Err(error)));
        } else if phase == 8 {
            complete.replace(Some(Ok(())));
        }
        phase += 1;
        if complete.borrow().is_some() {
            slint::quit_event_loop().expect("stop the verification event loop");
        }
    });
    slint::run_event_loop()?;
    timer.stop();
    ui.hide()?;
    result
        .replace(None)
        .ok_or("verification was closed early")??;
    println!("PASS: consistent document, independent tree focus, background switch and exact Read permission.");
    Ok(())
}

fn step(ui: &TwoFiles, state: &SharedState, output: &Path, phase: usize) -> Result<()> {
    match phase {
        0 => {
            ui.window()
                .dispatch_event(WindowEvent::WindowActiveChanged(true));
            ui.invoke_focus_editor();
        }
        1 => {
            check_document(ui, NOTES, "notes.txt", NOTES_TEXT)?;
            check(ui.get_editor_focused(), "initial focus is in the editor")?;
            snapshot(ui, output, "resting.png")?;
            insert_first(ui, 'N');
            check_files(state, &format!("N{NOTES_TEXT}"), THEME_TEXT)?;
            key(ui, Key::Backspace);
            check_files(state, NOTES_TEXT, THEME_TEXT)?;
            tab_until(ui, true, TwoFiles::get_navigator_focused)?;
            key(ui, Key::DownArrow);
        }
        2 => {
            check_document(ui, NOTES, "notes.txt", NOTES_TEXT)?;
            check(
                ui.get_navigator_focused(),
                "keyboard focus stays in the tree",
            )?;
            check(
                state.borrow().nav.focused_key() == Some(THEME),
                "theme.txt receives focus",
            )?;
            check(
                state.borrow().user_opens == 0,
                "moving tree focus requests no open",
            )?;
            snapshot(ui, output, "tree-focus.png")?;
            key(ui, Key::Return);
        }
        3 => {
            check_document(ui, THEME, "theme.txt", THEME_TEXT)?;
            check(state.borrow().user_opens == 1, "Enter requests one open")?;
            check(ui.get_navigator_focused(), "Enter leaves focus in the tree")?;
            key(ui, 't');
            check_files(state, NOTES_TEXT, THEME_TEXT)?;
            tab_until(ui, false, TwoFiles::get_editor_focused)?;
            insert_first(ui, 'T');
            check_files(state, NOTES_TEXT, &format!("T{THEME_TEXT}"))?;
            key(ui, Key::F6);
        }
        4 => {
            check_document(ui, NOTES, "notes.txt", NOTES_TEXT)?;
            check(
                ui.get_editor_focused(),
                "the host switch retains editor focus",
            )?;
            check(
                state.borrow().user_opens == 1,
                "the host switch does not invoke a user action",
            )?;
            snapshot(ui, output, "host-switch.png")?;
            insert_first(ui, 'H');
            check_files(state, &format!("H{NOTES_TEXT}"), &format!("T{THEME_TEXT}"))?;
            key(ui, Key::Tab);
        }
        5 => {
            check(
                ui.get_permission_focused() == "chat",
                "Tab enters the selected Chat radio",
            )?;
            key(ui, Key::RightArrow);
        }
        6 => {
            check(
                ui.get_permission_focused() == "read",
                "Right moves focus to Read",
            )?;
            check(ui.get_permission() == "read", "Right selects Read")?;
            check(
                state.borrow().received.is_empty(),
                "changing permission sends nothing",
            )?;
            key(ui, Key::Tab);
        }
        7 => {
            check(ui.get_send_focused(), "Tab moves to Send sample request")?;
            key(ui, Key::Return);
        }
        8 => {
            check(
                state.borrow().received.as_slice() == [SharedString::from("read")],
                "the in-memory handler receives exactly one request with Read",
            )?;
        }
        _ => unreachable!(),
    }
    Ok(())
}

fn check_document(ui: &TwoFiles, key: &str, name: &str, text: &str) -> Result<()> {
    check(
        ui.get_document().key == key,
        "the committed document key matches",
    )?;
    check(
        ui.get_effective_tab() == key,
        "the selected tab matches the document",
    )?;
    check(
        ui.get_shown_path() == format!("Workshop / {name}"),
        "the path matches the document",
    )?;
    check(
        ui.get_draft() == text,
        "the displayed editor text matches the document",
    )
}

fn check_files(state: &SharedState, notes: &str, theme: &str) -> Result<()> {
    let state = state.borrow();
    check(
        state.docs[0].text == notes,
        "notes.txt received the expected edits",
    )?;
    check(
        state.docs[1].text == theme,
        "theme.txt received the expected edits",
    )
}

fn check(expectation: bool, label: &str) -> Result<()> {
    if expectation {
        Ok(())
    } else {
        Err(format!("Verification failed: {label}").into())
    }
}

fn tab_until(ui: &TwoFiles, backwards: bool, focused: impl Fn(&TwoFiles) -> bool) -> Result<()> {
    for _ in 0..3 {
        if backwards {
            modified_key(ui, Key::Shift, Key::Tab);
        } else {
            key(ui, Key::Tab);
        }
        if focused(ui) {
            return Ok(());
        }
    }
    Err("Verification failed: tree and editor must be reachable by Tab through the splitter and tabs".into())
}

fn insert_first(ui: &TwoFiles, character: char) {
    modified_key(ui, Key::Control, Key::Home);
    key(ui, character);
}

fn modified_key(ui: &TwoFiles, modifier: Key, character: Key) {
    let modifier = char::from(modifier);
    ui.window().dispatch_event(WindowEvent::KeyPressed {
        text: modifier.into(),
    });
    key(ui, character);
    ui.window().dispatch_event(WindowEvent::KeyReleased {
        text: modifier.into(),
    });
}

fn key(ui: &TwoFiles, character: impl Into<char>) {
    let character = character.into();
    ui.window().dispatch_event(WindowEvent::KeyPressed {
        text: character.into(),
    });
    ui.window().dispatch_event(WindowEvent::KeyReleased {
        text: character.into(),
    });
}

fn snapshot(ui: &TwoFiles, output: &Path, name: &str) -> Result<()> {
    let frame = ui.window().take_snapshot()?;
    check(
        frame.width() == 840 && frame.height() == 540,
        "capture is 840×540 at 1× scale",
    )?;
    let mut encoder = png::Encoder::new(
        File::create(output.join(name))?,
        frame.width(),
        frame.height(),
    );
    encoder.set_color(png::ColorType::Rgba);
    encoder.set_depth(png::BitDepth::Eight);
    encoder.write_header()?.write_image_data(frame.as_bytes())?;
    Ok(())
}
