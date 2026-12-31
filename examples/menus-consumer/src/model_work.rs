// SPDX-License-Identifier: Apache-2.0
use crate::{
    install_menu_logic,
    trigger_modes::{key, wait},
    virtual_rows::{make_rows, sample},
    AsyncLoadingWindow, MenuLogic, MenuRow,
};
use serde_json::{json, Value};
use slint::{
    platform::Key, ComponentHandle, Model, ModelExt, ModelRc, ModelTracker, PlatformError, VecModel,
};
use std::{
    any::Any,
    cell::{Cell, RefCell},
    fs,
    path::PathBuf,
    rc::Rc,
    time::Instant,
};

#[derive(Default)]
struct Access {
    data: Cell<usize>,
    length: Cell<usize>,
    lookup: Cell<usize>,
    filter: Cell<usize>,
}

struct ProbeRows {
    rows: VecModel<MenuRow>,
    access: Rc<Access>,
}

impl Model for ProbeRows {
    type Data = MenuRow;

    fn row_count(&self) -> usize {
        self.access.length.set(self.access.length.get() + 1);
        self.rows.row_count()
    }

    fn row_data(&self, index: usize) -> Option<MenuRow> {
        self.access.data.set(self.access.data.get() + 1);
        self.rows.row_data(index)
    }

    fn model_tracker(&self) -> &dyn ModelTracker {
        self.rows.model_tracker()
    }

    fn as_any(&self) -> &dyn Any {
        self
    }
}

fn count_reads<R>(
    rows: &ModelRc<MenuRow>,
    count: fn(&Access) -> &Cell<usize>,
    operation: impl FnOnce() -> R,
) -> R {
    let access = rows
        .as_any()
        .downcast_ref::<ProbeRows>()
        .map(|probe| &probe.access);
    let before = access.map_or(0, |access| access.data.get());
    let result = operation();
    if let Some(access) = access {
        let tally = count(access);
        tally.set(tally.get() + access.data.get() - before);
    }
    result
}

fn dataset(size: usize, access: &Rc<Access>) -> Rc<ProbeRows> {
    let mut rows = make_rows(size);
    rows[2].label = "ISPARTA".into();
    Rc::new(ProbeRows {
        rows: VecModel::from(rows),
        access: access.clone(),
    })
}

struct Trace<'a> {
    ui: &'a AsyncLoadingWindow,
    access: Rc<Access>,
    calls: Rc<Cell<usize>>,
    phases: Value,
}

impl Trace<'_> {
    fn reset_counts(&self) -> Instant {
        self.access.data.set(0);
        self.access.length.set(0);
        self.access.lookup.set(0);
        self.access.filter.set(0);
        self.calls.set(0);
        Instant::now()
    }

    async fn frame(&mut self, name: &str, start: Instant) {
        // Flush the pending focus timer and the same frame endpoint in both archives.
        wait(12).await;
        let mut observed = sample(self.ui.window(), start);
        observed["sourceReads"] = json!(self.access.data.get());
        observed["sourceLookupReads"] = json!(self.access.lookup.get());
        observed["sourceFilterReads"] = json!(self.access.filter.get());
        observed["rowCountCalls"] = json!(self.access.length.get());
        observed["hostMatcherCalls"] = json!(self.calls.get());
        self.phases[name] = observed;
    }

    fn press(&self, text: impl Into<slint::SharedString>) {
        let text = text.into();
        key(self.ui.window(), text.as_str(), None);
    }

    fn replace_query(&self, query: &str) {
        key(self.ui.window(), "a", Some(Key::Control));
        self.press(query);
    }
}

async fn exercise(
    ui: &AsyncLoadingWindow,
    calls: &Rc<Cell<usize>>,
    size: usize,
    inline: bool,
    custom: bool,
) -> Value {
    let logic = ui.global::<MenuLogic>();
    logic.set_locale("en-US".into());
    ui.set_matcher_enabled(true);
    ui.set_inline_mode(inline);
    ui.set_rows(ModelRc::default());
    ui.invoke_reset_editable_state();
    wait(20).await;
    ui.invoke_focus_input();
    assert!(ui.get_input_focused());

    let access = Rc::new(Access::default());
    let model = dataset(size, &access);
    let last = model.rows.row_count() - 1;
    let last_key = format!("row-{}", size - 1);
    let actions = Rc::new(RefCell::new(Vec::new()));
    ui.on_action({
        let actions = actions.clone();
        move |key| actions.borrow_mut().push(key.to_string())
    });
    let mut trace = Trace {
        ui,
        access,
        calls: calls.clone(),
        phases: json!({}),
    };

    let start = trace.reset_counts();
    ui.set_rows(ModelRc::from(model.clone()));
    trace.frame("publish", start).await;
    let start = trace.reset_counts();
    trace.press(Key::DownArrow);
    trace.frame("open", start).await;
    assert_eq!(ui.get_focused_key(), "row-1");
    assert!(trace.phases["open"]["realized"].as_u64().unwrap() < 64);

    let start = trace.reset_counts();
    for arrow in [Key::DownArrow, Key::DownArrow, Key::UpArrow, Key::UpArrow] {
        trace.press(arrow);
    }
    trace.frame("navigate", start).await;
    assert_eq!(ui.get_focused_key(), "row-1");

    let start = trace.reset_counts();
    trace.replace_query("special");
    trace.frame("filter", start).await;
    assert_eq!(ui.get_query(), "special");
    trace.press(Key::DownArrow);
    assert_eq!(ui.get_focused_key(), last_key);

    let start = trace.reset_counts();
    let mut changed = model.rows.row_data(last).unwrap();
    changed.enabled = false;
    model.rows.set_row_data(last, changed.clone());
    trace.frame("disable", start).await;
    assert!(ui.get_focused_key().is_empty());
    trace.press(Key::Return);
    assert!(actions.borrow().is_empty());
    ui.invoke_focus_input();

    let start = trace.reset_counts();
    changed.enabled = true;
    changed.label = "Special renamed".into();
    model.rows.set_row_data(last, changed.clone());
    trace.replace_query("special renamed");
    trace.frame("edit", start).await;
    trace.press(Key::DownArrow);
    assert_eq!(ui.get_focused_key(), last_key);

    let start = trace.reset_counts();
    let accepted = dataset(size, &trace.access);
    changed.key = "replacement".into();
    accepted.rows.set_row_data(last, changed.clone());
    ui.set_rows(ModelRc::from(accepted.clone()));
    trace.frame("replace", start).await;
    assert!(ui.get_focused_key().is_empty());
    trace.press(Key::DownArrow);
    assert_eq!(ui.get_focused_key(), "replacement");

    let start = trace.reset_counts();
    model.rows.set_row_data(last, MenuRow::default());
    trace.frame("old-model-notification", start).await;
    assert_eq!(ui.get_focused_key(), "replacement");

    if custom {
        let start = trace.reset_counts();
        ui.set_matcher_enabled(false);
        trace.frame("custom-dependency", start).await;
        assert!(ui.get_focused_key().is_empty());
        trace.press(Key::Return);
        assert!(actions.borrow().is_empty());
        ui.set_matcher_enabled(true);
        ui.invoke_focus_input();
        trace.replace_query("special renamed");
        wait(20).await;
        trace.press(Key::DownArrow);
        assert_eq!(ui.get_focused_key(), "replacement");
    }

    let start = trace.reset_counts();
    trace.press(Key::Return);
    let select_ms = start.elapsed().as_secs_f64() * 1000.0;
    trace.frame("select", start).await;
    trace.phases["select"]["actionMs"] = json!(select_ms);
    assert_eq!(*actions.borrow(), ["replacement"]);
    if !inline {
        assert_eq!(ui.get_selection(), "replacement");
        let mut renamed = accepted.rows.row_data(last).unwrap();
        renamed.label = "Special selected label".into();
        let start = trace.reset_counts();
        accepted.rows.set_row_data(last, renamed);
        trace.frame("selected-label", start).await;
        assert_eq!(ui.get_query(), "Special selected label");
    }

    if !custom {
        ui.invoke_focus_input();
        trace.replace_query("is");
        wait(18).await;
        trace.press(Key::DownArrow);
        assert_eq!(ui.get_focused_key(), "row-1");
        let start = trace.reset_counts();
        logic.set_locale("tr-TR".into());
        trace.frame("locale", start).await;
        assert!(ui.get_focused_key().is_empty());
        trace.press(Key::DownArrow);
        assert!(ui.get_focused_key().is_empty());
        assert_eq!(ui.get_query(), "is");
    }

    json!({"control": if inline { "autocomplete" } else { "combo" },
        "matcher": if custom { "host" } else { "default" }, "options": size,
        "committedKey": "replacement", "phases": trace.phases})
}

async fn selection_contract(ui: &AsyncLoadingWindow, inline: bool, custom: bool) -> Value {
    ui.set_inline_mode(inline);
    ui.invoke_reset_editable_state();
    ui.set_matcher_enabled(true);
    let item = |key: &str, label: &str, enabled| MenuRow {
        key: key.into(),
        label: label.into(),
        enabled,
        ..Default::default()
    };
    let first = item("first", "Ordered first", true);
    let second = item("second", "Ordered second", true);
    let disabled = item("disabled", "Ordered disabled", false);
    let rows = Rc::new(VecModel::from(vec![
        first.clone(),
        second,
        disabled.clone(),
    ]));
    ui.set_rows(ModelRc::from(rows.clone()));
    let events = Rc::new(RefCell::new(Vec::new()));
    ui.on_edited({
        let events = events.clone();
        move |text| events.borrow_mut().push(format!("edit:{text}"))
    });
    ui.on_selected({
        let events = events.clone();
        let weak = ui.as_weak();
        move || {
            events.borrow_mut().push(format!(
                "selection:{}",
                weak.upgrade().unwrap().get_selection()
            ))
        }
    });
    ui.on_accepted({
        let events = events.clone();
        move |text| events.borrow_mut().push(format!("accept:{text}"))
    });
    ui.on_action({
        let events = events.clone();
        move |key| events.borrow_mut().push(format!("action:{key}"))
    });
    if !inline {
        ui.invoke_set_controlled_key("second".into());
        wait(20).await;
        assert_eq!(ui.get_query(), "Ordered second");
    }
    ui.invoke_set_control_query("host text".into());
    wait(20).await;
    assert_eq!(ui.get_query(), "host text");
    let renamed = item("second", "Ordered host rename", true);
    rows.set_row_data(1, renamed.clone());
    wait(20).await;
    assert_eq!(
        ui.get_query(),
        if inline {
            "host text"
        } else {
            "Ordered host rename"
        }
    );
    if !inline {
        ui.invoke_set_controlled_key("late".into());
        wait(20).await;
        assert!(ui.get_query().is_empty());
        ui.set_matcher_enabled(false);
        wait(20).await;
        rows.set_row_data(1, item("late", "Ordered late", true));
        wait(20).await;
        assert_eq!(ui.get_query(), "Ordered late");
        rows.set_row_data(1, renamed.clone());
        ui.set_matcher_enabled(true);
    }
    assert!(events.borrow().is_empty(), "host writes must be silent");
    ui.invoke_reset_editable_state();
    wait(20).await;
    ui.invoke_focus_input();
    key(ui.window(), "ordered", None);
    wait(16).await;
    key(ui.window(), Key::DownArrow, None);
    let chosen = if custom { "second" } else { "first" };
    assert_eq!(
        ui.get_focused_key(),
        chosen,
        "host ordering must control navigation"
    );

    rows.set_vec(vec![renamed, disabled.clone(), first]);
    wait(20).await;
    assert_eq!(
        ui.get_focused_key(),
        chosen,
        "same-length reorder retains the active key"
    );
    events.borrow_mut().clear();
    ui.on_action({
        let rows = rows.clone();
        let events = events.clone();
        move |key| {
            events.borrow_mut().push(format!("action:{key}"));
            let mut values = rows.iter().collect::<Vec<_>>();
            let index = values.iter().position(|row| row.key == key).unwrap();
            let mut committed = values.remove(index);
            committed.label = "Ordered during action".into();
            values.insert(if index == 0 { values.len() } else { 0 }, committed);
            rows.set_vec(values);
        }
    });
    key(ui.window(), Key::Return, None);
    wait(20).await;
    let expected = if inline {
        vec![format!("action:{chosen}"), "accept:ordered".to_string()]
    } else {
        assert_eq!(ui.get_selection(), chosen);
        vec![
            format!("selection:{chosen}"),
            format!("action:{chosen}"),
            "edit:Ordered during action".to_string(),
            "accept:Ordered during action".to_string(),
        ]
    };
    assert_eq!(*events.borrow(), expected);
    assert_eq!(
        ui.get_query(),
        if inline {
            "ordered"
        } else {
            "Ordered during action"
        }
    );

    ui.invoke_reset_editable_state();
    wait(20).await;
    ui.invoke_focus_input();
    key(ui.window(), "ordered", None);
    wait(16).await;
    key(ui.window(), Key::DownArrow, None);
    let key_to_remove = ui.get_focused_key();
    assert!(!key_to_remove.is_empty() && key_to_remove != "disabled");
    rows.remove(
        rows.iter()
            .position(|row| row.key == key_to_remove)
            .unwrap(),
    );
    wait(20).await;
    assert!(ui.get_focused_key().is_empty());
    events.borrow_mut().clear();
    key(ui.window(), Key::Return, None);
    assert!(events
        .borrow()
        .iter()
        .all(|event| !event.starts_with("action:")));

    json!({"control": if inline { "autocomplete" } else { "combo" },
        "matcher": if custom { "host" } else { "default" }, "events": expected,
        "removedKey": key_to_remove.as_str()})
}

pub fn inline_refocus() -> Result<(), PlatformError> {
    use slint::platform::WindowEvent::WindowActiveChanged;
    let ui = AsyncLoadingWindow::new()?;
    install_menu_logic(ui.global::<MenuLogic>());
    ui.set_inline_mode(true);
    ui.set_isolate_model(true);
    ui.set_auto_first(true);
    let weak = ui.as_weak();
    slint::spawn_local(async move {
        let ui = weak.upgrade().unwrap();
        let window = ui.window();
        let access = Rc::new(Access::default());
        let model = dataset(2048, &access);
        let last = model.row_count() - 1;
        let option = MenuRow {
            key: "focus".into(),
            label: "Zen mode".into(),
            enabled: true,
            ..Default::default()
        };
        model.rows.set_row_data(last, option.clone());
        ui.set_rows(ModelRc::from(model.clone()));
        let actions = Rc::new(RefCell::new(Vec::new()));
        ui.on_action({
            let actions = actions.clone();
            move |key| actions.borrow_mut().push(key.to_string())
        });
        wait(100).await;
        window.dispatch_event(WindowActiveChanged(true));
        ui.invoke_focus_input();
        for c in ["z", "e", "n"] {
            key(window, c, None);
        }
        wait(25).await;
        assert_eq!(ui.get_query(), "zen");
        assert_eq!(ui.get_focused_key(), "focus");
        access.data.set(0);
        for case in ["unchanged", "disabled", "replaced", "query", "dismissed"] {
            if case != "unchanged" {
                ui.invoke_set_control_query("zen".into());
                model.rows.set_row_data(last, option.clone());
                wait(20).await;
                key(window, Key::DownArrow, None);
                assert_eq!(ui.get_focused_key(), "focus");
            }
            window.dispatch_event(WindowActiveChanged(false));
            wait(20).await;
            assert!(!ui.get_input_focused());
            assert!(ui.get_focused_key().is_empty());
            let mut row = option.clone();
            match case {
                "disabled" => {
                    row.enabled = false;
                    model.rows.set_row_data(last, row);
                }
                "replaced" => {
                    row.key = "other".into();
                    model.rows.set_row_data(last, row);
                }
                "query" => ui.invoke_set_control_query("ze".into()),
                "dismissed" => ui.set_panel_visible(false),
                _ => {}
            }
            wait(20).await;
            ui.set_panel_visible(true);
            window.dispatch_event(WindowActiveChanged(true));
            ui.invoke_focus_input();
            wait(20).await;
            assert!(ui.get_input_focused());
            if case == "unchanged" {
                assert_eq!(ui.get_focused_key(), "focus");
                assert_eq!(access.data.get(), 0, "focus must reuse the filtered model");
            } else {
                assert!(ui.get_focused_key().is_empty(), "{case}");
            }
            key(window, Key::Return, None);
            assert_eq!(*actions.borrow(), ["focus"], "{case}");
        }
        println!("Inline refocus passed with no source reads on unchanged results");
        slint::quit_event_loop().unwrap();
    })
    .unwrap();
    ui.run()
}

pub fn run(directory: PathBuf, frameless: bool) -> Result<(), PlatformError> {
    let ui = AsyncLoadingWindow::new()?;
    ui.set_isolate_model(true);
    ui.set_frameless(frameless);
    install_menu_logic(ui.global::<MenuLogic>());
    ui.global::<MenuLogic>().on_index_of({
        let weak = ui.as_weak();
        move |rows, key| {
            count_reads(
                &rows,
                |access| &access.lookup,
                || {
                    weak.upgrade()
                        .unwrap()
                        .global::<MenuLogic>()
                        .invoke_default_index_of(rows.clone(), key)
                },
            )
        }
    });
    ui.global::<MenuLogic>().on_visible_rows({
        let weak = ui.as_weak();
        move |rows, parent, query| {
            count_reads(
                &rows,
                |access| &access.filter,
                || {
                    let ui = weak.upgrade().unwrap();
                    if !ui.get_matcher_enabled() {
                        return ModelRc::default();
                    }
                    let logic = ui.global::<MenuLogic>();
                    logic.invoke_default_visible_rows_in_locale(
                        rows.clone(),
                        parent,
                        query,
                        logic.get_locale(),
                    )
                },
            )
        }
    });
    let weak = ui.as_weak();
    slint::spawn_local(async move {
        fs::create_dir_all(&directory).unwrap();
        let ui = weak.upgrade().unwrap();
        let calls = Rc::new(Cell::new(0));
        let mut cases = Vec::new();
        let mut contracts = Vec::new();
        wait(70).await;
        for custom in [false, true] {
            if custom {
                ui.global::<MenuLogic>().on_visible_rows({
                    let calls = calls.clone();
                    let weak = ui.as_weak();
                    move |rows, parent, query| {
                        rows.model_tracker().track_row_count_changes();
                        let count = rows.row_count();
                        if count == 0 {
                            return rows;
                        }
                        calls.set(calls.get() + 1);
                        if !weak.upgrade().unwrap().get_matcher_enabled() {
                            return ModelRc::default();
                        }
                        let query = query.to_ascii_lowercase();
                        let mut matched = count_reads(
                            &rows,
                            |access| &access.filter,
                            || {
                                (0..count)
                                    .filter_map(|index| rows.row_data_tracked(index))
                                    .filter(|row| {
                                        row.parent_key == parent
                                            && row.label.to_ascii_lowercase().starts_with(&query)
                                    })
                                    .collect::<Vec<_>>()
                            },
                        );
                        if query == "ordered" {
                            matched.reverse();
                            for row in &mut matched {
                                row.label = format!("Display {}", row.key).into();
                            }
                        }
                        ModelRc::new(VecModel::from(matched))
                    }
                });
            }
            for inline in [false, true] {
                for size in [2048, 16384] {
                    let observed = exercise(&ui, &calls, size, inline, custom).await;
                    println!(
                        "{} {} {size}: model steps passed",
                        observed["control"], observed["matcher"]
                    );
                    cases.push(observed);
                }
                contracts.push(selection_contract(&ui, inline, custom).await);
            }
        }
        let report = json!({"backend":"winit/software","platform":std::env::consts::OS,
            "profile":if cfg!(debug_assertions) {"debug"} else {"release"}, "cases":cases,
            "selectionContracts":contracts});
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
