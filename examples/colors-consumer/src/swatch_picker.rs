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
        // Run outside the startup timer callback so scoped waits can service timers.
        slint::invoke_from_event_loop(move || {
            let window = handle.upgrade().unwrap();
            let profiles = measure(frameless, &plan);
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
        })
        .expect("queue the picker fixture outside timer dispatch");
    });
    window.run()
}

fn measure(frameless: bool, plan: &Value) -> Map<String, Value> {
    let mut profiles = Map::new();
    for direction in ["ltr", "rtl"] {
        let rtl = direction == "rtl";
        for case in plan["cases"].as_array().unwrap() {
            if case["direction"]
                .as_str()
                .is_some_and(|value| value != direction)
            {
                continue;
            }
            let profile = format!("{}-{direction}", case["name"].as_str().unwrap());
            let window = SwatchPickerWindow::new().expect("create fresh picker profile");
            window.set_frameless(frameless);
            window.set_rtl(rtl);
            if let Some(locale) = case["locale"].as_str() {
                window.set_locale(locale.into());
            }
            let selected: SharedString = case["selected"].as_str().unwrap().into();
            let control = Rc::new(RefCell::new(Controller {
                accepted: selected.clone(),
                allow_change: true,
                requests: Vec::new(),
            }));
            let state = control.clone();
            let weak = window.as_weak();
            window.on_requested(move |key| {
                let window = weak.upgrade().unwrap();
                let mut state = state.borrow_mut();
                state.requests.push(
                    json!({ "key": key.as_str(), "observed": [window.get_selected().as_str()] }),
                );
                if state.allow_change {
                    state.accepted = key;
                } else {
                    window.set_selected(state.accepted.clone());
                }
            });
            window.set_columns(case["columns"].as_i64().unwrap() as i32);
            window.set_items(ModelRc::new(VecModel::from(items(case, &plan["colors"]))));
            window.set_selected(selected);
            window.show().expect("show picker profile");
            let native = window.window();
            native.dispatch_event(WindowEvent::WindowActiveChanged(true));
            if case["entry"].as_str() == Some("after") {
                window.invoke_focus_after();
            } else {
                window.invoke_focus_before();
            }
            let mut steps = Vec::new();
            for action in case["actions"].as_array().unwrap() {
                let action = action.as_str().unwrap();
                match action.split_once(':') {
                    Some(("Set", key)) => {
                        let key: SharedString = key.into();
                        window.set_selected(key.clone());
                        control.borrow_mut().accepted = key;
                    }
                    Some(("Down", key)) => key_event(native, key_code(key, rtl), true),
                    Some(("Up", key)) => key_event(native, key_code(key, rtl), false),
                    Some(("Locale", locale)) => window.set_locale(locale.into()),
                    Some(("Wait", millis)) => {
                        std::thread::sleep(Duration::from_millis(
                            millis.parse().expect("picker wait in ms"),
                        ));
                        slint::platform::update_timers_and_animations();
                    }
                    Some(("Type" | "Ctrl", text)) => {
                        let control = action.starts_with("Ctrl:");
                        if control {
                            key_event(native, Key::Control, true);
                        }
                        let text: SharedString = text.into();
                        native.dispatch_event(WindowEvent::KeyPressed { text: text.clone() });
                        native.dispatch_event(WindowEvent::KeyReleased { text });
                        if control {
                            key_event(native, Key::Control, false);
                        }
                    }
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
                window.set_picker_owns_focus(false);
                key_event(native, Key::F12, true);
                key_event(native, Key::F12, false);
                let focus = window.get_focus_owner();
                let focused_item = window.get_focused_item();
                let key = window.get_selected();
                let visible =
                    if !key.is_empty() && case["items"].as_str().unwrap().contains(key.as_str()) {
                        vec![key.as_str()]
                    } else {
                        Vec::new()
                    };
                steps.push(json!({ "action": action, "focus": focus.as_str(), "selected": visible, "hostKey": key.as_str(),
                    "focusedItem": focused_item.as_str(), "pickerOwnsFocus": window.get_picker_owns_focus(),
                    "requests": std::mem::take(&mut control.borrow_mut().requests) }));
            }
            window.hide().expect("close picker profile");
            profiles.insert(profile, json!({ "steps": steps }));
        }
    }
    profiles
}

fn items(case: &Value, colors: &Value) -> Vec<ColorSwatchItem> {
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
                key: key.as_str().into(),
                label: if case["unlabeled"]
                    .as_str()
                    .is_some_and(|list| list.contains(letter))
                {
                    SharedString::default()
                } else {
                    key.as_str().into()
                },
                value: ColorValue {
                    first: amount(0),
                    second: amount(1),
                    third: amount(2),
                    alpha: channels.get(3).and_then(Value::as_f64).unwrap_or(1.) as f32,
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
        "Escape" => Key::Escape,
        "Backspace" => Key::Backspace,
        "F2" => Key::F2,
        _ => panic!("unknown key {action}"),
    }
}
