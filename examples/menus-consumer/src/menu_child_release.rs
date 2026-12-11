// SPDX-License-Identifier: Apache-2.0
use super::*;
use crate::menu_motion_routing::ancestor_opacity;
use i_slint_core::{
    accessibility::AccessibleStringProperty,
    item_tree::{visit_items, ItemRc, ItemVisitorResult, TraversalOrder},
    items::AccessibleRole,
    window::WindowInner,
};

pub(crate) fn check_release_hits(directory: PathBuf) -> Result<(), PlatformError> {
    use crate::{verify::Offscreen, MenuSubmenuSlot, OverlayAnchor};
    use slint::{
        platform::software_renderer::{MinimalSoftwareWindow, RepaintBufferType},
        ModelRc, VecModel,
    };

    let surface = MinimalSoftwareWindow::new(RepaintBufferType::NewBuffer);
    slint::platform::set_platform(Box::new(Offscreen(surface)))
        .expect("set the offscreen Slint backend");
    let app = ReopenFocusWindow::new()?;
    install_menu_logic(app.global::<MenuLogic>());
    let logic = app.global::<MenuLogic>();
    let rectangles = [
        (10., 20., 120., 100.),
        (40., 50., 100., 80.),
        (80., 75., 45., 35.),
        (410., 250., 60., 40.),
    ];
    let slots = ModelRc::new(VecModel::from(
        rectangles
            .iter()
            .map(|&(x, y, width, height)| MenuSubmenuSlot {
                bounds: OverlayAnchor {
                    x,
                    y,
                    width,
                    height,
                },
                ..Default::default()
            })
            .collect::<Vec<_>>(),
    ));
    let cases = [
        ("deepest overlapping open pane", 3, 90., 90., 3),
        ("ignore retained overlapping pane", 2, 90., 90., 2),
        ("ignore point only inside a retained pane", 3, 435., 270., 0),
        ("include left and top edges", 3, 80., 75., 3),
        (
            "exclude right edge and use underlying pane",
            3,
            125.,
            90.,
            2,
        ),
        (
            "exclude bottom edge and use underlying pane",
            3,
            90.,
            110.,
            2,
        ),
        ("exclude outer right edge", 2, 140., 90., 0),
        ("exclude outer bottom edge", 2, 90., 130., 0),
        ("empty open depth", 0, 90., 90., 0),
    ];
    let results = cases.map(|(name, depth, x, y, expected)| {
        let actual = logic.invoke_default_release_pane(slots.clone(), depth, x, y);
        assert_eq!(actual, expected, "{name}");
        json!({"name": name, "depth": depth, "point": [x,y], "expected": expected, "actual": actual})
    });
    fs::create_dir_all(&directory).unwrap();
    fs::write(
        directory.join("observed.json"),
        serde_json::to_vec_pretty(&json!({
            "backend": "minimal/software",
            "rectangles": rectangles,
            "cases": results
        }))
        .unwrap(),
    )
    .unwrap();
    println!("{} installed MenuLogic hit cases passed", results.len());
    Ok(())
}

fn record(p: &mut Probe<'_>, key: &str) {
    let mut state = p.sample();
    let inner = WindowInner::from_pub(p.view.window());
    let mut child = None;
    visit_items(
        &inner.component(),
        TraversalOrder::BackToFront,
        |tree, _, index, _| {
            let item = ItemRc::new(tree.clone(), index);
            if item.is_visible()
                && item.accessible_role() == AccessibleRole::List
                && item
                    .accessible_string_property(AccessibleStringProperty::Label)
                    .as_deref()
                    == Some("Branch")
            {
                child = Some(ancestor_opacity(&item));
                return ItemVisitorResult::Abort;
            }
            ItemVisitorResult::Continue(())
        },
        (),
    );
    state["childPainted"] = json!(child.is_some());
    state["childOpacity"] = json!(child.unwrap_or(0.));
    state["host"] = json!(p.callbacks.borrow().presses);
    p.states.insert(key.into(), state);
}

pub(super) async fn run(mut p: Probe<'_>, mode: &str, path: &str) -> Value {
    let app = p.view;
    let window = app.window();
    app.invoke_dismiss();
    p.until("previous exit", |state| state["painted"] == false)
        .await;
    app.set_shape("child-release".into());
    app.set_focus_on_action(path == "transfer-parent");
    app.set_release_policy(
        match path {
            "keep-child" => "keep",
            "multiple-parent" => "multiple",
            _ => "",
        }
        .into(),
    );
    app.set_mode(match mode {
        "context" => MenuTriggerMode::ContextMenu,
        "long-press" => MenuTriggerMode::LongPress,
        _ => MenuTriggerMode::Press,
    });
    app.invoke_focus_before();
    *p.callbacks.borrow_mut() = Callbacks::default();
    p.open(mode).await;
    p.until("root entered", |state| state["opacity"] == 1.)
        .await;
    let parent = app.get_popup();
    let row = |y| (parent.x + parent.width / 2., parent.y + y);
    let mouse = |(x, y)| pointer_move(window, x, y);
    if mode == "keyboard" {
        key(window, Key::DownArrow, None);
    } else {
        mouse(row(88.));
    }
    p.until("branch focused", |state| state["focus"] == "Branch")
        .await;
    key(window, Key::RightArrow, None);
    p.until("child focused", |state| state["focus"] == "Child first")
        .await;
    // Match the settled browser popover before establishing pointer capture.
    wait(250).await;
    let child = app.get_child_popup();
    let child_row = |y| (child.x + child.width / 2., child.y + y);
    let right = parent.x + parent.width;
    let gap = if child.x > right {
        ((right + child.x) / 2., child.y + child.height / 2.)
    } else {
        (right + 3., child.y - 4.)
    };
    let outside = (85., 64.);
    let start = if path.starts_with("reverse") {
        child_row(88.)
    } else {
        outside
    };
    let end = match path {
        "child" | "child-held" | "keep-child" => child_row(88.),
        "child-disabled" => child_row(56.),
        "child-padding" => child_row(3.),
        "parent" | "parent-held" | "multiple-parent" | "transfer-parent" => row(24.),
        "parent-disabled" => row(56.),
        "parent-padding" => row(3.),
        "branch" => row(88.),
        "gap" => gap,
        "outside-move" => (40., 365.),
        _ => outside,
    };
    mouse(start);
    record(&mut p, "ready");
    pointer(window, true, PointerEventButton::Left, start.0, start.1);
    record(&mut p, "down");
    if start != end {
        mouse(end);
    }
    record(&mut p, "move");
    if path.ends_with("-held") {
        wait(320).await;
        record(&mut p, "held");
    }
    pointer(window, false, PointerEventButton::Left, end.0, end.1);
    record(&mut p, "up");
    wait(24).await;
    record(&mut p, "frame");
    wait(336).await;
    record(&mut p, "settled");
    json!({
        "states": p.states,
        "targets": {"start": start, "end": end,
            "parent": [parent.x,parent.y,parent.width,parent.height],
            "child": [child.x,child.y,child.width,child.height]}
    })
}
