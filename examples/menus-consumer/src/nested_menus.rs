// SPDX-License-Identifier: Apache-2.0
use crate::{
    install_menu_logic,
    trigger_modes::{capture, key, pointer, pointer_move, wait},
    MenuLogic, MenuRow, MenuRowKind, NestedMenuWindow, OverlayAnchor,
};
use serde_json::{json, Value};
use slint::{
    platform::{Key, PointerEventButton},
    ComponentHandle, Model, ModelRc, PlatformError, VecModel, Window,
};
use std::{
    cell::RefCell,
    fs,
    path::{Path, PathBuf},
    rc::Rc,
};

#[derive(Clone, Copy, Eq, PartialEq)]
enum ModelCase {
    Basic,
    Siblings,
    Reorder,
    Disable,
    Remove,
    Reparent,
}

fn row(key: &str, parent: &str, label: &str, kind: MenuRowKind, enabled: bool) -> MenuRow {
    MenuRow {
        key: key.into(),
        parent_key: parent.into(),
        label: label.into(),
        kind,
        enabled,
        ..Default::default()
    }
}

fn row_values(depth: usize, case: ModelCase) -> Vec<MenuRow> {
    let mut result = Vec::new();
    for level in 0..=depth {
        let parent = if level == 0 {
            String::new()
        } else {
            format!("branch-{level}")
        };
        if level == 3 && matches!(case, ModelCase::Reorder | ModelCase::Disable) {
            result.push(row(
                "fallback",
                &parent,
                "Fallback",
                MenuRowKind::Item,
                true,
            ));
        }
        result.push(row(
            &format!("disabled-{level}"),
            &parent,
            "Off",
            MenuRowKind::Item,
            false,
        ));
        if level == depth {
            result.push(row("deep-leaf", &parent, "Done", MenuRowKind::Item, true));
        } else if level != 3 || case != ModelCase::Remove {
            let number = level + 1;
            let owner = if level == 3 && case == ModelCase::Reparent {
                "branch-2"
            } else {
                &parent
            };
            result.push(row(
                &format!("branch-{number}"),
                owner,
                &char::from(b'A' + level as u8).to_string(),
                MenuRowKind::Submenu,
                level != 3 || case != ModelCase::Disable,
            ));
        }
        if level == 3 && case != ModelCase::Basic {
            result.push(row(
                "alternate",
                &parent,
                "Sibling",
                MenuRowKind::Submenu,
                true,
            ));
            result.push(row(
                "alternate-leaf",
                "alternate",
                "Sibling leaf",
                MenuRowKind::Item,
                true,
            ));
            if !matches!(case, ModelCase::Reorder | ModelCase::Disable) {
                result.push(row(
                    "fallback",
                    &parent,
                    "Fallback",
                    MenuRowKind::Item,
                    true,
                ));
            }
        }
    }
    result
}

fn rows(depth: usize, case: ModelCase) -> ModelRc<MenuRow> {
    ModelRc::new(VecModel::from(row_values(depth, case)))
}

fn invalidate_row(model: &VecModel<MenuRow>, key: &str, remove: bool) {
    let index = model.iter().position(|entry| entry.key == key).unwrap();
    if remove {
        model.remove(index);
    } else {
        let mut entry = model.row_data(index).unwrap();
        entry.enabled = false;
        model.set_row_data(index, entry);
    }
}

fn bounds(rect: &OverlayAnchor) -> Value {
    json!({"x":rect.x,"y":rect.y,"width":rect.width,"height":rect.height})
}

fn click(window: &Window, x: f32, y: f32) {
    pointer_move(window, x, y);
    pointer(window, true, PointerEventButton::Left, x, y);
    pointer(window, false, PointerEventButton::Left, x, y);
}

async fn enter(ui: &NestedMenuWindow, depth: usize, steps: usize, rtl: bool) -> Vec<Value> {
    let window = ui.window();
    ui.invoke_focus_trigger();
    key(window, Key::DownArrow, None);
    let mut panels = Vec::new();
    for level in 0..=steps {
        wait(85).await;
        let expected = if level == depth {
            "deep-leaf".into()
        } else {
            format!("branch-{}", level + 1)
        };
        assert_eq!(
            ui.get_focused_key().as_str(),
            expected,
            "forward focus at depth {level}"
        );
        let rect = if level == 0 {
            ui.get_popup()
        } else {
            ui.get_submenu()
        };
        assert!(
            rect.width > 0.0 && rect.height > 0.0,
            "painted panel at depth {level}"
        );
        panels.push(json!({"bounds":bounds(&rect), "focus":expected}));
        if level < steps {
            key(
                window,
                if rtl { Key::LeftArrow } else { Key::RightArrow },
                None,
            );
        }
    }
    panels
}

async fn trace(ui: &NestedMenuWindow, directory: &Path, rtl: bool, coarse: bool) -> Value {
    let label = format!(
        "{}-{}",
        if rtl { "rtl" } else { "ltr" },
        if coarse { "coarse" } else { "fine" }
    );
    let window = ui.window();
    ui.set_rtl(rtl);
    ui.set_coarse(coarse);
    ui.set_rows(rows(5, ModelCase::Basic));
    wait(60).await;
    let panels = enter(ui, 5, 5, rtl).await;
    capture(window, directory, &label, "keyboard");
    let frame = window.take_snapshot().expect("settled submenu paint");
    let row_height = if coarse { 40 } else { 32 };
    // Sample the top center of each enabled row, where the keyboard outline is solid.
    let outlined: Vec<_> = panels
        .iter()
        .map(|panel| {
            let rect = &panel["bounds"];
            let x = (rect["x"].as_f64().unwrap() + rect["width"].as_f64().unwrap() / 2.0) as usize;
            let y = rect["y"].as_f64().unwrap() as usize + 8 + row_height;
            let offset = (y * frame.width() as usize + x) * 4;
            let pixel = &frame.as_bytes()[offset..offset + 4];
            pixel[2] > pixel[1] && pixel[1] > pixel[0]
        })
        .collect();
    assert_eq!(outlined, [false, false, false, false, false, true]);
    let mut returned = Vec::new();
    for level in (1..=5).rev() {
        let back = if rtl { Key::RightArrow } else { Key::LeftArrow };
        key(
            window,
            if level % 2 == 1 { Key::Escape } else { back },
            None,
        );
        let expected = format!("branch-{level}");
        assert_eq!(
            ui.get_focused_key().as_str(),
            expected,
            "immediate return from depth {level}"
        );
        returned.push(expected);
    }
    key(window, Key::Escape, None);
    assert!(!ui.get_open() && ui.get_trigger_focused());

    let pointer_panels = open_by_pointer(ui, directory, &label, 5, rtl, coarse).await;
    println!("{label}: five nested keyboard and pointer panels passed");
    json!({"panels":panels,"outlined":outlined,"returned":returned,"pointer":pointer_panels,"action":"deep-leaf"})
}

async fn open_by_pointer(
    ui: &NestedMenuWindow,
    directory: &Path,
    label: &str,
    depth: usize,
    rtl: bool,
    coarse: bool,
) -> Vec<Value> {
    let window = ui.window();
    let acts = ui.get_action_count();
    click(window, if rtl { 554.0 } else { 66.0 }, 42.0);
    wait(85).await;
    let mut pointer_panels = Vec::new();
    let row_height = if coarse { 40.0 } else { 32.0 };
    let first = ui.get_popup();
    pointer_move(
        window,
        first.x + first.width / 2.0,
        first.y + 8.0 + row_height / 2.0,
    );
    wait(250).await;
    assert_eq!(
        ui.get_submenu().width,
        0.0,
        "a disabled row cannot open a branch"
    );
    for level in 0..=depth {
        let rect = if level == 0 {
            ui.get_popup()
        } else {
            ui.get_submenu()
        };
        assert!(rect.width > 0.0, "pointer opened depth {level}");
        pointer_panels.push(bounds(&rect));
        let x = rect.x + rect.width / 2.0;
        let y = rect.y + 8.0 + row_height * 1.5;
        if level < depth {
            pointer_move(window, x, y);
            wait(285).await;
        } else {
            capture(window, directory, label, "pointer");
            click(window, x, y);
        }
    }
    assert_eq!(ui.get_last_action(), "deep-leaf");
    assert_eq!(ui.get_action_count(), acts + 1, "dispatch one leaf action");
    assert!(!ui.get_open() && ui.get_trigger_focused());
    pointer_panels
}

async fn mutations(ui: &NestedMenuWindow, directory: &Path) -> Value {
    let window = ui.window();
    ui.set_rtl(false);
    ui.set_coarse(false);
    ui.set_rows(rows(6, ModelCase::Basic));
    wait(60).await;
    let fresh_pointer = open_by_pointer(ui, directory, "depth-six", 6, false, false).await;
    assert_ne!(
        fresh_pointer[6], fresh_pointer[5],
        "publish the newly instantiated pointer panel"
    );
    ui.set_rows(rows(9, ModelCase::Basic));
    wait(60).await;
    enter(ui, 9, 9, false).await;
    key(window, Key::Return, None);
    assert!(!ui.get_open() && ui.get_trigger_focused());
    assert_eq!(ui.get_last_action(), "deep-leaf");

    ui.set_rows(rows(5, ModelCase::Siblings));
    wait(60).await;
    enter(ui, 5, 3, false).await;
    key(window, Key::DownArrow, None);
    key(window, Key::RightArrow, None);
    wait(90).await;
    assert_eq!(ui.get_focused_key(), "alternate-leaf");
    key(window, Key::Escape, None);
    assert_eq!(ui.get_focused_key(), "alternate");
    for _ in 0..4 {
        key(window, Key::Escape, None);
    }
    assert!(!ui.get_open());

    for (case, expected) in [
        (ModelCase::Disable, "fallback"),
        (ModelCase::Remove, "alternate"),
        (ModelCase::Reparent, "alternate"),
    ] {
        ui.set_rows(rows(5, ModelCase::Siblings));
        wait(60).await;
        enter(ui, 5, 5, false).await;
        let previous = ui.get_submenu();
        if case == ModelCase::Disable {
            ui.set_rows(rows(5, ModelCase::Reorder));
            wait(165).await;
            assert_eq!(
                ui.get_focused_key(),
                "deep-leaf",
                "the retained active row keeps its key"
            );
            assert_eq!(
                ui.get_submenu().y,
                previous.y + 32.0,
                "the visible path follows its moved anchor"
            );
        }
        let actions = ui.get_action_count();
        ui.set_rows(rows(5, case));
        wait(165).await;
        assert_eq!(
            ui.get_focused_key(),
            expected,
            "restore an eligible row after an invalid ancestor"
        );
        assert_eq!(ui.get_action_count(), actions, "model edits emit no action");
        for level in (1..=3).rev() {
            key(window, Key::Escape, None);
            assert_eq!(ui.get_focused_key().as_str(), format!("branch-{level}"));
        }
        key(window, Key::Escape, None);
        assert!(!ui.get_open() && ui.get_trigger_focused());
    }
    json!({"pointerGrew":true,"depthNine":true,"sibling":true,"reorder":true,"disable":true,"delete":true,"reparent":true})
}

async fn in_place_updates(ui: &NestedMenuWindow) -> Value {
    let window = ui.window();
    for remove in [false, true] {
        let model = Rc::new(VecModel::from(row_values(9, ModelCase::Basic)));
        ui.set_rows(ModelRc::from(model.clone()));
        wait(60).await;
        enter(ui, 9, 9, false).await;
        invalidate_row(&model, "deep-leaf", remove);
        wait(40).await;
        let actions = ui.get_action_count();
        key(window, Key::Return, None);
        assert_eq!(
            ui.get_action_count(),
            actions,
            "stale leaf must not activate after remove={remove}"
        );
        assert!(ui.get_open());
        key(window, Key::DownArrow, None);
        assert_eq!(ui.get_focused_key(), "");
        for _ in 0..10 {
            key(window, Key::Escape, None);
        }
        assert!(!ui.get_open());
    }

    let peer_model = Rc::new(VecModel::from(vec![
        row("branch-1", "", "A", MenuRowKind::Item, true),
        row("peer-only", "", "A", MenuRowKind::Item, true),
    ]));
    ui.set_peer_rows(ModelRc::from(peer_model.clone()));
    ui.invoke_focus_peer();
    assert_eq!(ui.get_peer_focused_key(), "branch-1");

    for remove in [false, true] {
        let mut values = row_values(9, ModelCase::Siblings);
        for entry in &mut values {
            if matches!(entry.key.as_str(), "alternate" | "fallback") {
                entry.label = "Same".into();
            }
        }
        let model = Rc::new(VecModel::from(values));
        ui.set_rows(ModelRc::from(model.clone()));
        wait(60).await;
        enter(ui, 9, 9, false).await;
        invalidate_row(&model, "branch-4", remove);
        wait(100).await;
        assert_eq!(ui.get_focused_key(), "alternate");
        for expected in ["fallback", "alternate", "fallback"] {
            key(window, Key::DownArrow, None);
            assert_eq!(
                ui.get_focused_key(),
                expected,
                "same model after remove={remove}"
            );
        }
        let actions = ui.get_action_count();
        key(window, Key::Return, None);
        assert_eq!(ui.get_last_action(), "fallback");
        assert_eq!(ui.get_action_count(), actions + 1);
        assert!(!ui.get_open());
    }

    let mut values = row_values(9, ModelCase::Basic);
    values.push(row("root-fallback", "", "A", MenuRowKind::Item, true));
    let model = Rc::new(VecModel::from(values));
    ui.set_rows(ModelRc::from(model.clone()));
    wait(60).await;
    enter(ui, 9, 9, false).await;
    invalidate_row(&model, "branch-1", true);
    wait(100).await;
    assert_eq!(ui.get_submenu().width, 0.0);
    assert_eq!(ui.get_focused_key(), "root-fallback");
    key(window, Key::DownArrow, None);
    assert_eq!(ui.get_focused_key(), "root-fallback");
    let actions = ui.get_action_count();
    key(window, Key::Return, None);
    assert_eq!(ui.get_last_action(), "root-fallback");
    assert_eq!(ui.get_action_count(), actions + 1);
    assert!(!ui.get_open());

    assert_eq!(ui.get_peer_focused_key(), "branch-1");
    ui.invoke_focus_peer();
    key(window, Key::DownArrow, None);
    assert_eq!(ui.get_peer_focused_key(), "peer-only");
    peer_model.remove(0);
    wait(40).await;
    assert_eq!(ui.get_peer_focused_key(), "peer-only");
    key(window, Key::Return, None);
    assert_eq!(ui.get_last_action(), "peer-only");
    assert_eq!(ui.get_action_count(), actions + 2);
    invalidate_row(&peer_model, "peer-only", false);
    wait(40).await;
    key(window, Key::Return, None);
    assert_eq!(ui.get_peer_focused_key(), "");
    assert_eq!(ui.get_action_count(), actions + 2);
    json!({"disabledLeaf":true,"removedLeaf":true,"disable":true,"remove":true,"removeRoot":true,"independent":true,"standalone":true})
}

fn option_model(ui: &NestedMenuWindow) -> Rc<VecModel<MenuRow>> {
    let model = Rc::new(VecModel::from(vec![
        row("alpha", "", "Alpha", MenuRowKind::Item, true),
        row("beta", "", "Beta", MenuRowKind::Item, false),
    ]));
    ui.set_option_rows(ModelRc::from(model.clone()));
    model
}

async fn in_place_options(ui: &NestedMenuWindow) -> Value {
    let window = ui.window();
    let actions = ui.get_action_count();
    for remove in [false, true] {
        for tab in [false, true] {
            let commit = if tab { Key::Tab } else { Key::Return };
            let picker = option_model(ui);
            wait(40).await;
            ui.invoke_show_picker();
            wait(40).await;
            assert!(ui.get_picker_open());
            assert_eq!(ui.get_picker_focus(), "alpha");
            invalidate_row(&picker, "alpha", remove);
            wait(40).await;
            key(window, commit, None);
            assert_eq!(
                ui.get_action_count(),
                actions,
                "Picker action after remove={remove}, tab={tab}"
            );
            assert_eq!(ui.get_option_selections(), 0);
            assert_eq!(ui.get_picker_selection(), "");
            assert_eq!(ui.get_picker_focus(), "");
            assert_eq!(ui.get_picker_open(), !tab);
            if !tab {
                key(window, Key::Escape, None);
            }

            let combo = option_model(ui);
            wait(40).await;
            ui.invoke_focus_combo();
            key(window, "a", None);
            key(window, "l", None);
            wait(40).await;
            key(window, Key::DownArrow, None);
            assert!(ui.get_combo_open());
            assert_eq!(ui.get_combo_focus(), "alpha");
            invalidate_row(&combo, "alpha", remove);
            wait(40).await;
            key(window, commit, None);
            wait(40).await;
            assert_eq!(
                ui.get_action_count(),
                actions,
                "ComboBox action after remove={remove}, tab={tab}"
            );
            assert_eq!(ui.get_option_selections(), 0);
            assert_eq!(ui.get_combo_accepts(), 0);
            assert_eq!(ui.get_combo_selection(), "");
            assert_eq!(ui.get_combo_query(), "");
            assert!(!ui.get_combo_open());
            if tab {
                assert!(ui.get_next_focused());
            }
        }
    }

    option_model(ui);
    wait(40).await;
    ui.invoke_show_picker();
    wait(40).await;
    assert_eq!(ui.get_picker_focus(), "alpha");
    key(window, Key::Tab, None);
    assert!(!ui.get_picker_open());
    assert_eq!(ui.get_action_count(), actions);
    assert_eq!(ui.get_option_selections(), 0);
    assert_eq!(ui.get_picker_selection(), "");
    json!({"pickerDisableEnter":true,"pickerRemoveEnter":true,"pickerDisableTab":true,"pickerRemoveTab":true,
           "pickerEligibleTab":true,"comboDisableEnter":true,"comboRemoveEnter":true,"comboDisableTab":true,"comboRemoveTab":true})
}

pub fn run(directory: PathBuf, frameless: bool) -> Result<(), PlatformError> {
    let ui = NestedMenuWindow::new()?;
    ui.set_frameless(frameless);
    install_menu_logic(ui.global::<MenuLogic>());
    let weak = ui.as_weak();
    slint::spawn_local(async move {
        let ui = weak.upgrade().expect("fixture is alive");
        fs::create_dir_all(&directory).unwrap();
        let mut report =
            json!({"backend":"winit/software","platform":std::env::consts::OS,"nested":{}});
        for (rtl, coarse) in [(false, false), (false, true), (true, false), (true, true)] {
            let name = format!(
                "{}-{}",
                if rtl { "rtl" } else { "ltr" },
                if coarse { "coarse" } else { "fine" }
            );
            report["nested"][name] = trace(&ui, &directory, rtl, coarse).await;
        }
        report["mutations"] = mutations(&ui, &directory).await;
        report["inPlace"] = in_place_updates(&ui).await;
        report["liveOptions"] = in_place_options(&ui).await;
        fs::write(
            directory.join("observed.json"),
            serde_json::to_vec_pretty(&report).unwrap(),
        )
        .unwrap();
        slint::quit_event_loop().unwrap();
    })
    .expect("schedule the nested menu trace");
    ui.run()
}

pub fn run_reader(directory: PathBuf) -> Result<(), PlatformError> {
    let app = NestedMenuWindow::new()?;
    app.set_reader(true);
    install_menu_logic(app.global::<MenuLogic>());
    let mut values = row_values(5, ModelCase::Basic);
    values.extend([
        row("reader-peer", "branch-4", "F", MenuRowKind::Submenu, true),
        row(
            "reader-disabled-peer",
            "reader-peer",
            "Off",
            MenuRowKind::Item,
            false,
        ),
        row(
            "reader-peer-leaf",
            "reader-peer",
            "Done",
            MenuRowKind::Item,
            true,
        ),
    ]);
    app.set_rows(ModelRc::new(VecModel::from(values)));
    app.set_animate_trajectory(true);
    let events = Rc::new(RefCell::new(Vec::new()));
    let actions = events.clone();
    app.on_observed_action(move |key| {
        actions.borrow_mut().push(json!(["action", key.as_str()]));
    });
    let opening = events.clone();
    app.on_observed_open(move |open| {
        opening.borrow_mut().push(json!(["open", open]));
    });
    let startup = app.as_weak();
    let timer = slint::Timer::default();
    timer.start(
        slint::TimerMode::Repeated,
        std::time::Duration::from_millis(15),
        move || {
            let Some(ui) = startup.upgrade() else { return };
            let focus = directory.join("menu-focus");
            if focus.is_file() {
                ui.invoke_focus_trigger();
                fs::remove_file(focus).unwrap();
                fs::write(directory.join("menu-focus-ready"), "").unwrap();
            }
            let request = directory.join("menu-snapshot");
            if let Ok(step) = fs::read_to_string(&request) {
                fs::remove_file(request).unwrap();
                println!(
                    "{}",
                    json!({"event":"sample", "step":step.trim(),
                "open":ui.get_open(), "triggerFocused":ui.get_trigger_focused(),
                "key":ui.get_focused_key().as_str(), "actionCount":ui.get_action_count(),
                "lastAction":ui.get_last_action().as_str(), "events":&*events.borrow()})
                );
            }
            if directory.join("menu-stop").is_file() {
                slint::quit_event_loop().unwrap();
            }
        },
    );
    app.show()?;
    println!(
        "{}",
        json!({"event":"native-ready","processId":std::process::id()})
    );
    slint::run_event_loop()
}
