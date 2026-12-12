// SPDX-License-Identifier: Apache-2.0
use serde_json::{json, Value};
use slint::{
    platform::{Key, PointerEventButton, WindowEvent},
    ComponentHandle, LogicalPosition, LogicalSize, Model, ModelRc, SharedString, Timer, VecModel,
};
use std::{
    cell::RefCell, error::Error, fs, future::poll_fn, path::PathBuf, rc::Rc, task::Poll,
    time::Duration,
};

include!(concat!(env!("OUT_DIR"), "/printable-keys.rs"));

const ROWS: [(&str, &str); 3] = [("a", "Alpha"), ("accent", "Éclair"), ("plain", "Eagle")];
const LOCALE_ROWS: [(&str, &str); 3] = [("a", "Beta"), ("accent", "Älg"), ("plain", "Atlas")];
const LOCALES: [&str; 3] = ["en-US", "sv-SE", "de-DE"];

async fn wait(ms: u64) {
    let mut queued = false;
    poll_fn(|cx| {
        if queued {
            return Poll::Ready(());
        }
        queued = true;
        let waker = cx.waker().clone();
        Timer::single_shot(Duration::from_millis(ms), move || waker.wake());
        Poll::Pending
    })
    .await;
}

fn input(window: &slint::Window, text: impl Into<SharedString>) {
    let text = text.into();
    window.dispatch_event(WindowEvent::KeyPressed { text: text.clone() });
    window.dispatch_event(WindowEvent::KeyReleased { text });
}

fn click(window: &slint::Window) {
    let position = LogicalPosition::new(32., 33.);
    let button = PointerEventButton::Left;
    window.dispatch_event(WindowEvent::PointerMoved { position });
    window.dispatch_event(WindowEvent::PointerPressed { position, button });
    window.dispatch_event(WindowEvent::PointerReleased { position, button });
}

fn state(
    ui: &NavigationPrintKeys,
    events: &RefCell<Vec<Value>>,
    host_keys: &RefCell<Vec<SharedString>>,
) -> Value {
    let current = ui.get_current_route();
    json!({"focus": ui.get_focused_key().as_str(),
        "current": current.strip_prefix('#'),
        "visible": ui.get_visible_count(),
        "selected": ui.get_selected_keys().iter().map(|key| key.to_string()).collect::<Vec<_>>(),
        "events": &*events.borrow(),
        "hostKeys": host_keys.borrow().iter().map(|key| key.as_str()).collect::<Vec<_>>()})
}

async fn capture(kind: &str, entry: &str, case: &str, frameless: bool, keep_frame: bool) -> Value {
    let ui = NavigationPrintKeys::new().unwrap();
    let side = kind.starts_with("side");
    let disabled = case.starts_with("disabled");
    let locale = case.strip_prefix("locale-");
    let rows = if locale.is_some() { LOCALE_ROWS } else { ROWS };
    ui.set_frameless(frameless);
    ui.set_side(side);
    ui.set_removable(kind == "tag-removable");
    if let Some(locale) = locale {
        ui.set_locale(locale.into());
    }
    chrovelleaf::install_navigation_model!(ui.global::<NavigationModel>());
    if side {
        let mut model = Vec::new();
        for (key, label) in rows {
            let branch = kind == "side-row" && key == "a";
            model.push(SideNavData {
                key: key.into(),
                label: label.into(),
                text_value: label.into(),
                target: if branch {
                    SharedString::default()
                } else {
                    format!("#{key}").into()
                },
                has_children: branch,
                disabled: key == "accent" && disabled,
                ..Default::default()
            });
            if branch {
                model.push(SideNavData {
                    key: "hidden".into(),
                    label: "Archive".into(),
                    target: "#hidden".into(),
                    parent_key: "a".into(),
                    ..Default::default()
                });
            }
        }
        ui.set_rows(ModelRc::new(VecModel::from(model)));
    } else {
        let measures = Rc::new(VecModel::<TagMeasure>::default());
        ui.set_measured(measures.clone().into());
        ui.on_measured_tag(move |key, width| {
            let index = measures.iter().position(|row| row.key == key);
            let row = TagMeasure { key, width };
            if let Some(index) = index {
                if measures
                    .row_data(index)
                    .is_some_and(|old| old.width != width)
                {
                    measures.set_row_data(index, row);
                }
            } else {
                measures.push(row);
            }
        });
        ui.set_tags(ModelRc::new(VecModel::from(
            rows.map(|(key, label)| TagData {
                key: key.into(),
                label: label.into(),
                disabled: key == "accent" && disabled,
                target: if kind == "tag-link" {
                    format!("#{key}").into()
                } else {
                    SharedString::default()
                },
                ..Default::default()
            })
            .to_vec(),
        )));
    }
    let events = Rc::new(RefCell::<Vec<Value>>::new(Vec::new()));
    let host_keys = Rc::new(RefCell::<Vec<SharedString>>::new(Vec::new()));
    let marks = events.clone();
    ui.on_routed(move |route| marks.borrow_mut().push(json!(["route", route.as_str()])));
    let marks = events.clone();
    ui.on_selected(move |keys| {
        marks.borrow_mut().push(json!([
            "selected",
            keys.iter().map(|key| key.to_string()).collect::<Vec<_>>()
        ]));
    });
    let marks = events.clone();
    ui.on_opened(move |keys| {
        marks.borrow_mut().push(json!([
            "expanded",
            keys.iter().map(|key| key.to_string()).collect::<Vec<_>>()
        ]));
    });
    let marks = events.clone();
    ui.on_removed(move |keys| {
        marks.borrow_mut().push(json!([
            "remove",
            keys.iter().map(|key| key.to_string()).collect::<Vec<_>>()
        ]));
    });
    let bubble = host_keys.clone();
    ui.on_host_key(move |key| bubble.borrow_mut().push(key));
    ui.show().unwrap();
    let window = ui.window();
    wait(20).await;
    // Finish mapping before asserting activation for the directed input sequence.
    // Keep the sequence synchronous so pending window-manager focus changes cannot
    // interrupt the simulated presses on this window.
    window.dispatch_event(WindowEvent::WindowActiveChanged(true));
    if entry == "pointer" {
        click(window);
    } else {
        ui.invoke_focus_before();
        input(window, Key::Tab);
    }
    assert_eq!(ui.get_visible_count(), 3, "{kind}/{entry}/{case}");
    assert_eq!(ui.get_focused_key(), "a", "{kind}/{entry}/{case}");
    let before = state(&ui, &events, &host_keys);
    events.borrow_mut().clear();
    let mut after = Vec::new();
    let arrow = if side {
        ("ArrowDown", Key::DownArrow)
    } else {
        ("ArrowRight", Key::RightArrow)
    };
    let steps: Vec<(&str, SharedString)> = match (case, locale) {
        (_, Some(_)) => vec![("a", "a".into())],
        ("printable", _) => vec![("q", "q".into()), ("e", "e".into())],
        ("disabled-printable", _) => vec![("e", "e".into())],
        _ => vec![(arrow.0, arrow.1.into())],
    };
    for (name, text) in steps
        .into_iter()
        .chain(std::iter::once(("Enter", Key::Return.into())))
    {
        input(window, text);
        let mut frame = state(&ui, &events, &host_keys);
        frame["key"] = json!(name);
        after.push(frame);
    }
    if keep_frame {
        wait(1200).await;
        window.set_size(LogicalSize::new(522., 300.));
        window.request_redraw();
        wait(250).await;
    }
    ui.hide().unwrap();
    json!({"before": before, "after": after})
}

fn legacy_callbacks() -> Value {
    let rows = ModelRc::new(VecModel::from(
        LOCALE_ROWS
            .map(|(key, label)| SideNavPlacement {
                entry: NavigationEntry {
                    key: key.into(),
                    label: label.into(),
                    disabled: false,
                },
                ..Default::default()
            })
            .to_vec(),
    ));
    let default_ui = NavigationPrintKeys::new().unwrap();
    let defaults = default_ui.global::<NavigationModel>();
    chrovelleaf::install_navigation_model!(default_ui.global::<NavigationModel>());
    let default_swedish =
        defaults.invoke_search_side_in_locale(rows.clone(), 0, "a".into(), "sv-SE".into());
    let legacy = defaults.invoke_search_side(rows.clone(), 0, "a".into());
    let mut overrides = Vec::new();
    for before in [true, false] {
        let ui = NavigationPrintKeys::new().unwrap();
        let install_override = || {
            ui.global::<NavigationModel>()
                .on_search_side(|rows, start, query| {
                    assert_eq!(start, 0);
                    assert_eq!(query, "a");
                    assert_eq!(rows.row_data(1).unwrap().entry.label, "Älg");
                    1
                })
        };
        if before {
            install_override();
        }
        chrovelleaf::install_navigation_model!(ui.global::<NavigationModel>());
        if !before {
            install_override();
        }
        let model = ui.global::<NavigationModel>();
        let scoped =
            model.invoke_search_side_in_locale(rows.clone(), 0, "a".into(), "sv-SE".into());
        let direct = model.invoke_search_side(rows.clone(), 0, "a".into());
        overrides.push(json!({"scoped": scoped, "direct": direct}));
    }
    json!({"defaultSwedish": default_swedish, "legacy": legacy, "overrides": overrides})
}

fn main() -> Result<(), Box<dyn Error>> {
    let mut args = std::env::args_os().skip(1);
    let output = PathBuf::from(args.next().ok_or("provide an output directory")?);
    let frameless = args.any(|arg| arg == "--frameless");
    let backend = slint::BackendSelector::new()
        .backend_name("winit".into())
        .renderer_name("software".into());
    #[cfg(windows)]
    let backend =
        backend.with_winit_window_attributes_hook(|attributes| attributes.with_active(false));
    backend.select()?;
    slint::spawn_local(async move {
        let mut profiles = json!({});
        for (kind, entry) in [
            ("side-link", "Tab"),
            ("side-link", "pointer"),
            ("side-row", "Tab"),
            ("tag", "Tab"),
            ("tag", "pointer"),
            ("tag-link", "Tab"),
            ("tag-removable", "Tab"),
        ] {
            for case in ["printable", "arrow", "disabled", "disabled-printable"] {
                let first = profiles.as_object().unwrap().is_empty();
                profiles[format!("{kind}/{entry}/{case}")] =
                    capture(kind, entry, case, frameless, first).await;
            }
        }
        for locale in LOCALES {
            for kind in ["side-row", "side-link", "tag"] {
                let case = format!("locale-{locale}");
                profiles[format!("{kind}/Tab/{case}")] =
                    capture(kind, "Tab", &case, frameless, false).await;
            }
        }
        let report = json!({"platform": std::env::consts::OS, "cases": profiles, "legacyCallbacks": legacy_callbacks()});
        fs::create_dir_all(&output).unwrap();
        fs::write(
            output.join("native.json"),
            serde_json::to_vec_pretty(&report).unwrap(),
        )
        .unwrap();
        println!("fixture: Navigation printable keys captured.");
        slint::quit_event_loop().unwrap();
    })?;
    slint::run_event_loop_until_quit()?;
    Ok(())
}
