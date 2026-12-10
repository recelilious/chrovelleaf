// SPDX-License-Identifier: Apache-2.0
use crate::{
    install_menu_logic,
    trigger_modes::{key, pointer, pointer_move, wait},
    MenuLogic, MenuRow, MenuRowKind, NestedMenuWindow, OverlayAnchor,
};
use i_slint_core::{
    accessibility::{
        accessible_descendents, accessible_focus_delegate_position, AccessibleStringProperty,
    },
    item_tree::{visit_items, ItemRc, ItemVisitorResult, TraversalOrder},
    items::AccessibleRole,
    window::WindowInner,
};
use serde_json::{json, Value};
use slint::{
    platform::{Key, PointerEventButton},
    ComponentHandle, ModelRc, PlatformError, Window,
};
use std::{fs, path::PathBuf};

type Point = (f32, f32);

pub(crate) fn rows() -> ModelRc<MenuRow> {
    let mut rows = Vec::new();
    let mut add = |key: &str, label: &str, parent: &str, kind, enabled| {
        rows.push(MenuRow {
            key: key.into(),
            label: label.into(),
            parent_key: parent.into(),
            kind,
            enabled,
            ..Default::default()
        });
    };
    let item = MenuRowKind::Item;
    let branch = MenuRowKind::Submenu;
    add("travel", "Travel", "", branch, true);
    add("adjacent", "Adjacent", "", item, true);
    add("alternate", "Alternate", "", branch, true);
    add("off", "Disabled branch", "", branch, false);
    add("after", "After", "", item, true);
    for (key, label) in [
        ("entry", "Entry"),
        ("second", "Second"),
        ("third", "Third"),
        ("target", "Target"),
        ("last", "Last"),
    ] {
        add(key, label, "travel", item, true);
    }
    add("alternate-leaf", "Alternate leaf", "alternate", item, true);
    add("off-leaf", "Disabled leaf", "off", item, true);
    ModelRc::new(slint::VecModel::from(rows))
}

fn row_y(rect: &OverlayAnchor, row: usize, fraction: f32) -> f32 {
    rect.y + 8.0 + (row as f32 + fraction) * 32.0
}

fn center(rect: &OverlayAnchor, row: usize) -> Point {
    (rect.x + rect.width / 2.0, row_y(rect, row, 0.5))
}

fn click(window: &Window, (x, y): Point) {
    pointer_move(window, x, y);
    pointer(window, true, PointerEventButton::Left, x, y);
    pointer(window, false, PointerEventButton::Left, x, y);
}

fn rect(bounds: &OverlayAnchor) -> Value {
    json!({"x":bounds.x,"y":bounds.y,"width":bounds.width,"height":bounds.height})
}

fn focused_label(window: &Window) -> String {
    let tree = WindowInner::from_pub(window).component();
    let mut label = String::new();
    visit_items(
        &tree,
        TraversalOrder::BackToFront,
        |tree, _, index, _| {
            let item = ItemRc::new(tree.clone(), index);
            if item.accessible_role() == AccessibleRole::List && item.is_visible() {
                if let Some(position) = accessible_focus_delegate_position(&item) {
                    if let Some(node) = accessible_descendents(&item).nth(position) {
                        label = node
                            .accessible_string_property(AccessibleStringProperty::Label)
                            .map_or_else(String::new, |name| name.to_string());
                        return ItemVisitorResult::Abort;
                    }
                }
            }
            ItemVisitorResult::Continue(())
        },
        (),
    );
    label
}

async fn scenario(ui: &NestedMenuWindow, x: f32, steps: &[Value]) -> Value {
    ui.invoke_dismiss_menu();
    wait(85).await;
    let initial_actions = ui.get_action_count();
    let window = ui.window();
    click(window, (x + 52.0, 60.0));
    wait(135).await;
    let parent = ui.get_popup();
    let (x, y) = center(&parent, 0);
    pointer_move(window, x, y);
    wait(480).await;
    let child = ui.get_submenu();
    assert!(
        child.width > 0.0,
        "travel submenu must open by ordinary hover"
    );
    let right = child.x > parent.x;
    let toward = |fraction: f32| {
        parent.x + 8.0 + (parent.width - 16.0) * if right { fraction } else { 1.0 - fraction }
    };
    let enter = (
        if right {
            child.x + 40.0
        } else {
            child.x + child.width - 40.0
        },
        row_y(&child, 3, 0.5),
    );
    let mut trace = Vec::new();
    for step in steps {
        let step = step.as_str().unwrap();
        let point = match step {
            "seed" => Some((toward(0.4), row_y(&parent, 0, 0.5))),
            "aim" => Some((toward(0.58), row_y(&parent, 0, 0.72))),
            "cross" => Some((toward(0.81), row_y(&parent, 1, 0.5))),
            "enter" => Some(enter),
            "direct" | "return" => Some(center(&parent, 1)),
            "sibling" => Some(center(&parent, 2)),
            "reverse" => Some((toward(0.53), row_y(&parent, 1, 0.5))),
            "continue-reverse" => Some((toward(0.42), row_y(&parent, 1, 0.5))),
            "leave" => Some((320.0, 385.0)),
            "disabled" => Some(center(&parent, 3)),
            "before-expiry" => {
                wait(630).await;
                None
            }
            "after-expiry" => {
                wait(580).await;
                None
            }
            "keyboard" => {
                key(window, Key::DownArrow, None);
                None
            }
            "activate-adjacent" => {
                key(window, Key::Return, None);
                None
            }
            "activate" => {
                click(window, enter);
                None
            }
            "alternate-leaf" => {
                let alternate = ui.get_submenu();
                if alternate.width > 0.0 && alternate.height < 80.0 {
                    click(window, center(&alternate, 0));
                }
                None
            }
            _ => panic!("unknown step {step}"),
        };
        if let Some((x, y)) = point {
            pointer_move(window, x, y);
        }
        wait(if matches!(step, "sibling" | "disabled") {
            280
        } else {
            72
        })
        .await;
        let submenu = ui.get_submenu();
        let branch = if submenu.width == 0.0 {
            ""
        } else if submenu.height < 80.0 {
            "alternate"
        } else {
            "travel"
        };
        let actions = if ui.get_action_count() == initial_actions {
            vec![]
        } else {
            vec![
                ui.get_last_action().to_string();
                (ui.get_action_count() - initial_actions) as usize
            ]
        };
        trace.push(
            json!({"step":step,"branch":branch,"focusedLabel":focused_label(window),
            "focus":ui.get_focused_key().as_str(),
            "triggerFocused":ui.get_trigger_focused(),"actions":actions}),
        );
    }
    json!({"side":if right {"right"} else {"left"},"parent":rect(&parent),"child":rect(&child),"trace":trace})
}

pub fn run(directory: PathBuf, frameless: bool) -> Result<(), PlatformError> {
    let ui = NestedMenuWindow::new()?;
    ui.set_frameless(frameless);
    ui.set_rows(rows());
    install_menu_logic(ui.global::<MenuLogic>());
    let weak = ui.as_weak();
    slint::spawn_local(async move {
        let ui = weak.upgrade().unwrap();
        let plan: Value = serde_json::from_str(include_str!("trajectory-cases.json")).unwrap();
        fs::create_dir_all(&directory).unwrap();
        let mut results = json!({"platform":std::env::consts::OS,
            "backend":"winit/software","pointerTrajectory":{}});
        wait(85).await;
        for profile in plan["profiles"].as_array().unwrap() {
            let name = profile["name"].as_str().unwrap();
            let x = profile["x"].as_f64().unwrap() as f32;
            ui.set_rtl(profile["rtl"].as_bool().unwrap());
            ui.set_trajectory_x(x);
            for (label, steps) in plan["scenarios"].as_object().unwrap() {
                let trace = scenario(&ui, x, steps.as_array().unwrap()).await;
                assert_eq!(trace["side"], profile["side"], "{name} physical placement");
                results["pointerTrajectory"][name][label] = trace;
            }
            println!("{name}: trajectory scenarios recorded");
            fs::write(
                directory.join("observed.json"),
                serde_json::to_vec_pretty(&results).unwrap(),
            )
            .unwrap();
        }
        slint::quit_event_loop().unwrap();
    })
    .unwrap();
    ui.run()
}
