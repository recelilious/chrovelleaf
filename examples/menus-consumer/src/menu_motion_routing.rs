// SPDX-License-Identifier: Apache-2.0
use crate::{
    install_menu_logic, pointer_trajectory,
    trigger_modes::{key, pointer, pointer_move, wait},
    verify::capture_window_frame,
    MenuLogic, NestedMenuWindow, OverlayAnchor,
};
use i_slint_core::{
    accessibility::{
        accessible_descendents, accessible_focus_delegate_position, AccessibleStringProperty,
    },
    item_tree::{visit_items, ItemRc, ItemVisitorResult, ParentItemTraversalMode, TraversalOrder},
    items::{AccessibleRole, Opacity, TouchArea},
    window::WindowInner,
};
use serde_json::{json, Map, Value};
use slint::{
    platform::{Key, PointerEventButton},
    ComponentHandle, PlatformError, Window,
};
use std::{
    cell::RefCell,
    fs,
    path::{Path, PathBuf},
    rc::Rc,
    time::Instant,
};

type Point = (f32, f32);
type Actions = RefCell<Vec<(Instant, String)>>;

fn owner(item: &ItemRc, predicate: impl Fn(&ItemRc) -> bool) -> Option<ItemRc> {
    let mut current = Some(item.clone());
    while let Some(item) = current {
        if predicate(&item) {
            return Some(item);
        }
        current = item.parent_item(ParentItemTraversalMode::StopAtPopups);
    }
    None
}

fn label(item: &ItemRc) -> String {
    item.accessible_string_property(AccessibleStringProperty::Label)
        .map_or_else(String::new, |label| label.to_string())
}

pub(crate) fn ancestor_opacity(item: &ItemRc) -> f32 {
    let mut product = 1.;
    let mut current = Some(item.clone());
    while let Some(item) = current {
        if let Some(opacity) = item.downcast::<Opacity>() {
            product *= Opacity::FIELD_OFFSETS
                .opacity()
                .apply_pin(opacity.as_pin_ref())
                .get();
        }
        current = item.parent_item(ParentItemTraversalMode::StopAtPopups);
    }
    product
}

pub(crate) fn focus_label(item: &ItemRc) -> String {
    if let Some(list) = owner(item, |item| item.accessible_role() == AccessibleRole::List) {
        if let Some(delegate) = accessible_focus_delegate_position(&list)
            .and_then(|offset| accessible_descendents(&list).nth(offset))
        {
            return label(&delegate);
        }
        return format!("{} menu", label(&list));
    }
    label(item)
}

fn rect(bounds: &OverlayAnchor) -> Value {
    json!({"x": bounds.x, "y": bounds.y, "width": bounds.width, "height": bounds.height})
}

fn center(bounds: &OverlayAnchor, row: usize) -> Point {
    (
        bounds.x + bounds.width / 2.,
        bounds.y + 8. + row as f32 * 32. + 16.,
    )
}

fn click(window: &Window, (x, y): Point) {
    pointer_move(window, x, y);
    pointer(window, true, PointerEventButton::Left, x, y);
    pointer(window, false, PointerEventButton::Left, x, y);
}

struct Probe<'a> {
    ui: &'a NestedMenuWindow,
    start: Instant,
    trigger: ItemRc,
    actions: &'a Actions,
    frames: Vec<Value>,
    marks: Map<String, Value>,
    child_bounds: OverlayAnchor,
    identities: Vec<ItemRc>,
}

impl Probe<'_> {
    fn sample(&mut self) -> Value {
        let inner = WindowInner::from_pub(self.ui.window());
        let root = self.ui.get_popup();
        let child = self.ui.get_submenu();
        if child.width > 0. {
            self.child_bounds = child.clone();
        }
        let mut panels = Vec::new();
        let mut hit = String::new();
        visit_items(
            &inner.component(),
            TraversalOrder::BackToFront,
            |tree, _, index, _| {
                let item = ItemRc::new(tree.clone(), index);
                if item.accessible_role() == AccessibleRole::List && item.is_visible() {
                    {
                        let opacity = ancestor_opacity(&item);
                        let (role, bounds, opened) = if label(&item) == "Travel" {
                            ("child", &self.child_bounds, child.width > 0.)
                        } else if label(&item) == "Trajectory" {
                            ("root", &root, self.ui.get_open())
                        } else {
                            return ItemVisitorResult::Continue(());
                        };
                        if bounds.width > 0. && (opened || opacity > 0.) {
                            let identity = self
                                .identities
                                .iter()
                                .position(|node| *node == item)
                                .unwrap_or_else(|| {
                                    self.identities.push(item);
                                    self.identities.len() - 1
                                });
                            panels.push(json!({"id":identity + 1,"role":role,"opacity":opacity,"exiting":!opened,"bounds":rect(bounds)}));
                        }
                    }
                } else if let Some(area) = item.downcast::<TouchArea>() {
                    let area = area.as_pin_ref();
                    let enabled = TouchArea::FIELD_OFFSETS.enabled().apply_pin(area).get();
                    let hovered = TouchArea::FIELD_OFFSETS.has_hover().apply_pin(area).get();
                    if enabled && hovered && item.is_visible() {
                        if let Some(row) = owner(&item, |item| {
                            item.accessible_role() == AccessibleRole::ListItem
                        }) {
                            hit = label(&row);
                        }
                    }
                }
                ItemVisitorResult::Continue(())
            },
            (),
        );
        let focused = inner.focus_item.borrow().upgrade();
        let trigger_focused = focused.as_ref() == Some(&self.trigger);
        json!({
            "at":self.start.elapsed().as_secs_f64() * 1_000.,
            "expanded":self.ui.get_open(),
            "childOpen":child.width > 0.,
            "focus":if trigger_focused {"trajectory-trigger".into()} else {focused.as_ref().map(focus_label).unwrap_or_default()},
            "triggerFocused":trigger_focused,
            "hostFocused":self.ui.get_next_focused(),
            "actions":self.actions.borrow().iter().map(|(_, key)| key).collect::<Vec<_>>(),
            "hit":hit,
            "panels":panels,
        })
    }

    fn mark(&mut self, name: &str) -> f64 {
        let sample = self.sample();
        let at = sample["at"].as_f64().unwrap();
        self.marks.insert(name.into(), sample);
        at
    }

    async fn until(&mut self, predicate: impl Fn(&Value) -> bool) -> bool {
        let phase = Instant::now();
        while phase.elapsed().as_millis() < 2_500 {
            let sample = self.sample();
            let done = predicate(&sample);
            self.frames.push(sample);
            if done {
                return true;
            }
            wait(8).await;
        }
        false
    }
}

fn has_panel(sample: &Value, role: &str, test: impl Fn(f64) -> bool) -> bool {
    sample["panels"]
        .as_array()
        .unwrap()
        .iter()
        .any(|panel| panel["role"] == role && test(panel["opacity"].as_f64().unwrap()))
}

async fn scenario(
    ui: &NestedMenuWindow,
    actions: &Actions,
    x: f32,
    rtl: bool,
    name: &str,
    capture: Option<&Path>,
) -> Value {
    let window = ui.window();
    ui.invoke_dismiss_menu();
    let transfer = matches!(name, "host-before-child-exit" | "host-after-child-exit");
    ui.set_show_host_field(transfer);
    wait(230).await;
    ui.invoke_focus_trigger();
    actions.borrow_mut().clear();
    let trigger = WindowInner::from_pub(window)
        .focus_item
        .borrow()
        .upgrade()
        .unwrap();
    let mut probe = Probe {
        ui,
        start: Instant::now(),
        trigger,
        actions,
        frames: Vec::new(),
        marks: Map::new(),
        child_bounds: OverlayAnchor::default(),
        identities: Vec::new(),
    };
    let trigger_point = (x + 52., 60.);
    click(window, trigger_point);
    let root_seen = probe
        .until(|sample| has_panel(sample, "root", |opacity| opacity == 1.))
        .await;
    assert!(root_seen, "root panel opacity could not be captured");
    let root = ui.get_popup();
    let trigger_row = center(&root, 0);
    pointer_move(window, trigger_row.0, trigger_row.1);
    let child_seen = probe
        .until(|sample| has_panel(sample, "child", |opacity| opacity > 0.))
        .await;
    assert!(child_seen, "child panel did not present");
    probe.mark("entry");
    let child = ui.get_submenu();
    let child_point = center(&child, 3);
    let right = child.x > root.x;
    let toward =
        |fraction| root.x + 8. + (root.width - 16.) * if right { fraction } else { 1. - fraction };

    match name {
        "leave-reenter" => {
            pointer_move(window, 320., 385.);
            probe.mark("leave");
            wait(12).await;
            pointer_move(window, child_point.0, child_point.1);
            probe.mark("reenter");
            if let Some(capture) = capture {
                capture_window_frame(window, capture, "reenter");
            }
        }
        "reopen-child" | "exit-hit" => {
            pointer_move(window, child_point.0, child_point.1);
            wait(12).await;
            pointer_move(window, child_point.0 + 3., child_point.1);
            // Chromium had focus on Target and child opacity near 0.39 at Escape.
            // A fixed delay can leave too little time to interrupt the reversal.
            assert!(
                probe
                    .until(|sample| {
                        sample["focus"] == "Target"
                            && has_panel(sample, "child", |opacity| (0.35..1.).contains(&opacity))
                    })
                    .await,
                "missed the focused child during entry"
            );
            probe.mark("child");
            key(window, Key::Escape, None);
            probe.mark("close");
            wait(12).await;
            if name == "reopen-child" {
                key(
                    window,
                    if rtl { Key::LeftArrow } else { Key::RightArrow },
                    None,
                );
                probe.mark("reopen");
            } else {
                click(window, child_point);
                probe.mark("exit-click");
            }
        }
        _ => {
            pointer_move(window, toward(0.41), trigger_row.1);
            pointer_move(window, toward(0.58), trigger_row.1 + 32. * 0.22);
            let aim = probe.mark("aim");
            probe
                .until(|sample| sample["at"].as_f64().unwrap() - aim >= 55.)
                .await;
            pointer_move(window, toward(0.81), center(&root, 1).1);
            probe.mark("cross");
            if name == "cross-commit" || transfer {
                pointer_move(window, child_point.0, child_point.1);
                probe.mark("child");
                click(window, child_point);
            } else {
                key(window, Key::DownArrow, None);
                probe.mark("keyboard");
                key(window, Key::Return, None);
            }
            probe.mark("commit");
            if transfer {
                let after = name == "host-after-child-exit";
                // Transfer before and after the child disappears, while the root still paints.
                assert!(
                    probe
                        .until(|sample| {
                            has_panel(sample, "root", |opacity| opacity > 0. && opacity < 1.)
                                && has_panel(sample, "child", |opacity| opacity > 0.) != after
                        })
                        .await,
                    "missed the requested child exit phase"
                );
                probe.mark("before-transfer");
                ui.invoke_focus_host_field();
                probe.mark("transfer");
                assert!(ui.get_next_focused());
                assert!(probe.until(|sample| sample["panels"] == json!([])).await);
            } else if name == "reopen-root" {
                wait(12).await;
                click(window, trigger_point);
                probe.mark("reopen");
            } else {
                probe
                    .until(|sample| {
                        sample["panels"] == json!([]) && sample["triggerFocused"] == true
                    })
                    .await;
                probe.mark("restored");
            }
        }
    }
    let settled = probe
        .until(|sample| {
            sample["panels"]
                .as_array()
                .unwrap()
                .iter()
                .all(|panel| panel["opacity"] == 1. && panel["exiting"] == false)
        })
        .await;
    assert!(settled, "presentation did not settle: {name}");
    let settled_at = probe.mark("settled");
    if transfer || matches!(name, "cross-commit" | "keyboard-takeover" | "reopen-root") {
        probe
            .until(|sample| sample["at"].as_f64().unwrap() - settled_at >= 100.)
            .await;
    }
    let final_sample = probe.sample();
    if transfer {
        let at = probe.marks["transfer"]["at"].as_f64().unwrap();
        assert!(probe
            .frames
            .iter()
            .filter(|s| s["at"].as_f64().unwrap() >= at)
            .all(|s| s["hostFocused"] == true && s["triggerFocused"] == false));
        assert!(ui.get_next_focused());
        assert_eq!(final_sample["actions"], json!(["target"]));
    }
    if let Some(capture) = capture {
        capture_window_frame(window, capture, "steady");
    }
    let events: Vec<_> = actions
        .borrow()
        .iter()
        .map(|(at, key)| {
            json!({"type":"action","key":key,
        "at":at.duration_since(probe.start).as_secs_f64() * 1_000.})
        })
        .collect();
    json!({"side":if right {"right"} else {"left"}, "frames":probe.frames, "events":events,
        "marks":probe.marks,"final":final_sample})
}

fn motion_window(frameless: bool, actions: Rc<Actions>) -> Result<NestedMenuWindow, PlatformError> {
    let ui = NestedMenuWindow::new()?;
    ui.set_frameless(frameless);
    ui.set_animate_trajectory(true);
    ui.set_rows(pointer_trajectory::rows());
    install_menu_logic(ui.global::<MenuLogic>());
    ui.on_observed_action(move |action| {
        actions
            .borrow_mut()
            .push((Instant::now(), action.to_string()))
    });
    Ok(ui)
}

pub(crate) fn run(directory: PathBuf, frameless: bool) -> Result<(), PlatformError> {
    let actions = Rc::new(RefCell::new(Vec::new()));
    let mut ui = motion_window(frameless, actions.clone())?;
    ui.show()?;
    slint::spawn_local(async move {
        let plan: Value = serde_json::from_str(include_str!("trajectory-cases.json")).unwrap();
        let cases: Vec<String> =
            serde_json::from_str(include_str!("motion-routing-cases.json")).unwrap();
        fs::create_dir_all(&directory).unwrap();
        let mut report =
            json!({"platform":std::env::consts::OS,"backend":"winit/software","motionRouting":{}});
        for (index, profile) in plan["profiles"].as_array().unwrap().iter().enumerate() {
            if index > 0 {
                let next = motion_window(frameless, actions.clone()).unwrap();
                next.show().unwrap();
                ui.hide().unwrap();
                ui = next;
            }
            let name = profile["name"].as_str().unwrap();
            let x = profile["x"].as_f64().unwrap() as f32;
            let rtl = profile["rtl"].as_bool().unwrap();
            ui.set_rtl(rtl);
            ui.set_trajectory_x(x);
            for case in &cases {
                let capture =
                    (index == 0 && case == "leave-reenter").then_some(directory.as_path());
                let trace = scenario(&ui, &actions, x, rtl, case, capture).await;
                assert_eq!(trace["side"], profile["side"], "{name} physical placement");
                report["motionRouting"][name][case] = trace;
                fs::write(
                    directory.join("observed.json"),
                    serde_json::to_vec_pretty(&report).unwrap(),
                )
                .unwrap();
            }
            for case in ["host-before-child-exit", "host-after-child-exit"] {
                let trace = scenario(&ui, &actions, x, rtl, case, None).await;
                report["exitTransfers"][name][case] = trace;
            }
            fs::write(
                directory.join("observed.json"),
                serde_json::to_vec_pretty(&report).unwrap(),
            )
            .unwrap();
            println!("{name}: animated menu routes and exit transfers recorded");
        }
        slint::quit_event_loop().unwrap();
    })
    .unwrap();
    slint::run_event_loop()
}
