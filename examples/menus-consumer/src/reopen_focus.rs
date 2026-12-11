// SPDX-License-Identifier: Apache-2.0
use crate::{
    install_menu_logic,
    menu_motion_routing::{ancestor_opacity, focus_label},
    trigger_modes::{key, pointer, pointer_move, wait},
    MenuLogic, MenuTriggerMode, ReopenFocusWindow,
};
use i_slint_core::{
    accessibility::AccessibleStringProperty,
    item_tree::{visit_items, ItemRc, ItemVisitorResult, TraversalOrder},
    items::AccessibleRole,
    window::WindowInner,
};
use serde_json::{json, Map, Value};
use slint::{
    platform::{Key, PointerEventButton},
    ComponentHandle, PlatformError, Window,
};
use std::{cell::RefCell, fs, path::PathBuf, rc::Rc, time::Instant};

type Events = RefCell<Vec<(Instant, String, String)>>;
const TRIGGER: (f32, f32) = (234., 64.);

pub(crate) struct FocusOwners {
    trigger: ItemRc,
    before: ItemRc,
    after: ItemRc,
}

impl FocusOwners {
    pub(crate) fn measure(ui: &ReopenFocusWindow) -> Self {
        let capture = || {
            WindowInner::from_pub(ui.window())
                .focus_item
                .borrow()
                .upgrade()
                .unwrap()
        };
        ui.invoke_focus_trigger();
        let trigger = capture();
        ui.invoke_focus_after();
        let after = capture();
        ui.invoke_focus_before();
        let before = capture();
        Self {
            trigger,
            before,
            after,
        }
    }

    pub(crate) fn name(&self, selected: Option<&ItemRc>) -> String {
        match selected {
            Some(item) if item == &self.trigger => "trigger".into(),
            Some(item) if item == &self.before => "before".into(),
            Some(item) if item == &self.after => "after".into(),
            Some(item) => {
                let focus = focus_label(item);
                if focus == "Commands menu" {
                    "menu".into()
                } else {
                    focus
                }
            }
            None => "window".into(),
        }
    }
}

struct Probe<'a> {
    ui: &'a ReopenFocusWindow,
    owners: &'a FocusOwners,
    events: &'a Events,
    start: Instant,
    marks: Map<String, Value>,
    frames: Vec<Value>,
    panels: RefCell<Vec<ItemRc>>,
}

impl Probe<'_> {
    fn sample(&self) -> Value {
        let inner = WindowInner::from_pub(self.ui.window());
        let mut opacity = None;
        let mut panel = None;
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
                        == Some("Commands")
                {
                    opacity = Some(ancestor_opacity(&item));
                    let mut panels = self.panels.borrow_mut();
                    let index = panels
                        .iter()
                        .position(|node| *node == item)
                        .unwrap_or_else(|| {
                            panels.push(item);
                            panels.len() - 1
                        });
                    panel = Some(index + 1);
                    return ItemVisitorResult::Abort;
                }
                ItemVisitorResult::Continue(())
            },
            (),
        );
        let open = self.ui.get_open();
        let active = self.ui.get_active_key();
        let focus = inner.focus_item.borrow().upgrade();
        json!({
            "at":self.start.elapsed().as_secs_f64() * 1000.,
            "open":open,
            "panel":panel,
            "opacity":opacity.unwrap_or(0.),
            "exiting":!open && opacity.is_some_and(|opacity| opacity > 0.),
            "focus":self.owners.name(focus.as_ref()),
            "activeKey":(!active.is_empty()).then_some(active.as_str()),
            "actions":self.events.borrow().iter().filter(|(_, kind, _)| kind == "action").map(|(_, _, key)| key).collect::<Vec<_>>(),
        })
    }

    fn mark(&mut self, name: &str) -> f64 {
        let sample = self.sample();
        let at = sample["at"].as_f64().unwrap();
        self.marks.insert(name.into(), sample);
        at
    }

    async fn until(&mut self, label: &str, predicate: impl Fn(&Value) -> bool) {
        let start = Instant::now();
        loop {
            let sample = self.sample();
            let done = predicate(&sample);
            self.frames.push(sample);
            if done {
                return;
            }
            assert!(
                start.elapsed().as_millis() < 2500,
                "{label}: {:?}",
                self.frames.last()
            );
            wait(8).await;
        }
    }

    async fn settle(&mut self) {
        self.until("menu presentation settles", |sample| {
            if sample["open"] == true {
                sample["opacity"] == 1.
            } else {
                sample["panel"].is_null()
            }
        })
        .await;
    }
}

fn click(window: &Window, (x, y): (f32, f32)) {
    pointer_move(window, x, y);
    pointer(window, true, PointerEventButton::Left, x, y);
    pointer(window, false, PointerEventButton::Left, x, y);
}

async fn open(probe: &mut Probe<'_>, mode: MenuTriggerMode, prefix: &str) {
    let window = probe.ui.window();
    let button = if mode == MenuTriggerMode::ContextMenu {
        PointerEventButton::Right
    } else {
        PointerEventButton::Left
    };
    pointer_move(window, TRIGGER.0, TRIGGER.1);
    pointer(window, true, button, TRIGGER.0, TRIGGER.1);
    probe.mark(&format!("{prefix}-down"));
    if mode == MenuTriggerMode::LongPress {
        probe
            .until("long press opens", |sample| sample["open"] == true)
            .await;
    }
    pointer(window, false, button, TRIGGER.0, TRIGGER.1);
    probe.mark(&format!("{prefix}-up"));
    probe
        .until("pointer gesture opens", |sample| sample["open"] == true)
        .await;
}

async fn observe(
    ui: &ReopenFocusWindow,
    owners: &FocusOwners,
    events: &Events,
    mode: MenuTriggerMode,
    phase: &str,
    keys: &[Value],
) -> Value {
    ui.invoke_dismiss();
    let mut probe = Probe {
        ui,
        owners,
        events,
        start: Instant::now(),
        marks: Map::new(),
        frames: Vec::new(),
        panels: RefCell::new(Vec::new()),
    };
    probe.settle().await;
    ui.set_mode(mode);
    ui.set_focus_on_action(phase == "action");
    ui.invoke_focus_before();
    events.borrow_mut().clear();
    probe.start = Instant::now();
    probe.frames.clear();

    open(&mut probe, mode, "first").await;
    probe.settle().await;
    probe.mark("initial");
    let popup = ui.get_popup();
    let bravo = (popup.x + popup.width / 2., popup.y + 8. + 2.5 * 32.);
    if phase == "action" {
        click(ui.window(), bravo);
    } else {
        pointer_move(ui.window(), bravo.0, bravo.1);
        probe
            .until("pointer focuses Bravo", |sample| sample["focus"] == "Bravo")
            .await;
        key(ui.window(), Key::Return, None);
    }
    probe.mark("commit");
    if matches!(phase, "action" | "exit") {
        if phase == "exit" {
            ui.invoke_focus_after();
        }
        probe.mark("host-focus");
    } else {
        if phase == "exiting" {
            probe
                .until("partial painted exit", |sample| {
                    sample["exiting"] == true
                        && sample["opacity"]
                            .as_f64()
                            .is_some_and(|opacity| opacity < 1.)
                })
                .await;
        } else {
            probe.settle().await;
        }
        probe.mark("before-reopen");
        open(&mut probe, mode, "reopen").await;
        probe.settle().await;
        probe.mark("reopened");
        for input in keys {
            let name = input.as_str().unwrap();
            let bounds = ui.get_popup();
            let row = |index: f32| {
                (
                    bounds.x + bounds.width / 2.,
                    bounds.y + 8. + (index + 0.5) * 32.,
                )
            };
            match name {
                "Hover Alpha" => {
                    let (x, y) = row(0.);
                    pointer_move(ui.window(), x, y);
                }
                "Click Charlie" => click(ui.window(), row(3.)),
                _ => key(
                    ui.window(),
                    match name {
                        "ArrowDown" => Key::DownArrow,
                        "ArrowUp" => Key::UpArrow,
                        "Enter" => Key::Return,
                        "Escape" => Key::Escape,
                        "Tab" => Key::Tab,
                        "F2" => Key::F2,
                        _ => unreachable!("unrecognized fixture key"),
                    },
                    None,
                ),
            }
            wait(12).await;
            probe.mark(name);
        }
    }
    probe.settle().await;
    let settled = probe.mark("settled");
    probe
        .until("settled focus observation", |sample| {
            sample["at"].as_f64().unwrap() - settled >= 100.
        })
        .await;
    probe.mark("stable");
    let events: Vec<_> = events
        .borrow()
        .iter()
        .map(|(at, kind, key)| {
            json!({"type":kind, "key":key,
        "at":at.duration_since(probe.start).as_secs_f64() * 1000.})
        })
        .collect();
    json!({"frames":probe.frames,"marks":probe.marks,"events":events})
}

pub(crate) fn run(directory: PathBuf, frameless: bool) -> Result<(), PlatformError> {
    let app = ReopenFocusWindow::new()?;
    app.set_frameless(frameless);
    install_menu_logic(app.global::<MenuLogic>());
    let events = Rc::new(Events::default());
    let observed = events.clone();
    app.on_observed_action(move |key| {
        observed
            .borrow_mut()
            .push((Instant::now(), "action".into(), key.to_string()))
    });
    let host = events.clone();
    app.on_host_key(move |kind, key| {
        host.borrow_mut()
            .push((Instant::now(), kind.to_string(), key.to_string()))
    });
    let weak = app.as_weak();
    slint::spawn_local(async move {
        let app = weak.upgrade().unwrap();
        let owners = FocusOwners::measure(&app);
        let plan: Value = serde_json::from_str(include_str!("reopen-focus-cases.json")).unwrap();
        fs::create_dir_all(&directory).unwrap();
        let mut report =
            json!({"platform":std::env::consts::OS,"backend":"winit/software","reopenFocus":{}});
        for mode in plan["modes"].as_array().unwrap() {
            let name = mode.as_str().unwrap();
            let mode = match name {
                "press" => MenuTriggerMode::Press,
                "context" => MenuTriggerMode::ContextMenu,
                "long-press" => MenuTriggerMode::LongPress,
                _ => unreachable!("unrecognized trigger mode"),
            };
            for phase in plan["reopens"].as_array().unwrap() {
                let phase = phase.as_str().unwrap();
                for (label, keys) in plan["keys"].as_object().unwrap() {
                    report["reopenFocus"][name][phase][label] = observe(
                        &app,
                        &owners,
                        &events,
                        mode,
                        phase,
                        keys.as_array().unwrap(),
                    )
                    .await;
                }
            }
            for points in plan["host"].as_array().unwrap() {
                let phase = points.as_str().unwrap();
                report["reopenFocus"][name]["host"][phase] =
                    observe(&app, &owners, &events, mode, phase, &[]).await;
            }
            fs::write(
                directory.join("observed.json"),
                serde_json::to_vec_pretty(&report).unwrap(),
            )
            .unwrap();
            println!("{name}: menu reopen and host focus traces recorded");
        }
        slint::quit_event_loop().unwrap();
    })
    .unwrap();
    app.run()
}
