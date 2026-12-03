// SPDX-License-Identifier: Apache-2.0
use crate::{
    install_menu_logic,
    trigger_modes::{key, wait},
    AsyncLoadingWindow, MenuLogic, MenuRow, MenuRowKind,
};
use i_slint_core::{
    accessibility::AccessibleStringProperty,
    item_tree::{visit_items, ItemRc, ItemVisitorResult, TraversalOrder},
    items::AccessibleRole,
    window::WindowInner,
};
use serde_json::{json, Value};
use slint::{
    platform::{Key, WindowEvent},
    ComponentHandle, LogicalPosition, ModelRc, PlatformError, VecModel, Window,
};
use std::{fs, path::PathBuf, time::Instant};

fn sample(window: &Window, start: Instant) -> Value {
    let frame = window.take_snapshot().expect("render a software frame");
    let frame_ms = start.elapsed().as_secs_f64() * 1000.0;
    let tree = WindowInner::from_pub(window).component();
    let mut rows = 0;
    let mut visible_rows = 0;
    let mut viewport = (0.0, 0.0);
    visit_items(
        &tree,
        TraversalOrder::BackToFront,
        |tree, _, index, &in_viewport| {
            let item = ItemRc::new(tree.clone(), index);
            let role = item.accessible_role();
            let name = item.accessible_string_property(AccessibleStringProperty::Label);
            let enters = role == AccessibleRole::List && name.as_deref() == Some("Async results");
            if enters {
                if !item.is_visible() {
                    return ItemVisitorResult::SkipChildren;
                }
                let size = item.geometry().size;
                viewport = (size.width, size.height);
            }
            if in_viewport && matches!(role, AccessibleRole::ListItem | AccessibleRole::Groupbox) {
                rows += 1;
                visible_rows += usize::from(item.is_visible());
            }
            ItemVisitorResult::Continue(in_viewport || enters)
        },
        false,
    );
    json!({"realized":rows,"visible":visible_rows,"viewport":viewport,"frame":[frame.width(),frame.height()],"sampleMs":frame_ms})
}

fn make_rows(count: usize) -> Vec<MenuRow> {
    let mut rows = Vec::with_capacity(count + count / 64);
    for index in 0..count {
        if index % 64 == 0 {
            rows.push(MenuRow {
                key: format!("section-{index}").into(),
                label: format!("Section {index}").into(),
                kind: MenuRowKind::Section,
                ..Default::default()
            });
        }
        rows.push(MenuRow {
            key: format!("row-{index}").into(),
            label: if index == count - 1 {
                "Special result".into()
            } else {
                format!("Result {index}").into()
            },
            enabled: index % 64 != 0,
            ..Default::default()
        });
    }
    rows
}

async fn case(ui: &AsyncLoadingWindow, size: usize, inline: bool, baseline: bool) -> Value {
    ui.set_inline_mode(inline);
    ui.invoke_set_popup_open(false);
    ui.set_rows(ModelRc::default());
    ui.invoke_focus_input();
    key(ui.window(), "a", Some(Key::Control));
    key(ui.window(), Key::Backspace, None);
    ui.invoke_set_popup_open(false);
    let rows = make_rows(size);
    let total = rows.len();
    let start = Instant::now();
    ui.set_rows(ModelRc::new(VecModel::from(rows)));
    if !inline {
        key(ui.window(), Key::DownArrow, None);
    }
    let open = sample(ui.window(), start);
    assert!(
        open["visible"].as_u64().unwrap() > 0,
        "empty measurement {open}"
    );
    if baseline {
        return json!({"logicalRows":total,"options":size,"open":open});
    }

    let (x, y) = (110.0, 138.0);
    let start = Instant::now();
    ui.window().dispatch_event(WindowEvent::PointerScrolled {
        position: LogicalPosition::new(x, y),
        delta_x: 0.0,
        delta_y: -124.0,
    });
    let scroll = sample(ui.window(), start);

    // Starting from a cleared virtual focus, Up wraps to the last enabled option.
    if !inline {
        ui.invoke_set_popup_open(false);
        wait(10).await;
    }
    ui.invoke_focus_input();
    key(ui.window(), Key::UpArrow, None);
    wait(20).await;
    let distant = sample(ui.window(), Instant::now());
    let last = format!("row-{}", size - 1);
    assert_eq!(ui.get_focused_key().as_str(), last);
    let start = Instant::now();
    key(ui.window(), Key::Return, None);
    let select_ms = start.elapsed().as_secs_f64() * 1000.0;
    if !inline {
        assert_eq!(ui.get_selection().as_str(), last);
    }

    ui.invoke_focus_input();
    let start = Instant::now();
    key(ui.window(), "a", Some(Key::Control));
    key(ui.window(), "special", None);
    let filter = sample(ui.window(), start);
    for result in [&open, &scroll, &distant] {
        assert!(
            result["realized"].as_u64().unwrap() < 64,
            "viewport must bound realization {result}"
        );
    }
    json!({"logicalRows":total,"options":size,"open":open,"scroll":scroll,"distant":distant,"selectedKey":last,"selectMs":select_ms,"filter":filter})
}

pub fn run(directory: PathBuf, frameless: bool, baseline: bool) -> Result<(), PlatformError> {
    fs::create_dir_all(&directory).unwrap();
    let ui = AsyncLoadingWindow::new()?;
    ui.set_frameless(frameless);
    install_menu_logic(ui.global::<MenuLogic>());
    let weak = ui.as_weak();
    slint::spawn_local(async move {
        let ui = weak.unwrap();
        let mut report = json!({"platform":std::env::consts::OS,"baseline":baseline,"controls":{}});
        wait(65).await;
        for (name, inline) in [("combo", false), ("autocomplete", true)] {
            let mut cases = Vec::new();
            let sizes: &[usize] = if baseline {
                &[512, 2048]
            } else {
                &[512, 2048, 16384]
            };
            for &size in sizes {
                let result = case(&ui, size, inline, baseline).await;
                println!(
                    "{name} {size} options: {} native rows",
                    result["open"]["realized"]
                );
                cases.push(result);
                report["controls"][name] = json!(cases);
                fs::write(
                    directory.join("observed.json"),
                    serde_json::to_vec_pretty(&report).unwrap(),
                )
                .unwrap();
            }
        }
        fs::write(
            directory.join("observed.json"),
            serde_json::to_vec_pretty(&report).unwrap(),
        )
        .unwrap();
        slint::quit_event_loop().unwrap();
    })
    .unwrap();
    ui.run()
}
