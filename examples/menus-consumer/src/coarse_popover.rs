// SPDX-License-Identifier: Apache-2.0
use crate::{
    install_menu_logic, trigger_modes::wait, CoarseMenuWindow, MenuLogic, MenuRow, MenuRowKind,
    OverlayAnchor,
};
use i_slint_core::{
    accessibility::AccessibleStringProperty,
    input::TouchPhase,
    item_tree::{visit_items, ItemRc, ItemVisitorResult, ParentItemTraversalMode, TraversalOrder},
    items::AccessibleRole,
    lengths::LogicalPoint,
    platform::InternalEvent,
    window::WindowInner,
};
use serde_json::{json, Value};
use slint::{platform::WindowEvent, ComponentHandle, ModelRc, PlatformError, VecModel, Window};
use std::{cell::RefCell, fs, path::PathBuf, rc::Rc, time::Instant};

#[cfg(all(windows, feature = "windows-touch-observer"))]
#[path = "coarse_popover_windows.rs"]
mod windows_touch;

#[path = "menu_intrinsic_width.rs"]
pub(crate) mod intrinsic_width;

type Trace = Rc<RefCell<Vec<Value>>>;
type Point = (f32, f32);

fn row(key: &str, parent: &str, label: &str, kind: MenuRowKind, enabled: bool) -> MenuRow {
    MenuRow {
        key: key.into(),
        parent_key: parent.into(),
        label: label.into(),
        kind,
        enabled,
        ..MenuRow::default()
    }
}

fn rect(item: &ItemRc) -> OverlayAnchor {
    let geometry = item.geometry();
    let origin = item.map_to_window(geometry.origin);
    let size = geometry.size;
    OverlayAnchor {
        x: origin.x,
        y: origin.y,
        width: size.width,
        height: size.height,
    }
}

fn bounds(anchor: &OverlayAnchor) -> Value {
    json!({"x":anchor.x, "y":anchor.y, "width":anchor.width, "height":anchor.height})
}

fn name(item: &ItemRc) -> String {
    item.accessible_string_property(AccessibleStringProperty::Label)
        .unwrap_or_default()
        .to_string()
}

fn focus(inner: &WindowInner, trigger_label: &str) -> String {
    let mut current = inner.focus_item.borrow().upgrade();
    if current.is_none() {
        return "window".into();
    }
    while let Some(item) = current {
        match item.accessible_role() {
            AccessibleRole::List => return format!("menu:{}", name(&item)),
            AccessibleRole::ListItem => return format!("row:{}", name(&item)),
            AccessibleRole::Button if name(&item) == trigger_label => return "trigger".into(),
            _ => {}
        }
        current = item.parent_item(ParentItemTraversalMode::StopAtPopups);
    }
    "scope".into()
}

fn items(window: &Window, role: AccessibleRole) -> Vec<ItemRc> {
    let mut found = Vec::new();
    visit_items(
        &WindowInner::from_pub(window).component(),
        TraversalOrder::BackToFront,
        |tree, _, index, _| {
            let item = ItemRc::new(tree.clone(), index);
            if item.is_visible() && item.accessible_role() == role {
                found.push(item);
            }
            ItemVisitorResult::Continue(())
        },
        (),
    );
    found
}

fn trigger(ui: &CoarseMenuWindow) -> OverlayAnchor {
    rect(
        &items(ui.window(), AccessibleRole::Button)
            .into_iter()
            .find(|item| name(item) == "Actions")
            .expect("visible Actions button"),
    )
}

fn sample(ui: &CoarseMenuWindow, events: &Trace, input: &Trace) -> Value {
    let mut panels = Vec::new();
    if ui.get_open() {
        panels.push(json!({"name":"Actions","bounds":bounds(&ui.get_popup())}));
        let child = ui.get_submenu();
        if child.width > 0. {
            panels.push(json!({"name":"More","bounds":bounds(&child)}));
        }
    }
    let rows: Vec<_> = items(ui.window(), AccessibleRole::ListItem)
        .into_iter()
        .map(|item| {
            let enabled = item
                .accessible_string_property(AccessibleStringProperty::Enabled)
                .as_deref()
                != Some("false");
            json!({"name":name(&item), "bounds":bounds(&rect(&item)), "enabled":enabled})
        })
        .collect();
    json!({"open":ui.get_open(), "focus":focus(WindowInner::from_pub(ui.window()), "Actions"),
        "activeKey":ui.get_active_key().as_str(), "anchor":bounds(&trigger(ui)),
        "panels":panels, "rows":rows, "events":&*events.borrow(),
        "input":std::mem::take(&mut *input.borrow_mut())})
}

fn center(rect: OverlayAnchor) -> Point {
    (rect.x + rect.width / 2., rect.y + rect.height / 2.)
}

fn point(ui: &CoarseMenuWindow, target: &str) -> Option<Point> {
    let label = match target {
        "trigger" => return Some(center(trigger(ui))),
        "outside" => return Some((ui.get_viewport_width() - 20., ui.get_viewport_height() / 2.)),
        "more" => "More",
        "disabled" => "SVG",
        "pdf" => "PDF",
        "export" => "Export",
        _ => panic!("unknown coarse popover touch target {target}"),
    };
    items(ui.window(), AccessibleRole::ListItem)
        .into_iter()
        .find(|item| name(item) == label)
        .map(|item| center(rect(&item)))
}

fn directed(window: &Window, (x, y): Point, down: bool, input: &Trace) {
    input.borrow_mut().push(
        json!({"layer":"slint", "type":if down {"down"} else {"up"}, "source":"directed-touch"}),
    );
    window.dispatch_event(WindowEvent::internal(InternalEvent::Touch {
        id: 1,
        position: LogicalPoint::new(x, y),
        phase: if down {
            TouchPhase::Started
        } else {
            TouchPhase::Ended
        },
        event_time: None,
        history: Default::default(),
    }));
}

#[cfg(feature = "coarse-popover-observer")]
fn window_protocol(window: &Window) -> Option<&'static str> {
    use raw_window_handle::{HasWindowHandle, RawWindowHandle};
    Some(
        match window.window_handle().window_handle().ok()?.as_raw() {
            RawWindowHandle::Win32(_) => "win32",
            RawWindowHandle::Wayland(_) => "wayland",
            RawWindowHandle::Xlib(_) => "xlib",
            RawWindowHandle::Xcb(_) => "xcb",
            _ => "other",
        },
    )
}

#[cfg(not(feature = "coarse-popover-observer"))]
fn window_protocol(_window: &Window) -> Option<&'static str> {
    None
}

async fn run_case(
    width: u32,
    height: u32,
    edge: &str,
    control: &str,
    taps: &[Value],
    branch_hold_ms: u64,
    system_touch: bool,
) -> Value {
    let ui = CoarseMenuWindow::new().expect("create coarse menu fixture");
    ui.set_viewport_width(width as f32);
    ui.set_viewport_height(height as f32);
    ui.set_bottom(edge == "bottom");
    ui.set_action_menu(control == "action-menu");
    install_menu_logic(ui.global::<MenuLogic>());
    ui.set_rows(ModelRc::new(VecModel::from(vec![
        row("export", "", "Export", MenuRowKind::Item, true),
        row("more", "", "More", MenuRowKind::Submenu, true),
        row("pdf", "more", "PDF", MenuRowKind::Item, true),
        row("disabled", "more", "SVG", MenuRowKind::Item, false),
    ])));
    let events = Trace::default();
    let input = Trace::default();
    let actions = events.clone();
    ui.on_action(move |key| actions.borrow_mut().push(json!(["action", key.as_str()])));
    let openings = events.clone();
    ui.on_opening(move |open| openings.borrow_mut().push(json!(["open", open])));
    ui.show().expect("show coarse menu window");
    wait(80).await;
    let window = ui.window();
    let actual = window.size().to_logical(window.scale_factor());
    let mut report = json!({"width":width,"height":height,"edge":edge,"control":control,
        "environment":{"viewport":[actual.width,actual.height],"dpr":window.scale_factor(),"coarse":true,
            "protocol":window_protocol(window)},
        "steps":[]});
    assert_eq!(
        (actual.width, actual.height),
        (width as f32, height as f32),
        "actual window size"
    );
    #[cfg(all(windows, feature = "windows-touch-observer"))]
    let observer = system_touch.then(|| windows_touch::Observer::install(window, input.clone()));
    let send = |point, down| {
        if !system_touch {
            directed(window, point, down, &input);
            return;
        }
        #[cfg(all(windows, feature = "windows-touch-observer"))]
        observer
            .as_ref()
            .unwrap()
            .send(point, window.scale_factor(), down);
    };
    for tap in taps {
        let tap = tap.as_str().unwrap();
        let Some(point) = point(&ui, tap) else {
            report["missingTarget"] = json!(tap);
            break;
        };
        let start = Instant::now();
        let hold = if tap == "more" { branch_hold_ms } else { 35 };
        send(point, true);
        #[cfg(all(windows, feature = "windows-touch-observer"))]
        if let Some(observer) = &observer {
            let mut remaining = hold;
            while remaining > 0 {
                let frame = remaining.min(40);
                wait(frame).await;
                observer.keep_contact();
                remaining -= frame;
            }
            wait(18).await;
        }
        if !system_touch {
            wait(hold).await;
        }
        let down = sample(&ui, &events, &input);
        let hold_ms = start.elapsed().as_secs_f64() * 1000.;
        send(point, false);
        wait(50).await;
        let up = sample(&ui, &events, &input);
        report["steps"].as_array_mut().unwrap().push(
            json!({"tap":tap, "holdMs":hold_ms, "point":[point.0,point.1], "down":down, "up":up}),
        );
    }
    #[cfg(all(windows, feature = "windows-touch-observer"))]
    drop(observer);
    ui.hide().expect("hide coarse menu window");
    report
}

pub(crate) fn run(directory: PathBuf, system_touch: bool) -> Result<(), PlatformError> {
    assert!(
        !system_touch || cfg!(all(windows, feature = "windows-touch-observer")),
        "--system-touch needs a Windows consumer built with windows-touch-observer"
    );
    slint::spawn_local(async move {
        #[cfg(all(windows, feature = "windows-touch-observer"))]
        let _desktop = system_touch.then(windows_touch::Desktop::begin);
        let plan: Value = serde_json::from_str(include_str!("menu-coarse-cases.json")).unwrap();
        let mut report = json!({"platform":std::env::consts::OS,"backend":"winit/software",
            "input":if system_touch {"windows-touch"} else {"directed-touch"},
            "display":{"wayland":std::env::var("WAYLAND_DISPLAY").ok(),"x11":std::env::var("DISPLAY").ok()},
            "menuCoarsePopover":[]});
        fs::create_dir_all(&directory).unwrap();
        for size in plan["sizes"].as_array().unwrap() {
            let width = size[0].as_u64().unwrap() as u32;
            let height = size[1].as_u64().unwrap() as u32;
            for edge in plan["edges"].as_array().unwrap() {
                for control in plan["controls"].as_array().unwrap() {
                    let edge = edge.as_str().unwrap();
                    let control = control.as_str().unwrap();
                    let case = run_case(width, height, edge, control, plan["taps"].as_array().unwrap(),
                        plan["branchHoldMs"].as_u64().unwrap(), system_touch).await;
                    report["menuCoarsePopover"].as_array_mut().unwrap().push(case);
                    fs::write(directory.join("observed.json"), serde_json::to_vec_pretty(&report).unwrap()).unwrap();
                    println!("{width}x{height} {edge} {control}");
                }
            }
        }
        slint::quit_event_loop().unwrap();
    }).expect("schedule coarse menu fixture");
    slint::run_event_loop_until_quit()
}
