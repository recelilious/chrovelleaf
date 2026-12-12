// SPDX-License-Identifier: Apache-2.0
use crate::{
    install_menu_logic,
    menu_tab_cycle::menu_state,
    reopen_focus::FocusOwners,
    trigger_modes::{key, pointer, pointer_move, wait},
    MenuLogic, MenuTriggerMode, ReopenFocusWindow,
};
use serde_json::{json, Map, Value};
use slint::{
    platform::{Key, PointerEventButton, WindowEvent},
    ComponentHandle, PlatformError,
};
use std::{cell::RefCell, fs, path::PathBuf, rc::Rc, time::Instant};

#[path = "menu_child_release.rs"]
mod child_release;
pub(crate) use child_release::check_release_hits;
#[path = "menu_deep_drag.rs"]
mod deep_drag;
#[cfg(all(target_os = "windows", feature = "windows-capture-observer"))]
pub(crate) use deep_drag::{run_windows_capture, run_windows_capture_peer};
#[path = "menu_outside.rs"]
mod outside;

#[derive(Default)]
struct Callbacks {
    presses: Vec<String>,
    events: Vec<Value>,
    host: Vec<Value>,
    before_focus: Option<Value>,
    after_focus: Option<Value>,
}

struct Probe<'a> {
    view: &'a ReopenFocusWindow,
    owners: &'a FocusOwners,
    callbacks: &'a RefCell<Callbacks>,
    start: Instant,
    sequence: Option<&'static str>,
    states: Map<String, Value>,
    frames: Vec<Value>,
    keys: Vec<Value>,
}

impl Probe<'_> {
    // The Wayland client trace uses the same stderr stream. Compare line
    // order across the two sources without assuming a shared clock epoch.
    fn marker(&self, event: &str) {
        if let Some(sequence) = self.sequence {
            use std::io::Write;
            let line = format!("menu-startup {sequence} {event}\n");
            std::io::stderr().write_all(line.as_bytes()).unwrap();
        }
    }

    fn sample(&self) -> Value {
        let mut state = menu_state(self.view, self.owners);
        let callbacks = self.callbacks.borrow();
        state["ms"] = json!(self.start.elapsed().as_secs_f64() * 1000.);
        state["events"] = json!(callbacks.events);
        if !callbacks.presses.is_empty() {
            state["host"] = json!(callbacks.presses);
        }
        state["callbackBefore"] = json!(callbacks.before_focus);
        state["callbackFocus"] = json!(callbacks.after_focus);
        state
    }

    fn mark(&mut self, name: &str) {
        self.states.insert(name.into(), self.sample());
    }

    async fn until(&mut self, label: &str, done: impl Fn(&Value) -> bool) {
        let start = Instant::now();
        loop {
            let frame = self.sample();
            let matches = done(&frame);
            self.frames.push(frame);
            if matches {
                return;
            }
            assert!(
                start.elapsed().as_millis() < 2700,
                "{label}: {}",
                self.frames.last().unwrap()
            );
            wait(8).await;
        }
    }

    async fn open(&mut self, mode: &str) {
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
                self.until("hold opens", |state| state["open"] == true)
                    .await;
            }
            pointer(window, false, button, 234., 64.);
        }
        self.until("trigger opened", |state| state["open"] == true)
            .await;
    }

    fn escape(&mut self, down: bool, repeat: bool) {
        let mut sample = self.sample();
        sample["type"] = json!(if down { "keydown" } else { "keyup" });
        sample["repeat"] = json!(repeat);
        self.keys.push(sample);
        let text = Key::Escape.into();
        self.view.window().dispatch_event(if repeat {
            WindowEvent::KeyPressRepeated { text }
        } else if down {
            WindowEvent::KeyPressed { text }
        } else {
            WindowEvent::KeyReleased { text }
        });
    }
}

fn partial(state: &Value) -> bool {
    state["opacity"]
        .as_f64()
        .is_some_and(|value| value > 0. && value < 1.)
}

async fn run_path(mut p: Probe<'_>, mode: &str, path: &str) -> Value {
    let app = p.view;
    app.invoke_dismiss();
    p.until("previous exit settled", |state| state["painted"] == false)
        .await;
    app.set_reduced(path == "reduced");
    app.set_focus_on_close(path == "host-callback");
    app.set_shape(
        match path {
            "nested-repeat" => "nested",
            "empty" => "empty",
            _ => "row",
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
    p.marker("press");
    p.open(mode).await;
    if matches!(path, "entering" | "first-focused") {
        p.until("focus during entry", |state| {
            // Startup can block until entry is already complete. Record that
            // endpoint as such. The mapped comparison still requires partial entry.
            let visible = partial(state) || (path == "first-focused" && state["opacity"] == 1.);
            visible && matches!(state["focus"].as_str(), Some("menu" | "Alpha"))
        })
        .await;
    } else {
        p.until("entry settled", |state| state["opacity"] == 1.)
            .await;
        if path == "reduced" {
            p.until("instant popup receives focus", |state| {
                state["focus"] == "menu"
            })
            .await;
        }
        if path != "empty" && path != "reduced" {
            let label = if path == "nested-repeat" {
                "Branch"
            } else {
                "Bravo"
            };
            if mode == "keyboard" {
                key(app.window(), Key::DownArrow, None);
            } else {
                let bounds = app.get_popup();
                pointer_move(app.window(), bounds.x + bounds.width / 2., bounds.y + 88.);
            }
            p.until("row receives focus", |state| state["focus"] == label)
                .await;
            if path == "nested-repeat" {
                key(app.window(), Key::RightArrow, None);
                p.until("child receives focus", |state| {
                    state["focus"] == "Child first"
                })
                .await;
            }
        }
    }
    p.mark("ready");
    p.marker("escape");
    p.escape(true, false);
    if path == "nested-repeat" {
        p.until("parent branch receives focus", |state| {
            state["child"] == false && state["focus"] == "Branch"
        })
        .await;
    }
    p.mark("first");
    if path == "repeat" || path == "nested-repeat" {
        p.escape(true, true);
        p.mark("repeat");
    }
    p.escape(false, false);
    if path == "nested-repeat" && app.get_open() {
        p.escape(true, false);
        p.mark("second-press");
        p.escape(false, false);
    }
    if matches!(path, "host-exit" | "reopen" | "reopen-host" | "repeat") {
        p.until("partially visible exit", |state| {
            state["exiting"] == true && partial(state)
        })
        .await;
        p.mark("exit");
    }
    if matches!(path, "host-exit" | "reopen-host") {
        app.invoke_focus_after();
        p.mark("host");
    }
    if path.starts_with("reopen") {
        p.open(mode).await;
        p.until("reopened popup owns focus", |state| {
            state["focus"] == "menu"
        })
        .await;
        p.mark("reopened");
        p.escape(true, false);
        p.escape(false, false);
        p.mark("gated");
        if app.get_open() {
            key(app.window(), Key::Tab, None);
            p.mark("recovered");
            p.escape(true, false);
            p.mark("reclosed");
            p.escape(false, false);
        }
    }
    p.until("exit settled", |state| state["painted"] == false)
        .await;
    p.marker("hidden");
    wait(24).await;
    p.mark("settled");
    json!({"states":p.states, "frames":p.frames, "keys":p.keys, "hostEvents":p.callbacks.borrow().host})
}

pub(crate) fn run(
    directory: PathBuf,
    frameless: bool,
    startup: bool,
    outside: bool,
    releases: bool,
    deep: Option<bool>,
) -> Result<(), PlatformError> {
    let app = ReopenFocusWindow::new()?;
    app.set_frameless(frameless);
    install_menu_logic(app.global::<MenuLogic>());
    let weak = app.as_weak();
    slint::spawn_local(async move {
        let app = weak.upgrade().unwrap();
        let owners = Rc::new(FocusOwners::measure(&app));
        let callbacks = Rc::new(RefCell::new(Callbacks::default()));
        let actions = callbacks.clone();
        app.on_observed_action(move |key| {
            actions
                .borrow_mut()
                .events
                .push(json!(["action", key.as_str()]))
        });
        let selection = callbacks.clone();
        app.on_observed_selection(move |keys| {
            use slint::Model;
            selection.borrow_mut().events.push(json!([
                "select",
                keys.iter().map(|key| key.to_string()).collect::<Vec<_>>()
            ]));
        });
        let pressed = callbacks.clone();
        app.on_host_press(move |name| pressed.borrow_mut().presses.push(name.to_string()));
        let host = callbacks.clone();
        app.on_host_escape(move |kind, repeat| {
            host.borrow_mut().host.push(json!([kind.as_str(), repeat]))
        });
        let weak = app.as_weak();
        let focus = owners.clone();
        let events = callbacks.clone();
        app.on_observed_open(move |open| {
            events.borrow_mut().events.push(json!(["open", open]));
            let app = weak.upgrade().unwrap();
            if !open && app.get_focus_on_close() {
                let before = menu_state(&app, &focus)["focus"].clone();
                app.invoke_focus_after();
                let after = menu_state(&app, &focus)["focus"].clone();
                let mut events = events.borrow_mut();
                events.before_focus = Some(before);
                events.after_focus = Some(after);
            }
        });
        let plan: Value = serde_json::from_str(if releases {
            include_str!("menu-child-release-cases.json")
        } else if outside {
            include_str!("menu-outside-cases.json")
        } else {
            include_str!("menu-escape-focus-cases.json")
        })
        .unwrap();
        fs::create_dir_all(&directory).unwrap();
        let mut report =
            json!({"platform":std::env::consts::OS,"backend":"winit/software","escapeFocus":{}});
        let fresh_probe = |sequence| Probe {
            sequence,
            view: &app,
            owners: &owners,
            callbacks: &callbacks,
            start: Instant::now(),
            states: Map::new(),
            frames: Vec::new(),
            keys: Vec::new(),
        };
        if let Some(reduced) = deep {
            app.set_reduced(reduced);
            report["deepDragMotion"] = json!(if app.get_reduced() {
                "reduce"
            } else {
                "no-preference"
            });
            deep_drag::run(fresh_probe, &directory, &mut report).await;
            slint::quit_event_loop().unwrap();
            return;
        }
        if startup {
            report["frameless"] = json!(frameless);
            report["startupPress"] =
                run_path(fresh_probe(Some("startup")), "press", "first-focused").await;
            // The verifier requires an actual compositor frame callback
            // before the second press, independent of this settling delay.
            wait(1250).await;
            report["mappedPress"] =
                run_path(fresh_probe(Some("mapped")), "press", "entering").await;
            fs::write(
                directory.join("observed.json"),
                serde_json::to_vec_pretty(&report).unwrap(),
            )
            .unwrap();
            // Keep the renderer active after both measurements so the smoke
            // harness can verify a live frame even with lazy rendering.
            for _ in 0..30 {
                app.window().request_redraw();
                wait(50).await;
            }
            eprintln!("menu-startup complete");
            slint::quit_event_loop().unwrap();
            return;
        }
        // Preserve the first press separately. Initial window configuration
        // can occupy the event loop for longer than the entire reversal.
        if !outside && !releases {
            report["startupPress"] = run_path(fresh_probe(None), "press", "first-focused").await;
        }
        for mode in plan["modes"].as_array().unwrap() {
            let mut paths = plan["paths"].as_array().unwrap().clone();
            if let Some(extra) = plan["extra"][mode.as_str().unwrap()].as_array() {
                paths.extend(extra.iter().cloned());
            }
            if releases && mode == "press" {
                paths.extend(plan["timed"].as_array().unwrap().iter().cloned());
                paths.extend([
                    json!("keep-child"),
                    json!("multiple-parent"),
                    json!("transfer-parent"),
                ]);
            }
            for path in paths {
                let path = path.as_str().unwrap();
                let mode = mode.as_str().unwrap();
                if releases {
                    report["childRelease"][mode][path] =
                        child_release::run(fresh_probe(None), mode, path).await;
                } else if outside {
                    report["outside"][mode][path] =
                        outside::run(fresh_probe(None), mode, path).await;
                } else {
                    report["escapeFocus"][mode][path] =
                        run_path(fresh_probe(None), mode, path).await;
                }
                fs::write(
                    directory.join("observed.json"),
                    serde_json::to_vec_pretty(&report).unwrap(),
                )
                .unwrap();
                println!("{mode} {path}: menu focus trace recorded");
            }
        }
        slint::quit_event_loop().unwrap();
    })
    .expect("spawn Escape focus probe");
    app.run()
}
