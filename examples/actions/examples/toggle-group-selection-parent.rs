// SPDX-License-Identifier: Apache-2.0
use slint::platform::{Key, PointerEventButton, WindowEvent};
use slint::{
    ComponentHandle, LogicalPosition, Model, ModelRc, SharedString, Timer, TimerMode, VecModel,
};
use std::cell::{Cell, RefCell};
use std::io::ErrorKind;
use std::path::PathBuf;
use std::rc::Rc;
use std::time::Duration;

slint::include_modules!();

fn press(ui: &ToggleSelectionWindow, key: char) {
    for event in [
        WindowEvent::KeyPressed { text: key.into() },
        WindowEvent::KeyReleased { text: key.into() },
    ] {
        ui.window().dispatch_event(event);
    }
}

fn click(ui: &ToggleSelectionWindow, x: f32, y: f32) {
    let position = LogicalPosition::new(ui.get_primary_x() + x, ui.get_primary_y() + y);
    let button = PointerEventButton::Left;
    for event in [
        WindowEvent::PointerMoved { position },
        WindowEvent::PointerPressed { position, button },
        WindowEvent::PointerReleased { position, button },
        WindowEvent::PointerExited,
    ] {
        ui.window().dispatch_event(event);
    }
}

fn execute(ui: &ToggleSelectionWindow, command: &str) {
    match command {
        "observe" => {}
        "key-b" => {
            ui.invoke_start_before();
            for key in [Key::Tab.into(), Key::RightArrow.into(), ' '] {
                press(ui, key);
            }
        }
        "pointer-a" => click(ui, 0., 0.),
        "pointer-disabled" => click(ui, 0., 80.),
        "host-disabled" => ui.set_single_key("c".into()),
        "host-clear" => ui.set_single_key("".into()),
        "vertical" => ui.set_vertical(true),
        "multi" => ui.set_multi(true),
        "single" => ui.set_multi(false),
        "outside" => ui.invoke_focus_outside(),
        "key-current" => press(ui, ' '),
        "focus-b" => {
            ui.invoke_start_before();
            press(ui, Key::Tab.into());
            if ui.get_active_key() == "a" {
                press(ui, Key::DownArrow.into());
            }
        }
        "disable" => ui.set_disabled(true),
        "exit" => slint::quit_event_loop().unwrap(),
        _ => panic!("Unknown command: {command}"),
    }
}

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let directory = PathBuf::from(std::env::args_os().nth(1).ok_or("Pass a trace directory")?);
    let ui = ToggleSelectionWindow::new()?;
    let events = Rc::new(RefCell::new(Vec::new()));
    let changes = events.clone();
    let weak = ui.as_weak();
    ui.on_selection(move |key, selected| {
        let ui = weak.upgrade().unwrap();
        if ui.get_multi() {
            let mut keys: Vec<SharedString> = ui.get_multi_keys().iter().collect();
            if selected {
                keys.push(key.clone());
            } else {
                keys.retain(|same| same != &key);
            }
            ui.set_multi_keys(ModelRc::new(VecModel::from(keys)));
        }
        changes.borrow_mut().push(format!(
            "selection:{key}:{selected}:{}",
            ui.get_single_key()
        ));
    });
    let actions = events.clone();
    ui.on_trigger(move |key| actions.borrow_mut().push(format!("activate:{key}")));

    let weak = ui.as_weak();
    let timer = Timer::default();
    let sequence = Cell::new(0);
    timer.start(TimerMode::Repeated, Duration::from_millis(30), move || {
        let index = sequence.get();
        let command = match std::fs::read_to_string(directory.join(format!("command-{index}"))) {
            Ok(command) => command,
            Err(error) if error.kind() == ErrorKind::NotFound => return,
            Err(error) => panic!("Read provider test input: {error}"),
        };
        let ui = weak.upgrade().unwrap();
        execute(&ui, command.trim());
        let keys = ui
            .get_multi_keys()
            .iter()
            .map(|key| key.to_string())
            .collect::<Vec<_>>();
        let state = format!(
            "{}\t{}\t{}\t{}",
            ui.get_single_key(),
            keys.join(","),
            ui.get_active_key(),
            events.take().join(","),
        );
        let temporary = directory.join("result.tmp");
        std::fs::write(&temporary, state).unwrap();
        std::fs::rename(temporary, directory.join(format!("result-{index}"))).unwrap();
        sequence.set(index + 1);
    });
    ui.run()?;
    Ok(())
}
