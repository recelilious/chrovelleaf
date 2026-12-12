// SPDX-License-Identifier: Apache-2.0

use slint::platform::{update_timers_and_animations, Key, PointerEventButton, WindowEvent};
use slint::{
    ComponentHandle, LogicalPosition, LogicalSize, Model, ModelRc, SharedString, VecModel,
};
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

struct Case<'a> {
    kind: i32,
    rtl: bool,
    vertical: bool,
    profile: &'a str,
    reverse: bool,
}

impl Case<'_> {
    fn mount(&self, ui: &ActionTabWindow, events: &RefCell<Vec<String>>) {
        ui.invoke_start_at_after(self.reverse);
        ui.set_mounted(false);
        layout(ui);
        ui.set_kind(self.kind);
        ui.set_rtl(self.rtl);
        ui.set_vertical(self.vertical);
        ui.set_group_enabled(self.profile != "disabled");
        ui.set_programmatic_entry(false);
        ui.set_items(model(items(self.profile)));
        let selected = self.profile == "selected";
        ui.set_selection(if selected && self.kind != 2 { "b" } else { "" }.into());
        ui.set_multiple(model(if selected && self.kind == 2 {
            vec!["b".into()]
        } else {
            vec![]
        }));
        events.take();
        ui.set_mounted(true);
        layout(ui);
    }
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
                        Case {
                            kind,
                            rtl,
                            vertical,
                            profile,
                            reverse,
                        }
                        .mount(ui, events);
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
    run_mutations(ui, events);
    run_pointer(ui, events);
}

fn run_mutations(ui: &ActionTabWindow, events: &RefCell<Vec<String>>) {
    for (kind, control) in ["action", "single", "multiple", "segment"]
        .into_iter()
        .enumerate()
    {
        let kind = kind as i32;
        for rtl in [false, true] {
            for change in ["disable", "remove"] {
                for outside in [false, true] {
                    Case {
                        kind,
                        rtl,
                        vertical: false,
                        profile: "standard",
                        reverse: false,
                    }
                    .mount(ui, events);
                    events.take();
                    let id = format!("mutation/{control}/{rtl}/{change}/{outside}");
                    let stage = |name| print_stage(ui, events, &format!("{id}/{name}"), kind);
                    let forward = if rtl { Key::LeftArrow } else { Key::RightArrow };
                    let backward = if rtl { Key::RightArrow } else { Key::LeftArrow };
                    press(ui, Key::Tab, false);
                    press(ui, forward, false);
                    stage("focused");
                    if outside {
                        press(ui, Key::Tab, false);
                    }
                    stage("beforeMutation");
                    let mut updated = items("standard");
                    if change == "disable" {
                        updated[1].disabled = true;
                    } else {
                        updated.remove(1);
                    }
                    ui.set_items(model(updated));
                    layout(ui);
                    stage("afterMutation");
                    if outside {
                        press(ui, Key::Tab, true);
                    }
                    stage("entry");
                    press(ui, if outside { backward } else { forward }, false);
                    stage("arrow");
                }
            }
        }
    }
}

fn run_pointer(ui: &ActionTabWindow, events: &RefCell<Vec<String>>) {
    for (kind, control) in ["action", "single", "multiple", "segment"]
        .into_iter()
        .enumerate()
    {
        let kind = kind as i32;
        for rtl in [false, true] {
            Case {
                kind,
                rtl,
                vertical: false,
                profile: "standard",
                reverse: false,
            }
            .mount(ui, events);
            events.take();
            let stage =
                |name| print_stage(ui, events, &format!("other/{control}/{rtl}/{name}"), kind);
            ui.set_programmatic_entry(true);
            layout(ui);
            stage("programmatic");
            let position = LogicalPosition::new(132., 65.);
            let button = PointerEventButton::Left;
            ui.window()
                .dispatch_event(WindowEvent::PointerMoved { position });
            ui.window()
                .dispatch_event(WindowEvent::PointerPressed { position, button });
            ui.window()
                .dispatch_event(WindowEvent::PointerReleased { position, button });
            update_timers_and_animations();
            stage("pointer");
            press(ui, Key::Tab, false);
            stage("exit");
            press(ui, Key::Tab, true);
            stage("return");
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
        println!(
            "fixture: recorded 168 action-group focus cases, 32 mutations and 8 pointer cases"
        );
        slint::quit_event_loop().unwrap();
    });
    Ok(ui.run()?)
}
