// SPDX-License-Identifier: Apache-2.0
use super::*;
use crate::menu_motion_routing::ancestor_opacity;
use i_slint_core::{
    accessibility::AccessibleStringProperty,
    item_tree::{visit_items, ItemRc, ItemVisitorResult, TraversalOrder},
    items::AccessibleRole,
    lengths::LogicalPoint,
    window::WindowInner,
};

#[cfg(all(target_os = "windows", feature = "windows-capture-observer"))]
#[path = "menu_windows_capture.rs"]
mod windows_capture;
#[cfg(all(target_os = "windows", feature = "windows-capture-observer"))]
pub(crate) use windows_capture::{
    run as run_windows_capture, run_peer as run_windows_capture_peer,
};

type Point = (f32, f32);
const OUTSIDE: Point = (317., 25.);
const PANES: [&str; 3] = ["Commands", "Branch", "Inner"];

fn items(view: &ReopenFocusWindow, role: AccessibleRole) -> Vec<(String, ItemRc)> {
    let mut found = Vec::new();
    visit_items(
        &WindowInner::from_pub(view.window()).component(),
        TraversalOrder::BackToFront,
        |tree, _, index, _| {
            let item = ItemRc::new(tree.clone(), index);
            if item.is_visible() && item.accessible_role() == role {
                if let Some(label) =
                    item.accessible_string_property(AccessibleStringProperty::Label)
                {
                    found.push((label.to_string(), item));
                }
            }
            ItemVisitorResult::Continue(())
        },
        (),
    );
    found
}

fn rect(item: &ItemRc) -> [f32; 4] {
    let top = item.map_to_window(LogicalPoint::zero());
    let size = item.geometry().size;
    [top.x, top.y, size.width, size.height]
}

fn row(view: &ReopenFocusWindow, name: &str) -> Option<Point> {
    items(view, AccessibleRole::ListItem)
        .iter()
        .rev()
        .find(|(label, _)| label == name)
        .map(|(_, item)| {
            let [x, y, width, height] = rect(item);
            (x + width / 2., y + height / 2.)
        })
}

fn add_panels(view: &ReopenFocusWindow, state: &mut Value) {
    let panels = items(view, AccessibleRole::List);
    let layers = PANES.map(|name| panels.iter().rev().find(|(label, _)| label == name));
    state["bounds"] = json!(layers.map(|layer| layer.map(|(_, item)| rect(item))));
    state["paint"] = json!(layers.map(|layer| layer.map(|(_, item)| ancestor_opacity(item))));
    state["levels"] = json!(layers.map(|layer| layer.is_some_and(|(_, item)| {
        item.accessible_string_property(AccessibleStringProperty::Enabled)
            .as_deref()
            == Some("true")
    })));
}

fn record(p: &mut Probe<'_>, name: &str) {
    let mut state = p.sample();
    add_panels(p.view, &mut state);
    p.states.insert(name.into(), state);
}

async fn trace(mut p: Probe<'_>, x: f32, rtl: bool, path: &str, host_focus: bool) -> Value {
    let app = p.view;
    let window = app.window();
    app.invoke_dismiss();
    p.until("previous exit", |state| state["painted"] == false)
        .await;
    app.set_shape("deep-drag".into());
    app.set_deep_x(x);
    app.set_deep_rtl(rtl);
    app.set_focus_on_action(host_focus);
    app.set_mode(MenuTriggerMode::Press);
    app.invoke_focus_trigger();
    *p.callbacks.borrow_mut() = Callbacks::default();

    let growth = path.ends_with("-grow");
    let opener = path == "opener-grow";
    let reverse = path.starts_with("reverse");
    if !opener {
        p.open("keyboard").await;
        p.until("root focused", |s| s["focus"] == "Alpha").await;
        if !growth {
            let forward = if rtl { Key::LeftArrow } else { Key::RightArrow };
            key(window, Key::DownArrow, None);
            p.until("branch focused", |s| s["focus"] == "Branch").await;
            key(window, forward, None);
            p.until("child focused", |s| s["focus"] == "Child first")
                .await;
            key(window, Key::DownArrow, None);
            p.until("inner focused", |s| s["focus"] == "Inner").await;
            key(window, forward, None);
            p.until("grandchild focused", |s| s["focus"] == "Grand first")
                .await;
        }
        wait(275).await;
    }

    let rows = ["Alpha", "Branch", "Inner", "Grand last", "Grand disabled"];
    let original = rows.map(|name| row(app, name));
    record(&mut p, "prepared");
    let start = if opener {
        (x + 60., 64.)
    } else if reverse {
        original[3].expect("Grand last")
    } else if path == "root-to-leaf" {
        original[0].expect("Alpha")
    } else {
        OUTSIDE
    };
    let mut input = Vec::new();
    let clock = p.start;
    let mut send = |kind: &str, point: Point| {
        input.push(json!({"type":kind, "point":point, "ms":clock.elapsed().as_secs_f64() * 1000.}));
        match kind {
            "pointerdown" => pointer(window, true, PointerEventButton::Left, point.0, point.1),
            "pointerup" => pointer(window, false, PointerEventButton::Left, point.0, point.1),
            _ => pointer_move(window, point.0, point.1),
        }
    };
    send("pointermove", start);
    record(&mut p, "ready");
    send("pointerdown", start);
    record(&mut p, "down");
    if growth {
        wait(275).await;
    }
    let sequence = if reverse {
        [(2, "child"), (1, "root")]
    } else {
        [(1, "root"), (2, "child")]
    };
    let mut last = start;
    for (index, mark) in sequence {
        if let Some(point) = row(app, rows[index]).or(original[index]) {
            send("pointermove", point);
            last = point;
        }
        if growth {
            wait(330).await;
        }
        record(&mut p, mark);
    }
    if matches!(path, "branch" | "ancestor" | "outside") {
        if let Some(point) = row(app, "Grand first") {
            send("pointermove", point);
        }
        wait(65).await;
    }
    let index = match path {
        "disabled" => Some(4),
        "branch" => Some(2),
        "ancestor" | "reverse-ancestor" => Some(0),
        "outside" | "reverse-outside" => None,
        _ => Some(3),
    };
    let end = index.map_or(Some(OUTSIDE), |index| {
        row(app, rows[index]).or(original[index])
    });
    if let Some(point) = end {
        send("pointermove", point);
        last = point;
    }
    record(&mut p, "before-up");
    send("pointerup", last);
    record(&mut p, "up");
    wait(24).await;
    record(&mut p, "frame");
    wait(336).await;
    record(&mut p, "settled");
    json!({"marks":p.states, "start":start, "end":end, "targetLabel":index.map(|i| rows[i]),
        "input":input, "host":p.callbacks.borrow().presses})
}

pub(super) async fn run<'a>(
    fresh: impl Fn(Option<&'static str>) -> Probe<'a>,
    directory: &std::path::Path,
    report: &mut Value,
) {
    let plan: Value = serde_json::from_str(include_str!("menu-deep-drag-cases.json")).unwrap();
    let readiness = fresh(None);
    let window = WindowInner::from_pub(readiness.view.window());
    let started = Instant::now();
    while !window.active() {
        assert!(
            started.elapsed().as_secs() < 5,
            "native window must be active before preparing the drag"
        );
        wait(8).await;
    }
    report["windowActive"] = json!(window.active());
    report["input"] = json!("in-window directed Slint WindowEvent");
    for layout in plan["layouts"].as_array().unwrap() {
        let id = layout["id"].as_str().unwrap();
        for path in plan["paths"].as_array().unwrap() {
            let path = path.as_str().unwrap();
            report["deepDrag"][id][path] = trace(
                fresh(None),
                layout["x"].as_f64().unwrap() as f32,
                layout["rtl"].as_bool().unwrap(),
                path,
                false,
            )
            .await;
            fs::write(
                directory.join("observed.json"),
                serde_json::to_vec_pretty(report).unwrap(),
            )
            .unwrap();
            println!("{id} {path}: held menu trace recorded");
        }
    }
    let host = trace(fresh(None), 24., false, "shield-grow", true).await;
    let settled = &host["marks"]["settled"];
    assert_eq!(
        settled["focus"], "after",
        "host keeps focus after a held drag action"
    );
    assert_eq!(
        settled["events"],
        json!([["open", true], ["action", "grand-last"], ["open", false]])
    );
    report["hostTransfer"] = host;
    fs::write(
        directory.join("observed.json"),
        serde_json::to_vec_pretty(report).unwrap(),
    )
    .unwrap();
}
