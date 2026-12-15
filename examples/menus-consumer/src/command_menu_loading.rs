// SPDX-License-Identifier: Apache-2.0
use crate::{
    install_menu_logic,
    trigger_modes::{capture, key, pointer, wait},
    CommandMenuLoadingWindow, ControlSize, MenuLoadingState, MenuLogic, MenuRow,
};
use i_slint_core::{
    accessibility::AccessibleStringProperty as Ax,
    item_tree::{visit_items, ItemRc, ItemVisitorResult, ParentItemTraversalMode, TraversalOrder},
    items::{AccessibleRole, ComplexText, Flickable},
    lengths::LogicalLength,
    window::WindowInner,
};
use serde_json::{json, Map, Value};
use slint::{
    platform::{Key, PointerEventButton, WindowEvent},
    ComponentHandle, LogicalPosition, Model, ModelRc, PlatformError, VecModel, Window,
};
use std::{
    cell::RefCell,
    fs,
    path::{Path, PathBuf},
    rc::Rc,
    time::Instant,
};

#[path = "command_menu_loading_motion.rs"]
pub(crate) mod motion;

type Trace = Rc<RefCell<Vec<Value>>>;

fn row(key: &str, label: &str) -> MenuRow {
    MenuRow {
        key: key.into(),
        label: label.into(),
        enabled: key != "disabled",
        ..Default::default()
    }
}

fn short_rows() -> Vec<MenuRow> {
    vec![
        row("a", "Alpha"),
        row("disabled", "Disabled"),
        row("b", "Beta"),
    ]
}

fn long_rows() -> Vec<MenuRow> {
    let mut rows = short_rows();
    rows.extend((0..77).map(|index| row(&format!("r{index}"), &format!("Row {index}"))));
    rows
}

fn bounds(item: &ItemRc) -> Value {
    let geometry = item.geometry();
    let position = item.map_to_window(geometry.origin);
    json!({"x":position.x, "y":position.y, "width":geometry.size.width, "height":geometry.size.height})
}

fn name(item: &ItemRc) -> String {
    item.accessible_string_property(Ax::Label)
        .unwrap_or_default()
        .to_string()
}

fn focus(window: &Window) -> String {
    let mut current = WindowInner::from_pub(window).focus_item.borrow().upgrade();
    while let Some(item) = current {
        match item.accessible_role() {
            AccessibleRole::List => return "menu".into(),
            AccessibleRole::Button => return name(&item),
            _ => current = item.parent_item(ParentItemTraversalMode::StopAtPopups),
        }
    }
    "window".into()
}

fn visit(window: &Window, mut inspect: impl FnMut(ItemRc, bool)) {
    visit_items(
        &WindowInner::from_pub(window).component(),
        TraversalOrder::BackToFront,
        |tree, _, index, &in_menu| {
            let item = ItemRc::new(tree.clone(), index);
            if !item.is_visible() {
                return ItemVisitorResult::SkipChildren;
            }
            let is_menu = item.accessible_role() == AccessibleRole::List
                && matches!(name(&item).as_str(), "Actions" | "Commands");
            inspect(item, in_menu || is_menu);
            ItemVisitorResult::Continue(in_menu || is_menu)
        },
        false,
    );
}

fn snapshot(ui: &CommandMenuLoadingWindow, trace: &Trace) -> Value {
    let mut menu = Value::Null;
    let mut viewport = Value::Null;
    let mut rows = vec![];
    let mut progress = vec![];
    let mut statuses = vec![];
    visit(ui.window(), |item, in_menu| {
        if !in_menu {
            return;
        }
        match item.accessible_role() {
            AccessibleRole::List => menu = bounds(&item),
            AccessibleRole::ListItem => rows.push(json!({
                "name":name(&item), "bounds":bounds(&item),
                "disabled":item.accessible_string_property(Ax::Enabled).as_deref() == Some("false"),
            })),
            AccessibleRole::ProgressIndicator => {
                progress.push(json!({"name":name(&item), "bounds":bounds(&item)}))
            }
            _ => {}
        }
        if let Some(text) = item.downcast::<ComplexText>() {
            let text = ComplexText::FIELD_OFFSETS
                .text()
                .apply_pin(text.as_pin_ref())
                .get();
            if [
                ui.get_empty_label(),
                ui.get_loading_label(),
                ui.get_more_label(),
            ]
            .contains(&text)
            {
                statuses.push(text.to_string());
            }
        }
        if let Some(flickable) = item.downcast::<Flickable>() {
            let flickable = flickable.as_pin_ref();
            viewport = json!({
                "bounds":bounds(&item), "height":item.geometry().size.height,
                "offset":-Flickable::FIELD_OFFSETS.content_y().apply_pin(flickable).get().get(),
                "content":Flickable::FIELD_OFFSETS.content_height().apply_pin(flickable).get().get(),
            });
        }
    });
    json!({"focus":focus(ui.window()), "active":ui.get_active_key().as_str(),
        "open":ui.get_popup_open(), "bounds":menu, "viewport":viewport, "rows":rows,
        "progress":progress, "status":statuses, "events": &*trace.borrow()})
}

struct Probe<'a> {
    ui: &'a CommandMenuLoadingWindow,
    output: &'a Path,
    trace: Trace,
    rows: Rc<VecModel<MenuRow>>,
    clock: Instant,
}

impl<'a> Probe<'a> {
    fn new(ui: &'a CommandMenuLoadingWindow, output: &'a Path) -> Self {
        let trace = Rc::new(RefCell::new(Vec::new()));
        let clock = Instant::now();
        let record = |event: &'static str| {
            let trace = trace.clone();
            move |value: Value| {
                trace.borrow_mut().push(json!({
                    "type":event, "value":value, "at":clock.elapsed().as_secs_f64() * 1000.
                }))
            }
        };
        let opened = record("open");
        ui.on_opened(move |open| opened(json!(open)));
        let action = record("action");
        ui.on_action(move |key| action(json!(key.as_str())));
        let intent = record("intent");
        let weak = ui.as_weak();
        ui.on_load_more(move || intent(json!(phase_name(weak.unwrap().get_phase()))));
        let rows = Rc::new(VecModel::default());
        ui.set_rows(ModelRc::from(rows.clone()));
        Self {
            ui,
            output,
            trace,
            rows,
            clock,
        }
    }

    fn patch(&self, phase: MenuLoadingState, rows: Vec<MenuRow>, paging: bool) {
        self.ui.set_paging(paging);
        self.ui.set_phase(phase);
        self.rows.set_vec(rows);
        self.trace.borrow_mut().push(json!({
            "type":"patch", "value":phase_name(phase), "at":self.clock.elapsed().as_secs_f64() * 1000.
        }));
    }

    async fn observe(&self) -> Value {
        wait(43).await;
        snapshot(self.ui, &self.trace)
    }

    async fn open(&self) {
        self.ui.invoke_focus_start();
        key(
            self.ui.window(),
            if self.ui.get_standalone() {
                Key::Tab
            } else {
                Key::DownArrow
            },
            None,
        );
        wait(130).await;
    }

    async fn settled_close(&self) {
        if self.ui.get_standalone() {
            return;
        }
        let start = Instant::now();
        loop {
            let state = snapshot(self.ui, &self.trace);
            if state["open"] == false && state["bounds"].is_null() && state["focus"] == "Actions" {
                return;
            }
            assert!(start.elapsed().as_secs() < 3, "close: {state}");
            wait(9).await;
        }
    }

    async fn close(&self) {
        if self.ui.get_popup_open() {
            key(self.ui.window(), Key::Escape, None);
            self.settled_close().await;
        }
    }

    async fn save(
        &self,
        states: &mut Map<String, Value>,
        stage: &str,
        provider_stage: Option<&str>,
    ) {
        let sample = self.observe().await;
        if let Some(provider_stage) = provider_stage {
            let path = self.output.join("ax-stage");
            fs::write(&path, provider_stage).unwrap();
            let start = Instant::now();
            while !self.output.join(format!("{provider_stage}.ack")).is_file() {
                assert!(
                    start.elapsed().as_secs() < 10,
                    "provider stage {provider_stage}: {sample}"
                );
                wait(29).await;
            }
            fs::remove_file(path).unwrap();
        }
        states.insert(stage.into(), sample);
    }

    fn press(&self, state: &Value, label: &str) {
        let item = state["rows"]
            .as_array()
            .unwrap()
            .iter()
            .find(|item| item["name"] == label)
            .expect(label);
        let bounds = &item["bounds"];
        let mid = |axis: &str, extent: &str| {
            (number(&bounds[axis]) + number(&bounds[extent]) / 2.) as f32
        };
        let x = mid("x", "width");
        let y = mid("y", "height");
        for down in [true, false] {
            pointer(self.ui.window(), down, PointerEventButton::Left, x, y);
        }
    }

    fn scroll_to(&self, offset: f32) {
        visit(self.ui.window(), |item, in_menu| {
            if in_menu {
                if let Some(flickable) = item.downcast::<Flickable>() {
                    let pin = flickable.as_pin_ref();
                    Flickable::FIELD_OFFSETS
                        .content_y()
                        .apply_pin(pin)
                        .set(LogicalLength::new(-offset));
                }
            }
        });
    }
}

fn number(value: &Value) -> f64 {
    value.as_f64().expect("numeric measurement")
}

fn motion_pixels(
    window: &Window,
    area: &Value,
    before: &[u8],
    after: &[u8],
    width: usize,
) -> Value {
    let scale = f64::from(window.scale_factor());
    let coordinate = |part: &str| number(&area[part]) * scale;
    let x = coordinate("x").ceil() as usize;
    let y = coordinate("y").ceil() as usize;
    let w = coordinate("width").floor() as usize - 1;
    let h = coordinate("height").floor() as usize - 1;
    let mut changed = 0;
    let mut ink = 0;
    let corner = (y * width + x) * 4;
    for row in y..y + h {
        for col in x..x + w {
            let offset = (row * width + col) * 4;
            changed += usize::from(before[offset..offset + 4] != after[offset..offset + 4]);
            ink += usize::from(before[offset..offset + 4] != before[corner..corner + 4]);
        }
    }
    json!({"inkPixels":ink,"changedPixels":changed})
}

fn phase_name(phase: MenuLoadingState) -> &'static str {
    match phase {
        MenuLoadingState::Loading => "loading",
        MenuLoadingState::LoadingMore => "loadingMore",
        MenuLoadingState::Error => "error",
        _ => "idle",
    }
}

async fn short_trace(probe: &Probe<'_>, provider: bool) -> Value {
    use MenuLoadingState::{Error, Idle, Loading, LoadingMore};
    let ui = probe.ui;
    let window = ui.window();
    let mut trace = Map::new();
    let host = if ui.get_standalone() {
        "standalone"
    } else {
        "trigger"
    };
    let density = if ui.get_coarse() { "coarse" } else { "fine" };
    probe.patch(Loading, vec![], false);
    probe.open().await;
    probe
        .save(
            &mut trace,
            "initial",
            (provider).then_some(format!("{host}-{density}-initial").as_str()),
        )
        .await;
    if !provider {
        capture(
            window,
            probe.output,
            &format!("{host}-{density}"),
            "initial",
        );
    }
    key(window, Key::Return, None);
    probe.save(&mut trace, "initialEnter", None).await;
    probe.patch(Loading, short_rows(), false);
    probe.save(&mut trace, "refresh", None).await;
    if ui.get_standalone() {
        key(window, Key::DownArrow, None);
    }
    probe.patch(Idle, short_rows(), true);
    probe.save(&mut trace, "idle", None).await;
    probe.patch(LoadingMore, short_rows(), true);
    probe
        .save(
            &mut trace,
            "pending",
            (provider).then_some(format!("{host}-{density}-pending").as_str()),
        )
        .await;
    if !provider {
        capture(
            window,
            probe.output,
            &format!("{host}-{density}"),
            "pending",
        );
        let before = window.take_snapshot().unwrap();
        wait(117).await;
        capture(
            window,
            probe.output,
            &format!("{host}-{density}"),
            "pending-later",
        );
        let after = window.take_snapshot().unwrap();
        if let Some(area) = trace["pending"]["progress"]
            .get(0)
            .map(|node| &node["bounds"])
        {
            let motion = motion_pixels(
                window,
                area,
                before.as_bytes(),
                after.as_bytes(),
                before.width() as usize,
            );
            trace.get_mut("pending").unwrap()["motion"] = motion;
        }
    }
    probe.patch(Error, short_rows(), true);
    probe
        .save(
            &mut trace,
            "error",
            (provider).then_some(format!("{host}-{density}-error").as_str()),
        )
        .await;
    probe.patch(LoadingMore, short_rows(), false);
    probe.save(&mut trace, "retry", None).await;
    let mut appended = short_rows();
    appended.push(row("g", "Gamma"));
    probe.patch(Idle, appended, false);
    probe.save(&mut trace, "append", None).await;
    key(window, Key::DownArrow, None);
    probe.save(&mut trace, "next", None).await;
    key(window, Key::Return, None);
    probe.settled_close().await;
    probe.save(&mut trace, "keyboard", None).await;
    if !ui.get_standalone() {
        probe.open().await;
    }
    probe.press(&snapshot(ui, &probe.trace), "Disabled");
    probe.save(&mut trace, "disabled", None).await;
    probe.press(&snapshot(ui, &probe.trace), "Gamma");
    probe.settled_close().await;
    probe.save(&mut trace, "pointer", None).await;
    if !ui.get_standalone() {
        probe.open().await;
    }
    probe.patch(Idle, vec![], false);
    probe
        .save(
            &mut trace,
            "empty",
            (provider).then_some(format!("{host}-{density}-empty").as_str()),
        )
        .await;
    probe.close().await;
    Value::Object(trace)
}

fn intents(state: &Value) -> usize {
    state["events"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|event| event["type"] == "intent")
        .count()
}

async fn scroll_trace(probe: &Probe<'_>) -> Value {
    use MenuLoadingState::{Idle, LoadingMore};
    let mut trace = Map::new();
    probe.patch(Idle, long_rows(), true);
    probe.open().await;
    let top = probe.observe().await;
    let viewport = &top["viewport"];
    let height = number(&viewport["height"]);
    let bottom = number(&viewport["content"]) - height;
    trace.insert("top".into(), top.clone());
    probe
        .ui
        .window()
        .dispatch_event(WindowEvent::PointerScrolled {
            position: LogicalPosition::new(26., number(&viewport["bounds"]["y"]) as f32 + 25.),
            delta_x: 0.,
            delta_y: -90.,
        });
    probe.save(&mut trace, "wheel", None).await;
    probe.ui.window().dispatch_event(WindowEvent::PointerExited);
    key(probe.ui.window(), Key::Home, None);
    for index in 0..=40 {
        probe.scroll_to((bottom - 400. + f64::from(index) * 10.) as f32);
        let sample = probe.observe().await;
        if intents(&sample) > 0 {
            trace.insert("threshold".into(), sample);
            break;
        }
        trace.insert("beforeThreshold".into(), sample);
    }
    probe.scroll_to(0.);
    probe.save(&mut trace, "outside", None).await;
    probe.scroll_to(bottom as f32);
    probe.save(&mut trace, "reentry", None).await;
    probe.patch(LoadingMore, long_rows(), false);
    probe.save(&mut trace, "pending", None).await;
    let pending_view = &trace["pending"]["viewport"];
    let first = number(&pending_view["offset"]);
    let last = number(&pending_view["content"]) - number(&pending_view["height"]);
    probe.scroll_to(last as f32);
    probe.save(&mut trace, "pendingVisible", None).await;
    probe.scroll_to(first as f32);
    probe.rows.push(row("z", "Last command"));
    probe.ui.set_phase(Idle);
    probe.save(&mut trace, "appended", None).await;
    key(probe.ui.window(), Key::End, None);
    probe.save(&mut trace, "end", None).await;
    probe.close().await;
    Value::Object(trace)
}

async fn geometry_trace(probe: &Probe<'_>) -> Value {
    use MenuLoadingState::{Error, Idle, Loading, LoadingMore};
    let mut trace = Map::new();
    probe.patch(Loading, vec![], true);
    probe.open().await;
    probe.save(&mut trace, "initial", None).await;
    probe.patch(LoadingMore, short_rows(), true);
    probe.save(&mut trace, "pending", None).await;
    probe.patch(Error, short_rows(), true);
    probe.save(&mut trace, "error", None).await;
    probe.patch(Idle, short_rows(), true);
    probe.save(&mut trace, "idle", None).await;
    key(probe.ui.window(), Key::End, None);
    probe.save(&mut trace, "beforeReplacement", None).await;
    probe.rows.set_row_data(2, row("g", "Gamma"));
    probe.save(&mut trace, "replaced", None).await;
    probe.close().await;
    Value::Object(trace)
}

async fn visibility_trace(probe: &Probe<'_>) -> Value {
    use MenuLoadingState::Idle;
    let mut trace = Map::new();
    probe.patch(Idle, short_rows(), true);
    probe.ui.set_presented(false);
    if !probe.ui.get_standalone() {
        probe.ui.invoke_open_hidden();
    }
    probe.save(&mut trace, "hidden", None).await;
    probe.ui.set_presented(true);
    probe.save(&mut trace, "visible", None).await;
    probe.ui.set_enabled(false);
    probe.ui.set_generation(1);
    probe.save(&mut trace, "disabled", None).await;
    probe.ui.set_enabled(true);
    if !probe.ui.get_standalone() {
        probe.open().await;
    }
    probe.save(&mut trace, "enabled", None).await;
    probe.ui.set_generation(2);
    probe.save(&mut trace, "generation", None).await;
    probe.close().await;
    Value::Object(trace)
}

pub fn run(output: PathBuf, frameless: bool, provider: bool) -> Result<(), PlatformError> {
    fs::create_dir_all(&output).unwrap();
    slint::spawn_local(async move {
        let mut report = Map::new();
        for (host, standalone) in [("standalone", true), ("trigger", false)] {
            let ui = CommandMenuLoadingWindow::new().unwrap();
            install_menu_logic(ui.global::<MenuLogic>());
            ui.set_frameless(frameless);
            ui.set_standalone(standalone);
            ui.show().unwrap();
            wait(110).await;
            let mut profiles = Map::new();
            for (profile, coarse) in [("fine", false), ("coarseFrench", true)] {
                ui.set_coarse(coarse);
                ui.set_reduced_motion(coarse);
                ui.invoke_set_loading_stationary(coarse);
                let probe = Probe::new(&ui, &output);
                profiles.insert(profile.into(), short_trace(&probe, provider).await);
            }
            if !provider {
                let mut geometry = Map::new();
                for (size, code) in [
                    (ControlSize::S, "S"),
                    (ControlSize::M, "M"),
                    (ControlSize::L, "L"),
                    (ControlSize::Xl, "XL"),
                ] {
                    ui.set_menu_size(size);
                    for (coarse, density) in [(false, "fine"), (true, "coarse")] {
                        ui.set_coarse(coarse);
                        ui.set_reduced_motion(coarse);
                        let probe = Probe::new(&ui, &output);
                        geometry.insert(format!("{code}-{density}"), geometry_trace(&probe).await);
                    }
                }
                profiles.insert("geometry".into(), Value::Object(geometry));
                ui.set_menu_size(ControlSize::M);
                ui.set_coarse(false);
                ui.set_reduced_motion(true);
                ui.set_viewport_height(if standalone { 250. } else { 362. });
                let probe = Probe::new(&ui, &output);
                profiles.insert("scroll".into(), scroll_trace(&probe).await);
                let probe = Probe::new(&ui, &output);
                profiles.insert("visibility".into(), visibility_trace(&probe).await);
            }
            report.insert(host.into(), Value::Object(profiles));
            ui.hide().unwrap();
        }
        let result = json!({"backend":"winit/software","platform":std::env::consts::OS,
            "pointer":"slint-directed", "profiles":report});
        fs::write(
            output.join("observed.json"),
            serde_json::to_vec_pretty(&result).unwrap(),
        )
        .unwrap();
        slint::quit_event_loop().unwrap();
    })
    .expect("schedule command menu loading comparison");
    slint::run_event_loop_until_quit()
}
