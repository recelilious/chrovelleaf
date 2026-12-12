// SPDX-License-Identifier: Apache-2.0
use crate::{
    install_menu_logic,
    trigger_modes::{capture, key, pointer, pointer_move, wait},
    MenuLoadingState, MenuLogic, MenuRow, PickerPagingWindow,
};
use i_slint_core::{
    accessibility::AccessibleStringProperty,
    item_tree::{visit_items, ItemRc, ItemVisitorResult, TraversalOrder},
    items::{AccessibleRole, Flickable},
    window::WindowInner,
};
use serde_json::{json, Map, Value};
use slint::{
    platform::{Key, PointerEventButton, WindowEvent},
    ComponentHandle, LogicalPosition, ModelRc, PlatformError, VecModel,
};
use std::{
    cell::{Cell, RefCell},
    collections::BTreeMap,
    fs,
    path::{Path, PathBuf},
    rc::Rc,
    time::{Duration, Instant},
};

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
        row("b", "Beta"),
        row("disabled", "Disabled"),
        row("c", "Charlie"),
    ]
}

fn long_rows() -> Vec<MenuRow> {
    let mut rows = short_rows();
    rows.extend((0..76).map(|index| row(&format!("long-{index}"), &format!("Row {index}"))));
    rows
}

#[derive(Default)]
struct Host {
    generation: Cell<i32>,
    cursor: Cell<Option<&'static str>>,
    pending: RefCell<BTreeMap<&'static str, i32>>,
    events: RefCell<Vec<(&'static str, &'static str)>>,
    actions: RefCell<Vec<String>>,
    selections: RefCell<Vec<String>>,
}

impl Host {
    fn load(&self, ui: &PickerPagingWindow, id: &'static str, state: MenuLoadingState) {
        let generation = self.generation.get() + 1;
        self.generation.set(generation);
        assert!(
            self.pending.borrow_mut().insert(id, generation).is_none(),
            "{id}"
        );
        self.events.borrow_mut().push(("fetch", id));
        ui.set_load_state(state);
    }

    fn complete(
        &self,
        ui: &PickerPagingWindow,
        rows: &VecModel<MenuRow>,
        id: &'static str,
        response: Vec<MenuRow>,
        next: Option<&'static str>,
    ) {
        let generation = self.pending.borrow_mut().remove(id).expect(id);
        if generation != self.generation.get() {
            self.events.borrow_mut().push(("discard", id));
            return;
        }
        self.events.borrow_mut().push(("complete", id));
        if ui.get_load_state() == MenuLoadingState::LoadingMore {
            for item in response {
                rows.push(item);
            }
        } else {
            rows.set_vec(response);
        }
        self.cursor.set(next);
        ui.set_load_generation(generation);
        ui.set_has_more(next.is_some());
        ui.set_load_state(MenuLoadingState::Idle);
    }

    fn fetches(&self) -> Vec<&'static str> {
        self.events
            .borrow()
            .iter()
            .filter_map(|&(kind, id)| (kind == "fetch").then_some(id))
            .collect()
    }
}

async fn until(stage: &str, ready: impl Fn() -> bool) {
    let start = Instant::now();
    while !ready() {
        assert!(
            start.elapsed() < Duration::from_secs(8),
            "{stage} timed out"
        );
        wait(10).await;
    }
}

fn sample(ui: &PickerPagingWindow) -> Value {
    let mut viewport = None;
    let mut progress = Vec::new();
    let mut visible_options = Vec::new();
    let tree = WindowInner::from_pub(ui.window()).component();
    visit_items(
        &tree,
        TraversalOrder::BackToFront,
        |tree, _, index, &inside_list| {
            let item = ItemRc::new(tree.clone(), index);
            let role = item.accessible_role();
            let label = item.accessible_string_property(AccessibleStringProperty::Label);
            let enters_list =
                role == AccessibleRole::List && label.as_deref() == Some("Destination");
            if enters_list
                && item
                    .accessible_string_property(AccessibleStringProperty::Enabled)
                    .as_deref()
                    == Some("false")
            {
                return ItemVisitorResult::SkipChildren;
            }
            if inside_list {
                if let Some(flickable) = item.downcast::<Flickable>() {
                    let flickable = flickable.as_pin_ref();
                    viewport = Some(json!({
                        "height": item.geometry().size.height,
                        "scrollHeight": Flickable::FIELD_OFFSETS.content_height().apply_pin(flickable).get().get(),
                        "offset": -Flickable::FIELD_OFFSETS.content_y().apply_pin(flickable).get().get(),
                    }));
                }
                if role == AccessibleRole::ListItem && item.is_visible() {
                    visible_options.push(label.as_deref().unwrap_or_default().to_string());
                }
            }
            if role == AccessibleRole::ProgressIndicator && item.is_visible() {
                let g = item.geometry();
                let origin = item.map_to_window(g.origin);
                progress.push(json!({
                    "name": label.as_deref().unwrap_or_default().to_string(), "insideList": inside_list,
                    "bounds": [origin.x, origin.y, g.size.width, g.size.height],
                }));
            }
            ItemVisitorResult::Continue(inside_list || enters_list)
        },
        false,
    );
    json!({
        "expanded": ui.get_expanded(), "selected": ui.get_selected_key().as_str(),
        "active": ui.get_focus_key().as_str(), "triggerFocused": ui.get_trigger_focused(),
        "fieldLoading": ui.get_field_loading(), "viewport": viewport, "progress": progress,
        "visibleOptions": visible_options,
        "popup": [ui.get_popup_x(), ui.get_popup_y(), ui.get_popup_width(), ui.get_popup_height()],
    })
}

async fn observation(
    ui: &PickerPagingWindow,
    dir: &Path,
    profile: &str,
    name: &str,
    host: &Host,
    provider: bool,
) -> Value {
    wait(if ui.get_reduced_motion() { 40 } else { 160 }).await;
    let mut result = sample(ui);
    result["events"] = json!(&*host.events.borrow());
    result["actions"] = json!(&*host.actions.borrow());
    result["selections"] = json!(&*host.selections.borrow());
    capture(ui.window(), dir, profile, name);
    if provider {
        let temporary = dir.join("ax-stage.new");
        fs::write(&temporary, name).unwrap();
        fs::rename(temporary, dir.join("ax-stage")).unwrap();
        until(name, || dir.join(format!("{name}.ack")).is_file()).await;
        fs::remove_file(dir.join("ax-stage")).unwrap();
    }
    result
}

fn harness(ui: &PickerPagingWindow) -> (Rc<Host>, Rc<VecModel<MenuRow>>) {
    let rows = Rc::new(VecModel::default());
    ui.set_rows(ModelRc::from(rows.clone()));
    ui.set_selected_key("b".into());
    ui.set_has_more(false);
    ui.set_load_generation(0);
    let host = Rc::new(Host::default());
    let window = ui.as_weak();
    let state = host.clone();
    ui.on_load_more(move || {
        let ui = window.unwrap();
        let cursor = state.cursor.get().unwrap_or("");
        state.events.borrow_mut().push(("intent", cursor));
        if let Some(cursor) = state.cursor.get() {
            if ui.get_load_state() == MenuLoadingState::Idle
                && !state.pending.borrow().contains_key(cursor)
            {
                state.load(&ui, cursor, MenuLoadingState::LoadingMore);
            }
        }
    });
    let state = host.clone();
    ui.on_action(move |key| state.actions.borrow_mut().push(key.to_string()));
    let state = host.clone();
    let window = ui.as_weak();
    ui.on_selection_changed(move || {
        let key = window.unwrap().get_selected_key();
        state.selections.borrow_mut().push(key.to_string());
    });
    (host, rows)
}

fn open(ui: &PickerPagingWindow) {
    ui.invoke_focus_trigger();
    key(ui.window(), Key::DownArrow, None);
    assert!(ui.get_expanded());
}

async fn close(ui: &PickerPagingWindow) {
    key(ui.window(), Key::Escape, None);
    until("Escape restore", || {
        !ui.get_expanded() && ui.get_trigger_focused()
    })
    .await;
}

async fn short(ui: &PickerPagingWindow, dir: &Path, reduced: bool, provider: bool) -> Value {
    let profile = if reduced { "reduced" } else { "normal" };
    let (host, rows) = harness(ui);
    let mut trace = Map::new();
    ui.set_reduced_motion(reduced);
    ui.invoke_focus_trigger();
    let start = Instant::now();
    host.load(ui, "initial", MenuLoadingState::Loading);
    until("initial spinner", || ui.get_field_loading()).await;
    trace.insert(
        "initial-delay-ms".into(),
        json!(start.elapsed().as_millis() as u64),
    );
    key(ui.window(), Key::DownArrow, None);
    assert!(!ui.get_expanded());
    pointer(ui.window(), true, PointerEventButton::Left, 80., 65.);
    pointer(ui.window(), false, PointerEventButton::Left, 80., 65.);
    assert!(!ui.get_expanded());
    trace.insert(
        "initial".into(),
        observation(ui, dir, profile, "initial", &host, provider).await,
    );
    let before = ui.window().take_snapshot().expect("initial spinner frame");
    let bounds = trace["initial"]["progress"][0]["bounds"]
        .as_array()
        .expect("initial progress bounds");
    let x = bounds[0].as_f64().unwrap().floor() as u32;
    let y = bounds[1].as_f64().unwrap().floor() as u32;
    let width = bounds[2].as_f64().unwrap().ceil() as u32;
    let height = bounds[3].as_f64().unwrap().ceil() as u32;
    wait(115).await;
    let after = ui
        .window()
        .take_snapshot()
        .expect("consecutive spinner frame");
    let stride = before.width() as usize * 4;
    let mut changed = 0;
    for row in y..y + height {
        let start = row as usize * stride + x as usize * 4;
        let end = start + width as usize * 4;
        changed += before.as_bytes()[start..end]
            .chunks_exact(4)
            .zip(after.as_bytes()[start..end].chunks_exact(4))
            .filter(|(before, after)| before != after)
            .count();
    }
    trace.insert(
        "initial-motion".into(),
        json!({"changedPixels":changed,"intervalMs":115}),
    );
    capture(ui.window(), dir, profile, "initial-later");

    host.complete(ui, &rows, "initial", short_rows(), Some("two"));
    trace.insert(
        "closed".into(),
        observation(ui, dir, profile, "closed", &host, false).await,
    );
    assert_eq!(host.fetches(), ["initial"]);
    open(ui);
    until("short continuation", || {
        host.pending.borrow().contains_key("two")
    })
    .await;
    until("selected option focused", || ui.get_focus_key() == "b").await;
    trace.insert(
        "pending".into(),
        observation(ui, dir, profile, "pending", &host, provider).await,
    );
    close(ui).await;
    trace.insert(
        "closed-pending".into(),
        observation(ui, dir, profile, "closed-pending", &host, provider).await,
    );
    open(ui);
    until("selected option focused", || ui.get_focus_key() == "b").await;
    trace.insert(
        "reopened-pending".into(),
        observation(ui, dir, profile, "reopened-pending", &host, provider).await,
    );
    assert_eq!(host.fetches(), ["initial", "two"]);
    close(ui).await;
    host.complete(ui, &rows, "two", vec![row("d", "Delta")], Some("three"));
    trace.insert(
        "completed-while-closed".into(),
        observation(ui, dir, profile, "completed-while-closed", &host, false).await,
    );
    assert_eq!(host.fetches(), ["initial", "two"]);
    open(ui);
    until("second continuation", || {
        host.pending.borrow().contains_key("three")
    })
    .await;
    trace.insert(
        "next-page".into(),
        observation(ui, dir, profile, "next-page", &host, false).await,
    );
    until("selected option focused", || ui.get_focus_key() == "b").await;
    host.complete(ui, &rows, "three", vec![row("e", "Echo")], None);
    trace.insert(
        "final-page".into(),
        observation(ui, dir, profile, "final-page", &host, provider).await,
    );
    until("selected option focused", || ui.get_focus_key() == "b").await;
    assert_eq!(ui.get_selected_key(), "b");
    key(ui.window(), Key::DownArrow, None);
    assert_eq!(ui.get_focus_key(), "c");
    key(ui.window(), Key::Return, None);
    until("selection restore", || {
        !ui.get_expanded() && ui.get_trigger_focused()
    })
    .await;
    assert_eq!(host.actions.borrow().as_slice(), &["c"]);
    assert_eq!(host.selections.borrow().as_slice(), &["c"]);
    trace.insert(
        "selected".into(),
        observation(ui, dir, profile, "selected", &host, provider).await,
    );
    Value::Object(trace)
}

fn wheel(ui: &PickerPagingWindow, amount: f32) {
    let x = ui.get_popup_x() + ui.get_popup_width() / 2.;
    let y = ui.get_popup_y() + ui.get_popup_height() / 2.;
    pointer_move(ui.window(), x, y);
    ui.window().dispatch_event(WindowEvent::PointerScrolled {
        position: LogicalPosition::new(x, y),
        delta_x: 0.,
        delta_y: -amount,
    });
}

async fn long(ui: &PickerPagingWindow, dir: &Path) -> Value {
    let (host, rows) = harness(ui);
    host.load(ui, "initial", MenuLoadingState::Loading);
    host.complete(ui, &rows, "initial", long_rows(), Some("long-next"));
    open(ui);
    let top = observation(ui, dir, "long", "top", &host, false).await;
    assert_eq!(host.fetches(), ["initial"]);
    wheel(ui, 200.);
    let middle = observation(ui, dir, "long", "middle", &host, false).await;
    assert_eq!(host.fetches(), ["initial"]);
    let mut samples = Vec::new();
    for _ in 0..24 {
        wheel(ui, 100.);
        wait(30).await;
        let accepted = host.pending.borrow().contains_key("long-next");
        samples.push(json!({"offset":sample(ui)["viewport"]["offset"],"accepted":accepted}));
        if accepted {
            break;
        }
    }
    until("scroll continuation", || {
        host.pending.borrow().contains_key("long-next")
    })
    .await;
    let threshold = sample(ui);
    wheel(ui, 500.);
    let end = observation(ui, dir, "long", "end", &host, false).await;
    host.load(ui, "reload", MenuLoadingState::Loading);
    rows.set_vec(Vec::new());
    host.complete(ui, &rows, "reload", short_rows(), None);
    host.complete(ui, &rows, "long-next", vec![row("stale", "Stale")], None);
    let fresh = observation(ui, dir, "long", "fresh", &host, false).await;
    assert!(!fresh["visibleOptions"]
        .as_array()
        .unwrap()
        .contains(&json!("Stale")));
    assert_eq!(ui.get_selected_key(), "b");
    close(ui).await;
    json!({"top":top, "middle":middle, "samples":samples, "afterThreshold":threshold, "end":end, "fresh":fresh})
}

async fn availability(ui: &PickerPagingWindow, dir: &Path) -> Value {
    let (host, rows) = harness(ui);
    rows.set_vec(short_rows());
    // Hold the raw presentation idle. Advancing the explicit generation permits one new intent.
    ui.set_has_more(true);
    ui.set_parent_visible(false);
    ui.invoke_set_popup_open(true);
    let ancestor = observation(ui, dir, "availability", "hidden-ancestor", &host, false).await;
    ui.set_picker_visible(false);
    ui.set_parent_visible(true);
    let hidden = observation(ui, dir, "availability", "hidden", &host, false).await;
    assert!(ui.get_expanded() && host.events.borrow().is_empty());
    ui.set_picker_visible(true);
    until("visible again", || host.events.borrow().len() == 1).await;
    let restored = observation(ui, dir, "availability", "visible-again", &host, false).await;
    ui.set_picker_enabled(false);
    until("disabled closes", || !ui.get_expanded()).await;
    ui.set_load_generation(1);
    ui.invoke_set_popup_open(true);
    let disabled = observation(ui, dir, "availability", "disabled", &host, false).await;
    assert_eq!(host.events.borrow().len(), 1);
    ui.invoke_set_popup_open(false);
    ui.set_load_generation(0);
    ui.set_picker_enabled(true);
    open(ui);
    let reopened = observation(ui, dir, "availability", "same-generation", &host, false).await;
    assert_eq!(host.events.borrow().len(), 1);
    ui.set_load_generation(1);
    until("same-count retry", || host.events.borrow().len() == 2).await;
    let retry = observation(ui, dir, "availability", "new-generation", &host, false).await;
    ui.invoke_set_popup_open(false);
    json!({"ancestor":ancestor,"hidden":hidden,"restored":restored,"disabled":disabled,"reopened":reopened,"retry":retry})
}

async fn stock(ui: &PickerPagingWindow, dir: &Path) -> Value {
    let mut profiles = Map::new();
    for (name, combo) in [("picker", false), ("combo", true)] {
        ui.set_combo_mode(combo);
        let (host, rows) = harness(ui);
        rows.set_vec(short_rows());
        ui.set_load_state(MenuLoadingState::Loading);
        wait(650).await;
        let initial = sample(ui);
        ui.set_load_state(MenuLoadingState::Idle);
        ui.set_has_more(true);
        open(ui);
        let shown = observation(ui, dir, name, "open", &host, false).await;
        let count = host.events.borrow().len();
        assert_eq!(initial["fieldLoading"], combo);
        assert_eq!(count, usize::from(combo));
        ui.invoke_set_popup_open(false);
        profiles.insert(
            name.into(),
            json!({"initial":initial,"open":shown,"intents":count}),
        );
    }
    Value::Object(profiles)
}

pub fn run(
    dir: PathBuf,
    frameless: bool,
    baseline: bool,
    provider: bool,
) -> Result<(), PlatformError> {
    fs::create_dir_all(&dir).unwrap();
    let ui = PickerPagingWindow::new()?;
    install_menu_logic(ui.global::<MenuLogic>());
    ui.set_frameless(frameless);
    ui.show()?;
    slint::spawn_local(async move {
        wait(80).await;
        let report = if baseline {
            stock(&ui, &dir).await
        } else {
            let reduced = short(&ui, &dir, true, provider).await;
            let normal = short(&ui, &dir, false, false).await;
            ui.set_reduced_motion(true);
            json!({"normal":normal,"reduced":reduced,"long":long(&ui,&dir).await,
                "availability":availability(&ui,&dir).await})
        };
        fs::write(
            dir.join("picker-pagination.json"),
            serde_json::to_vec_pretty(&report).unwrap(),
        )
        .unwrap();
        slint::quit_event_loop().unwrap();
    })
    .expect("local fixture event loop");
    slint::run_event_loop()
}
