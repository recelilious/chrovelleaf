// SPDX-License-Identifier: Apache-2.0
use crate::{
    install_menu_logic,
    menu_motion_routing::ancestor_opacity,
    reopen_focus::FocusOwners,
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
    platform::{Key, PointerEventButton, WindowEvent},
    ComponentHandle, PlatformError, Window,
};
use std::{cell::RefCell, fs, path::PathBuf, rc::Rc, time::Instant};

#[derive(Default)]
struct Trace {
    actions: Vec<String>,
    host_tabs: Vec<(String, bool, bool)>,
}

struct Probe<'a> {
    view: &'a ReopenFocusWindow,
    owners: &'a FocusOwners,
    trace: &'a RefCell<Trace>,
}

pub(crate) fn menu_state(view: &ReopenFocusWindow, owners: &FocusOwners) -> Value {
    let inner = WindowInner::from_pub(view.window());
    let focus = inner.focus_item.borrow().upgrade();
    let mut opacity = None;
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
                return ItemVisitorResult::Abort;
            }
            ItemVisitorResult::Continue(())
        },
        (),
    );
    let open = view.get_open();
    let active = view.get_active_key();
    let focus = owners.name(focus.as_ref());
    json!({"open":open, "painted":opacity.is_some(), "opacity":opacity.unwrap_or(0.),
            "exiting":!open && opacity.is_some_and(|opacity| opacity > 0.), "child":view.get_child_open(),
            "focus":if focus == "Branch menu" {"child-menu".into()} else {focus},
            "activeKey":(!active.is_empty()).then_some(active.as_str())})
}

impl Probe<'_> {
    fn read(&self) -> Value {
        let mut state = menu_state(self.view, self.owners);
        state["actions"] = json!(self.trace.borrow().actions);
        state
    }

    async fn mark(&self, states: &mut Map<String, Value>, name: &str) {
        wait(12).await;
        states.insert(name.into(), self.read());
    }

    async fn until(&self, label: &str, matches: impl Fn(&Value) -> bool) {
        let start = Instant::now();
        loop {
            let current = self.read();
            if matches(&current) {
                return;
            }
            assert!(start.elapsed().as_millis() < 2500, "{label}: {current}");
            wait(8).await;
        }
    }

    async fn open(&self, mode: &str) {
        let window = self.view.window();
        if mode == "keyboard" {
            self.view.invoke_focus_trigger();
            key(window, Key::DownArrow, None);
        } else {
            let button = if mode == "context" {
                PointerEventButton::Right
            } else {
                PointerEventButton::Left
            };
            pointer_move(window, 234., 64.);
            pointer(window, true, button, 234., 64.);
            if mode == "long-press" {
                self.until("hold opens", |sample| sample["open"] == true)
                    .await;
            }
            pointer(window, false, button, 234., 64.);
        }
        self.until("trigger opened", |sample| sample["open"] == true)
            .await;
    }
}

fn tab(window: &Window, reverse: bool, repeat: bool) {
    if reverse {
        window.dispatch_event(WindowEvent::KeyPressed {
            text: Key::Shift.into(),
        });
    }
    window.dispatch_event(WindowEvent::KeyPressed {
        text: Key::Tab.into(),
    });
    if repeat {
        window.dispatch_event(WindowEvent::KeyPressRepeated {
            text: Key::Tab.into(),
        });
    }
    window.dispatch_event(WindowEvent::KeyReleased {
        text: Key::Tab.into(),
    });
    if reverse {
        window.dispatch_event(WindowEvent::KeyReleased {
            text: Key::Shift.into(),
        });
    }
}

async fn run_path(probe: &Probe<'_>, mode: &str, path: &str) -> Value {
    let app = probe.view;
    app.invoke_dismiss();
    probe
        .until("previous menu finished", |sample| {
            sample["painted"] == false
        })
        .await;
    app.set_shape(path.into());
    app.set_mode(match mode {
        "context" => MenuTriggerMode::ContextMenu,
        "long-press" => MenuTriggerMode::LongPress,
        _ => MenuTriggerMode::Press,
    });
    app.invoke_focus_before();
    *probe.trace.borrow_mut() = Trace::default();
    probe.open(mode).await;
    probe
        .until("fresh menu fully painted", |sample| sample["opacity"] == 1.)
        .await;
    let window = app.window();
    let mut states = Map::new();
    probe.mark(&mut states, "open").await;
    if matches!(path, "row" | "nested" | "host" | "forward" | "reverse") {
        if mode == "keyboard" {
            key(window, Key::DownArrow, None);
        } else {
            let bounds = app.get_popup();
            pointer_move(
                window,
                bounds.x + bounds.width / 2.,
                bounds.y + 8. + 2.5 * 32.,
            );
        }
        let label = if path == "nested" { "Branch" } else { "Bravo" };
        probe
            .until("row focus", |sample| sample["focus"] == label)
            .await;
        probe.mark(&mut states, "row").await;
    }
    if path == "nested" {
        key(window, Key::RightArrow, None);
        probe
            .until("child focus", |sample| {
                sample["child"] == true && sample["focus"] == "Child first"
            })
            .await;
        probe.mark(&mut states, "child").await;
    } else if matches!(path, "forward" | "reverse" | "host") {
        key(window, Key::Return, None);
        probe
            .until("partly painted exit", |sample| {
                sample["exiting"] == true && sample["opacity"].as_f64().unwrap() < 1.
            })
            .await;
        states.insert("exit".into(), probe.read());
        if path == "host" {
            app.invoke_focus_after();
        } else {
            probe.open(mode).await;
        }
        probe.mark(&mut states, "ready").await;
    }

    if path == "host" {
        probe
            .until("host focus outlives exit", |sample| {
                sample["painted"] == false
            })
            .await;
        probe.mark(&mut states, "settled-host").await;
        tab(window, true, false);
        probe.mark(&mut states, "reverse").await;
    } else if matches!(path, "forward" | "reverse") {
        tab(window, path == "reverse", true);
        probe.mark(&mut states, "recovery").await;
        key(window, Key::DownArrow, None);
        probe.mark(&mut states, "navigation").await;
    } else {
        for (name, reverse, repeat) in [
            ("forward", false, false),
            ("reverse", true, false),
            ("repeat-forward", false, true),
            ("repeat-reverse", true, true),
        ] {
            tab(window, reverse, repeat);
            probe.mark(&mut states, name).await;
        }
    }
    key(window, Key::Escape, None);
    probe.mark(&mut states, "escape").await;
    if path == "nested" {
        key(window, Key::Escape, None);
        probe.mark(&mut states, "root-escape").await;
    }
    if !app.get_open() {
        probe
            .until("panel dismissed", |sample| sample["painted"] == false)
            .await;
    }
    probe.mark(&mut states, "settled").await;
    json!({"states":states,"hostEvents":probe.trace.borrow().host_tabs})
}

pub(crate) fn run(directory: PathBuf, frameless: bool) -> Result<(), PlatformError> {
    let app = ReopenFocusWindow::new()?;
    app.set_frameless(frameless);
    install_menu_logic(app.global::<MenuLogic>());
    let trace = Rc::new(RefCell::new(Trace::default()));
    let actions = trace.clone();
    app.on_observed_action(move |key| actions.borrow_mut().actions.push(key.to_string()));
    let host = trace.clone();
    app.on_host_tab(move |kind, reverse, repeat| {
        host.borrow_mut()
            .host_tabs
            .push((kind.to_string(), reverse, repeat))
    });
    let weak = app.as_weak();
    slint::spawn_local(async move {
        let app = weak.upgrade().unwrap();
        let owners = FocusOwners::measure(&app);
        let probe = Probe {
            view: &app,
            owners: &owners,
            trace: &trace,
        };
        let plan: Value = serde_json::from_str(include_str!("menu-tab-cycle-cases.json")).unwrap();
        fs::create_dir_all(&directory).unwrap();
        let mut report =
            json!({"platform":std::env::consts::OS,"backend":"winit/software","tabCycle":{}});
        for mode in plan["modes"].as_array().unwrap() {
            let mut paths = plan["paths"].as_array().unwrap().clone();
            if plan["interruptedModes"].as_array().unwrap().contains(mode) {
                paths.extend(plan["interruptedPaths"].as_array().unwrap().clone());
            }
            let mode = mode.as_str().unwrap();
            for path in &paths {
                let path = path.as_str().unwrap();
                report["tabCycle"][mode][path] = run_path(&probe, mode, path).await;
            }
            fs::write(
                directory.join("observed.json"),
                serde_json::to_vec_pretty(&report).unwrap(),
            )
            .unwrap();
            println!("{mode}: command menu Tab traces recorded");
        }
        slint::quit_event_loop().unwrap();
    })
    .unwrap();
    app.run()
}
