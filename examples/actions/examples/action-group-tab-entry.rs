// SPDX-License-Identifier: Apache-2.0

use slint::platform::{update_timers_and_animations, Key, WindowEvent};
use slint::{ComponentHandle, LogicalSize, Model, ModelRc, SharedString, VecModel};
use std::{cell::RefCell, error::Error, rc::Rc, time::Duration};

slint::include_modules!();

fn model<T: Clone + 'static>(values: Vec<T>) -> ModelRc<T> {
    ModelRc::new(VecModel::from(values))
}

fn items(profile: &str) -> Vec<ActionItem> {
    let keys: &[&str] = match profile {
        "empty" => &[],
        "boundaries" => &["x", "a", "b", "c", "y"],
        _ => &["a", "b", "c"],
    };
    keys.iter()
        .map(|&key| ActionItem {
            key: key.into(),
            text: key.into(),
            disabled: key == "x" || key == "y" || (profile == "one" && key != "b"),
            pending: profile == "pending" && key == "c",
            ..Default::default()
        })
        .collect()
}

fn key(ui: &ActionTabWindow, key: Key, down: bool) {
    let text = char::from(key).into();
    ui.window().dispatch_event(if down {
        WindowEvent::KeyPressed { text }
    } else {
        WindowEvent::KeyReleased { text }
    });
    update_timers_and_animations();
}

fn press(ui: &ActionTabWindow, input: Key, backwards: bool) {
    if backwards {
        key(ui, Key::Shift, true);
    }
    key(ui, input, true);
    key(ui, input, false);
    if backwards {
        key(ui, Key::Shift, false);
    }
}

fn print_stage(ui: &ActionTabWindow, events: &RefCell<Vec<String>>, name: &str, kind: i32) {
    let mut selected: Vec<_> = if kind == 2 {
        ui.get_multiple()
            .iter()
            .map(|key| key.to_string())
            .collect()
    } else {
        vec![ui.get_selection().to_string()]
    };
    selected.sort();
    println!(
        "{name}\t{}\t{}\t{}",
        ui.get_focused(),
        events.take().join("/"),
        selected.join(",")
    );
}

fn layout(ui: &ActionTabWindow) {
    update_timers_and_animations();
    ui.window()
        .take_snapshot()
        .expect("render the probe window");
    update_timers_and_animations();
}

fn run(ui: &ActionTabWindow, events: &RefCell<Vec<String>>) {
    ui.window()
        .dispatch_event(WindowEvent::WindowActiveChanged(true));
    for (kind, control) in ["action", "single", "multiple", "segment"]
        .into_iter()
        .enumerate()
    {
        let kind = kind as i32;
        for rtl in [false, true] {
            for vertical in [false, true] {
                if kind == 3 && vertical {
                    continue;
                }
                for profile in [
                    "standard",
                    "boundaries",
                    "one",
                    "disabled",
                    "empty",
                    if kind == 0 { "pending" } else { "selected" },
                ] {
                    for reverse in [false, true] {
                        ui.invoke_start_at_after(reverse);
                        ui.set_mounted(false);
                        layout(ui);
                        ui.set_kind(kind);
                        ui.set_rtl(rtl);
                        ui.set_vertical(vertical);
                        ui.set_group_enabled(profile != "disabled");
                        ui.set_items(model(items(profile)));
                        let selected = profile == "selected";
                        ui.set_selection(if selected && kind != 2 { "b" } else { "" }.into());
                        ui.set_multiple(model(if selected && kind == 2 {
                            vec!["b".into()]
                        } else {
                            vec![]
                        }));
                        events.take();
                        ui.set_mounted(true);
                        layout(ui);
                        let id = format!("{control}/{rtl}/{vertical}/{profile}/{reverse}");
                        let stage = |name| print_stage(ui, events, &format!("{id}/{name}"), kind);
                        stage("initial");
                        press(ui, Key::Tab, reverse);
                        stage("entry");
                        press(ui, Key::Space, false);
                        stage("activate");
                        let arrow = match (vertical, reverse == rtl, reverse) {
                            (true, _, true) => Key::UpArrow,
                            (true, _, false) => Key::DownArrow,
                            (false, true, _) => Key::RightArrow,
                            (false, false, _) => Key::LeftArrow,
                        };
                        press(ui, arrow, false);
                        stage("arrow");
                        press(ui, Key::Tab, reverse);
                        stage("exit");
                        press(ui, Key::Tab, !reverse);
                        stage("return");
                        press(ui, Key::Tab, !reverse);
                        stage("otherExit");
                    }
                }
            }
        }
    }
}

fn main() -> Result<(), Box<dyn Error>> {
    let report_panic = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        report_panic(info);
        std::process::exit(1);
    }));
    let ui = ActionTabWindow::new()?;
    ui.set_frameless(cfg!(target_os = "linux"));
    ui.window().set_size(LogicalSize::new(410., 320.));
    let events = Rc::new(RefCell::new(Vec::new()));
    let callback_events = events.clone();
    let weak = ui.as_weak();
    ui.on_record(move |event, row, on| {
        let ui = weak.unwrap();
        let mut report_key = row.to_string();
        if event == "selection" {
            if ui.get_kind() == 2 {
                let mut new: Vec<SharedString> =
                    ui.get_multiple().iter().filter(|key| key != &row).collect();
                if on {
                    new.push(row);
                }
                report_key = new
                    .iter()
                    .map(ToString::to_string)
                    .collect::<Vec<_>>()
                    .join(",");
                ui.set_multiple(model(new));
            } else if !on {
                report_key.clear();
            }
        }
        callback_events
            .borrow_mut()
            .push(format!("{event}:{report_key}"));
    });
    let weak = ui.as_weak();
    slint::Timer::single_shot(Duration::from_secs(4), move || {
        let ui = weak.unwrap();
        println!(
            "fixture: scale={} frameless={}",
            ui.window().scale_factor(),
            ui.get_frameless()
        );
        run(&ui, &events);
        println!("fixture: recorded 168 action-group focus cases");
        slint::quit_event_loop().unwrap();
    });
    Ok(ui.run()?)
}
