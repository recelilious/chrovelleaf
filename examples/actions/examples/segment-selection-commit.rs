// SPDX-License-Identifier: Apache-2.0

use slint::platform::{update_timers_and_animations, Key, PointerEventButton, WindowEvent};
use slint::{
    ComponentHandle, LogicalPosition, LogicalSize, Model, ModelRc, SharedString, VecModel,
};
use std::{cell::RefCell, error::Error, fs::File, io::Write, rc::Rc, time::Duration};

slint::include_modules!();

#[derive(Clone, Copy, PartialEq)]
enum Policy {
    Implicit,
    Default,
    Accept,
    Reject,
    ReadOnly,
}

impl Policy {
    fn name(self) -> &'static str {
        match self {
            Self::Implicit => "implicit",
            Self::Default => "default",
            Self::Accept => "accept",
            Self::Reject => "reject",
            Self::ReadOnly => "read-only",
        }
    }

    fn initial(self) -> &'static str {
        match self {
            Self::Implicit => "",
            Self::Default => "b",
            _ => "a",
        }
    }

    fn controlled(self) -> bool {
        matches!(self, Self::Accept | Self::Reject | Self::ReadOnly)
    }
}

struct Events {
    policy: Policy,
    host_value: String,
    visible: Vec<String>,
    offered: Vec<String>,
}

impl Events {
    fn new(policy: Policy) -> Self {
        Self {
            policy,
            host_value: policy.initial().into(),
            visible: vec![],
            offered: vec![],
        }
    }
}

fn model<T: Clone + 'static>(values: Vec<T>) -> ModelRc<T> {
    ModelRc::new(VecModel::from(values))
}

fn mount(ui: &ActionTabWindow, events: &RefCell<Events>, policy: Policy, kind: i32, keep: bool) {
    ui.invoke_start_at_after(false);
    ui.set_mounted(false);
    settle_layout(ui);
    ui.set_kind(kind);
    ui.set_group_enabled(true);
    ui.set_keep_toggle_selection(keep);
    ui.set_items(model(
        ["a", "b", "x"]
            .into_iter()
            .map(|key| ActionItem {
                key: key.into(),
                text: key.into(),
                disabled: key == "x",
                ..Default::default()
            })
            .collect(),
    ));
    ui.set_selection(if kind == 0 { "" } else { policy.initial() }.into());
    ui.set_multiple(model(Vec::new()));
    events.replace(Events::new(policy));
    ui.set_mounted(true);
    settle_layout(ui);
}

fn settle_layout(ui: &ActionTabWindow) {
    update_timers_and_animations();
    ui.window()
        .take_snapshot()
        .expect("render the probe window");
    update_timers_and_animations();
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

fn press(ui: &ActionTabWindow, input: Key) {
    key(ui, input, true);
    key(ui, input, false);
}

fn pointer(ui: &ActionTabWindow, x: f32, down: bool) {
    let position = LogicalPosition::new(x, 65.);
    let button = PointerEventButton::Left;
    if down {
        ui.window()
            .dispatch_event(WindowEvent::PointerMoved { position });
    }
    ui.window().dispatch_event(if down {
        WindowEvent::PointerPressed { position, button }
    } else {
        WindowEvent::PointerReleased { position, button }
    });
    update_timers_and_animations();
}

fn record(ui: &ActionTabWindow, events: &RefCell<Events>, stage: &str) {
    let mut events = events.borrow_mut();
    let selected = if ui.get_kind() == 2 {
        ui.get_multiple()
            .iter()
            .map(|key| key.to_string())
            .collect::<Vec<_>>()
            .join(",")
    } else {
        ui.get_selection().into()
    };
    println!(
        "{stage}\t{}\t{}\t{selected}\t{}",
        ui.get_focused(),
        events.visible.join("/"),
        events.offered.join("/")
    );
    events.visible.clear();
    events.offered.clear();
}

fn run(ui: &ActionTabWindow, events: &RefCell<Events>) {
    ui.window()
        .dispatch_event(WindowEvent::WindowActiveChanged(true));
    for policy in [
        Policy::Implicit,
        Policy::Default,
        Policy::Accept,
        Policy::Reject,
        Policy::ReadOnly,
    ] {
        for input in ["Space", "Enter", "click"] {
            mount(ui, events, policy, 3, false);
            let id = format!("commit/{}/{input}", policy.name());
            let stage = |name: &str| record(ui, events, &format!("{id}/{name}"));
            stage("initial");
            if input != "click" {
                press(ui, Key::Tab);
            }
            for (index, target) in ["a", "a", "b", "b", "a", "a"].into_iter().enumerate() {
                if input == "click" {
                    let x = if target == "a" { 60. } else { 132. };
                    pointer(ui, x, true);
                    stage(&format!("down-{index}"));
                    pointer(ui, x, false);
                } else {
                    if ui.get_focused() != target {
                        press(
                            ui,
                            if target == "a" {
                                Key::LeftArrow
                            } else {
                                Key::RightArrow
                            },
                        );
                    }
                    let input = if input == "Space" {
                        Key::Space
                    } else {
                        Key::Return
                    };
                    key(ui, input, true);
                    ui.window().dispatch_event(WindowEvent::KeyPressRepeated {
                        text: char::from(input).into(),
                    });
                    update_timers_and_animations();
                    stage(&format!("down-{index}"));
                    key(ui, input, false);
                }
                stage(&format!("up-{index}"));
            }
            pointer(ui, 204., true);
            pointer(ui, 204., false);
            stage("disabled");
            pointer(ui, 60., true);
            let outside = LogicalPosition::new(380., 200.);
            ui.window()
                .dispatch_event(WindowEvent::PointerMoved { position: outside });
            ui.window().dispatch_event(WindowEvent::PointerReleased {
                position: outside,
                button: PointerEventButton::Left,
            });
            update_timers_and_animations();
            stage("cancelled");
            if policy.controlled() {
                ui.set_selection("b".into());
                events.borrow_mut().host_value = "b".into();
                settle_layout(ui);
                stage("programmatic");
            }
        }
    }
    for (name, kind, keep) in [
        ("action", 0, false),
        ("toggle-deselect", 1, false),
        ("toggle-keep", 1, true),
        ("multiple-keep", 2, true),
    ] {
        mount(ui, events, Policy::Accept, kind, keep);
        if kind == 2 {
            ui.set_multiple(model(vec!["a".into()]));
        }
        for (index, x) in [60., 60., 132., 132.].into_iter().enumerate() {
            pointer(ui, x, true);
            pointer(ui, x, false);
            record(ui, events, &format!("control/{name}/{index}"));
        }
    }
}

fn observe(ui: &ActionTabWindow, events: Rc<RefCell<Events>>, accessibility: Option<File>) {
    let weak = ui.as_weak();
    let accessibility = RefCell::new(accessibility);
    ui.on_record(move |event, row, on| {
        let ui = weak.unwrap();
        let mut events = events.borrow_mut();
        let mut reported = row.to_string();
        if event == "selection" {
            match ui.get_kind() {
                2 => {
                    let mut selection: Vec<SharedString> =
                        ui.get_multiple().iter().filter(|key| key != &row).collect();
                    if on {
                        selection.push(row);
                    }
                    reported = selection
                        .iter()
                        .map(ToString::to_string)
                        .collect::<Vec<_>>()
                        .join(",");
                    ui.set_multiple(model(selection));
                }
                3 => {
                    events
                        .offered
                        .push(format!("{reported}:{}", ui.get_selection()));
                    match events.policy {
                        Policy::Reject | Policy::ReadOnly => {
                            ui.set_selection(events.host_value.as_str().into())
                        }
                        Policy::Accept => events.host_value = reported.clone(),
                        _ => {}
                    }
                    if let Some(output) = accessibility.borrow_mut().as_mut() {
                        writeln!(output, "{reported}\t{}", ui.get_selection())
                            .expect("write accessible commit receipt");
                    }
                    if events.policy == Policy::ReadOnly {
                        return;
                    }
                }
                _ if !on => reported.clear(),
                _ => {}
            }
        }
        events.visible.push(format!("{event}:{reported}"));
    });
}

fn main() -> Result<(), Box<dyn Error>> {
    let report_panic = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        report_panic(info);
        std::process::exit(1);
    }));
    let args: Vec<_> = std::env::args_os().skip(1).collect();
    let accessibility = match args.as_slice() {
        [] => None,
        [flag, path] if flag == "--accessibility" => Some(File::create(path)?),
        _ => return Err("Usage: segment-selection-commit [--accessibility TRACE]".into()),
    };
    let run_accessibility = accessibility.is_some();
    let ui = ActionTabWindow::new()?;
    ui.set_frameless(cfg!(target_os = "linux"));
    ui.window().set_size(LogicalSize::new(410., 320.));
    let events = Rc::new(RefCell::new(Events::new(Policy::Implicit)));
    observe(&ui, events.clone(), accessibility);
    let weak = ui.as_weak();
    slint::Timer::single_shot(Duration::from_secs(4), move || {
        let ui = weak.unwrap();
        println!(
            "fixture: scale={} frameless={}",
            ui.window().scale_factor(),
            ui.get_frameless()
        );
        if run_accessibility {
            mount(&ui, &events, Policy::Accept, 3, false);
            println!("fixture: segment accessibility ready");
        } else {
            run(&ui, &events);
            println!("fixture: recorded 15 segment commit profiles and four action group controls");
            slint::quit_event_loop().unwrap();
        }
    });
    Ok(ui.run()?)
}
