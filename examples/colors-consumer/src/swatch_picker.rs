use crate::{ColorSwatchItem, ColorValue, SwatchPickerWindow};
use serde_json::{json, Map, Value};
use slint::platform::{Key, WindowEvent};
use slint::{ComponentHandle, ModelRc, SharedString, VecModel, Window};
use std::{cell::RefCell, fs, path::Path, rc::Rc, time::Duration};

#[derive(Default)]
struct Controller {
    accepted: SharedString,
    allow_change: bool,
    requests: Vec<Value>,
}

pub fn run(plan: &Path, output: &Path, frameless: bool) -> Result<(), slint::PlatformError> {
    let plan: Value = serde_json::from_slice(&fs::read(plan).expect("read picker plan")).unwrap();
    let output = output.to_owned();
    let window = SwatchPickerWindow::new()?;
    window.set_frameless(frameless);
    let handle = window.as_weak();
    slint::Timer::single_shot(Duration::from_millis(180), move || {
        let window = handle.upgrade().unwrap();
        let profiles = measure(&window, &plan);
        fs::create_dir_all(&output).unwrap();
        let trace = json!({ "platform": std::env::consts::OS, "scale": window.window().scale_factor(), "profiles": profiles });
        fs::write(
            output.join("native.json"),
            serde_json::to_vec_pretty(&trace).unwrap(),
        )
        .unwrap();
        println!(
            "fixture: swatch picker captured {} profiles",
            profiles.len()
        );
        slint::quit_event_loop().unwrap();
    });
    window.run()
}

fn measure(window: &SwatchPickerWindow, plan: &Value) -> Map<String, Value> {
    let native = window.window();
    native.dispatch_event(WindowEvent::WindowActiveChanged(true));
    let control = Rc::new(RefCell::new(Controller::default()));
    let handle = window.as_weak();
    let state = control.clone();
    window.on_requested(move |key| {
        let window = handle.upgrade().unwrap();
        let mut state = state.borrow_mut();
        state
            .requests
            .push(json!({ "key": logical_key(key.as_str()), "observed": [logical_key(window.get_selected().as_str())] }));
        if state.allow_change {
            state.accepted = key;
        } else {
            window.set_selected(state.accepted.clone());
        }
    });
    let mut profiles = Map::new();
    for direction in ["ltr", "rtl"] {
        let rtl = direction == "rtl";
        window.set_rtl(rtl);
        for case in plan["cases"].as_array().unwrap() {
            let profile = format!("{}-{direction}", case["name"].as_str().unwrap());
            let selected: SharedString =
                format!("{profile}/{}", case["selected"].as_str().unwrap()).into();
            *control.borrow_mut() = Controller {
                accepted: selected.clone(),
                allow_change: true,
                requests: Vec::new(),
            };
            window.set_columns(case["columns"].as_i64().unwrap() as i32);
            window.set_items(ModelRc::new(VecModel::from(items(
                case,
                &plan["colors"],
                &profile,
            ))));
            window.set_selected(selected);
            window.invoke_focus_before();
            let mut steps = Vec::new();
            for action in case["actions"].as_array().unwrap() {
                let action = action.as_str().unwrap();
                match action.split_once(':') {
                    Some(("Set", key)) => {
                        let key: SharedString = format!("{profile}/{key}").into();
                        window.set_selected(key.clone());
                        control.borrow_mut().accepted = key;
                    }
                    Some(("Down", key)) => key_event(native, key_code(key, rtl), true),
                    Some(("Up", key)) => key_event(native, key_code(key, rtl), false),
                    None if action == "Accept" || action == "Reject" => {
                        control.borrow_mut().allow_change = action == "Accept"
                    }
                    None => {
                        if action == "ReverseTab" {
                            key_event(native, Key::Shift, true);
                        }
                        let key = key_code(action, rtl);
                        key_event(native, key, true);
                        key_event(native, key, false);
                        if action == "ReverseTab" {
                            key_event(native, Key::Shift, false);
                        }
                    }
                    _ => panic!("unknown fixture action {action}"),
                }
                steps.push(json!({ "action": action, "focus": logical_key(window.get_focus_owner().as_str()), "selected": [logical_key(window.get_selected().as_str())],
                    "requests": std::mem::take(&mut control.borrow_mut().requests) }));
            }
            profiles.insert(profile, json!({ "steps": steps }));
        }
    }
    profiles
}

// The native runner reuses a window. A profile owns distinct model keys as a fresh page does.
fn logical_key(key: &str) -> &str {
    key.split_once('/').map_or(key, |(_, suffix)| suffix)
}

fn items(case: &Value, colors: &Value, profile: &str) -> Vec<ColorSwatchItem> {
    case["items"]
        .as_str()
        .unwrap()
        .chars()
        .map(|letter| {
            let key = letter.to_string();
            let pigment = if case["duplicate"].as_str() == Some(&key) {
                "a"
            } else {
                &key
            };
            let channels = colors[pigment].as_array().unwrap();
            let amount = |index: usize| channels[index].as_f64().unwrap() as f32;
            ColorSwatchItem {
                key: format!("{profile}/{key}").into(),
                label: key.as_str().into(),
                value: ColorValue {
                    first: amount(0),
                    second: amount(1),
                    third: amount(2),
                    alpha: 1.,
                    ..Default::default()
                },
                disabled: case["disabled"]
                    .as_str()
                    .is_some_and(|disabled| disabled.contains(letter)),
            }
        })
        .collect()
}

fn key_event(window: &Window, key: Key, down: bool) {
    let text = key.into();
    window.dispatch_event(if down {
        WindowEvent::KeyPressed { text }
    } else {
        WindowEvent::KeyReleased { text }
    });
}

fn key_code(action: &str, rtl: bool) -> Key {
    match action {
        "Tab" | "ReverseTab" => Key::Tab,
        "ArrowDown" => Key::DownArrow,
        "ArrowUp" => Key::UpArrow,
        "Forward" if rtl => Key::LeftArrow,
        "Back" if rtl => Key::RightArrow,
        "Forward" => Key::RightArrow,
        "Back" => Key::LeftArrow,
        "Home" => Key::Home,
        "End" => Key::End,
        "PageUp" => Key::PageUp,
        "PageDown" => Key::PageDown,
        "Space" => Key::Space,
        "Enter" => Key::Return,
        _ => panic!("unknown key {action}"),
    }
}
