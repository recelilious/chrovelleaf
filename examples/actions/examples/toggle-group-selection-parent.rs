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

fn tab_to_host_item(ui: &ToggleSelectionWindow, tab_count: u8) {
    ui.invoke_start_before();
    for _ in 0..tab_count {
        press(ui, Key::Tab.into());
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
        "host-focus-a" => tab_to_host_item(ui, 1),
        "host-focus-b" => tab_to_host_item(ui, 2),
        "reject-b" => {
            ui.set_accept_standalone(false);
            tab_to_host_item(ui, 2);
            press(ui, ' ');
            ui.set_accept_standalone(true);
        }
        "pointer-a" => click(ui, 0., 0.),
        "pointer-disabled" if ui.get_standalone_probe() => click(ui, 104., 0.),
        "pointer-disabled" if ui.get_segment_probe() => click(ui, 72., 0.),
        "pointer-disabled" => click(ui, 0., 80.),
        "host-disabled" if ui.get_standalone_probe() => ui.set_hosted_key("c".into()),
        "host-disabled" if ui.get_segment_probe() => ui.set_segment_key("c".into()),
        "host-disabled" => ui.set_single_key("c".into()),
        "host-clear" if ui.get_standalone_probe() => ui.set_hosted_key("".into()),
        "host-clear" if ui.get_segment_probe() => ui.set_segment_key("".into()),
        "host-clear" => ui.set_single_key("".into()),
        "vertical" => ui.set_vertical(true),
        "multi" => ui.set_multi(true),
        "single" => ui.set_multi(false),
        "outside" => ui.invoke_focus_outside(),
        "key-current" => press(ui, ' '),
        "arrow-b" => {
            ui.invoke_start_before();
            for key in [Key::Tab, Key::RightArrow] {
                press(ui, key.into());
            }
        }
        "focus-b" => {
            ui.invoke_start_before();
            press(ui, Key::Tab.into());
            if ui.get_active_key() == "a" {
                let forward = if ui.get_segment_probe() {
                    Key::RightArrow
                } else {
                    Key::DownArrow
                };
                press(ui, forward.into());
            }
        }
        "remove-c" => ui.invoke_set_segments(false, false),
        "restore-c" => ui.invoke_set_segments(true, false),
        "replace-b" => ui.invoke_set_segments(true, true),
        "host-a" if ui.get_standalone_probe() => ui.set_hosted_key("a".into()),
        "host-b" if ui.get_standalone_probe() => ui.set_hosted_key("b".into()),
        "host-a" => ui.set_segment_key("a".into()),
        "host-b" => ui.set_segment_key("b".into()),
        "rtl" => ui.set_segment_rtl(true),
        "rtl-arrow" => press(ui, Key::RightArrow.into()),
        "disable" => ui.set_disabled(true),
        "exit" => slint::quit_event_loop().unwrap(),
        _ => panic!("Unknown command: {command}"),
    }
}

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let mut args = std::env::args_os().skip(1);
    let directory = PathBuf::from(args.next().ok_or("Pass a trace directory")?);
    let profile = args.next();
    let (segment_probe, standalone_probe) = match profile.as_deref() {
        None => (false, false),
        Some(flag) if flag == "--segment" => (true, false),
        Some(flag) if flag == "--standalone" => (false, true),
        _ => return Err("Expected --segment or --standalone".into()),
    };
    let ui = ToggleSelectionWindow::new()?;
    ui.set_segment_probe(segment_probe);
    ui.set_standalone_probe(standalone_probe);
    if segment_probe {
        ui.set_segment_key("a".into());
    }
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
    if segment_probe {
        let commits = events.clone();
        let weak = ui.as_weak();
        ui.on_segment_commit(move |key| {
            let ui = weak.upgrade().unwrap();
            commits
                .borrow_mut()
                .push(format!("segment:{key}:{}", ui.get_segment_key()));
        });
    }

    if standalone_probe {
        let commits = events.clone();
        let weak = ui.as_weak();
        ui.on_standalone_commit(move |key| {
            let ui = weak.upgrade().unwrap();
            commits
                .borrow_mut()
                .push(format!("standalone:{key}:{}", ui.get_hosted_key()));
        });
    }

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
        let chosen = if standalone_probe {
            ui.get_hosted_key()
        } else if segment_probe {
            ui.get_segment_key()
        } else {
            ui.get_single_key()
        };
        let state = format!(
            "{}\t{}\t{}\t{}",
            chosen,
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
