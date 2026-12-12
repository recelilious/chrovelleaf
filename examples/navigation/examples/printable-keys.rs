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
    ui.set_frameless(frameless);
    ui.set_side(side);
    ui.set_removable(kind == "tag-removable");
    chrovelleaf::install_navigation_model!(ui.global::<NavigationModel>());
    if side {
        let mut model = Vec::new();
        for (key, label) in ROWS {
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
            ROWS.map(|(key, label)| TagData {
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
    window.dispatch_event(WindowEvent::WindowActiveChanged(true));
    wait(20).await;
    if entry == "pointer" {
        click(window);
    } else {
        ui.invoke_focus_before();
        input(window, Key::Tab);
    }
    wait(1).await;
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
    let steps: Vec<(&str, SharedString)> = match case {
        "printable" => vec![("q", "q".into()), ("e", "e".into())],
        "disabled-printable" => vec![("e", "e".into())],
        _ => vec![(arrow.0, arrow.1.into())],
    };
    for (name, text) in steps
        .into_iter()
        .chain(std::iter::once(("Enter", Key::Return.into())))
    {
        input(window, text);
        wait(1).await;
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
        let report = json!({"platform": std::env::consts::OS, "cases": profiles});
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
