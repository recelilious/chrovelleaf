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
        self.calls.set(0);
        Instant::now()
    }

    async fn frame(&mut self, name: &str, start: Instant) {
        // Flush the pending focus timer and the same frame endpoint in both archives.
        wait(12).await;
        let mut observed = sample(self.ui.window(), start);
        observed["sourceReads"] = json!(self.access.data.get());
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

pub fn run(directory: PathBuf, frameless: bool) -> Result<(), PlatformError> {
    let ui = AsyncLoadingWindow::new()?;
    ui.set_isolate_model(true);
    ui.set_frameless(frameless);
    install_menu_logic(ui.global::<MenuLogic>());
    let weak = ui.as_weak();
    slint::spawn_local(async move {
        fs::create_dir_all(&directory).unwrap();
        let ui = weak.upgrade().unwrap();
        let calls = Rc::new(Cell::new(0));
        let mut cases = Vec::new();
        wait(70).await;
        for custom in [false, true] {
            if custom {
                ui.global::<MenuLogic>().on_visible_rows({
                    let calls = calls.clone();
                    let weak = ui.as_weak();
                    move |rows, parent, query| {
                        rows.model_tracker().track_row_count_changes();
                        let count = rows.row_count();
                        if count == 0 { return rows; }
                        calls.set(calls.get() + 1);
                        if !weak.upgrade().unwrap().get_matcher_enabled() { return ModelRc::default(); }
                        let query = query.to_ascii_lowercase();
                        let matched = (0..count)
                            .filter_map(|index| rows.row_data_tracked(index))
                            .filter(|row| row.parent_key == parent && row.label.to_ascii_lowercase().starts_with(&query))
                            .collect::<Vec<_>>();
                        ModelRc::new(VecModel::from(matched))
                    }
                });
            }
            for inline in [false, true] {
                for size in [2048, 16384] {
                    let observed = exercise(&ui, &calls, size, inline, custom).await;
                    println!("{} {} {size}: model steps passed", observed["control"], observed["matcher"]);
                    cases.push(observed);
                    let report = json!({"backend":"winit/software","platform":std::env::consts::OS,
                        "profile":if cfg!(debug_assertions) {"debug"} else {"release"}, "cases":cases});
                    fs::write(directory.join("observed.json"), serde_json::to_vec_pretty(&report).unwrap()).unwrap();
                }
            }
        }
        slint::quit_event_loop().unwrap();
    })
    .unwrap();
    ui.run()
}
