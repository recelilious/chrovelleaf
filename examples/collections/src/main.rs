use chrovelleaf::collection::{
    Change, Collection as Controller, Direction, Input, Mode, Model, Modifiers, Options, Row,
    RowOffsets, Selection, Style,
};
use slint::{Model as SlintModel, ModelRc, VecModel};
use std::{
    cell::{Cell, RefCell},
    collections::HashMap,
    error::Error,
    rc::Rc,
    time::Instant,
};

mod grid_semantics;
mod search;
mod trace;
slint::include_modules!();

struct Rows {
    items: ModelRc<ListViewRow>,
    lookup: Option<HashMap<String, usize>>,
    locale: String,
}

impl Rows {
    fn indexed(items: ModelRc<ListViewRow>) -> Self {
        let mut rows = Self {
            items,
            lookup: Some(HashMap::new()),
            locale: "en-US".into(),
        };
        rows.refresh_index();
        rows
    }

    fn lazy(items: Rc<LazyRows>) -> Self {
        Self {
            items: ModelRc::from(items),
            lookup: None,
            locale: "en-US".into(),
        }
    }

    fn refresh_index(&mut self) {
        if let Some(lookup) = &mut self.lookup {
            lookup.clear();
            lookup.extend(
                self.items
                    .iter()
                    .enumerate()
                    .map(|(index, row)| (row.key.to_string(), index)),
            );
        }
    }
}

impl Model for Rows {
    fn search_locale(&self) -> Option<&str> {
        Some(&self.locale)
    }

    fn matches_search(&self, index: usize, matches: &mut dyn FnMut(&str) -> bool) -> bool {
        self.items.row_data(index).is_some_and(|row| {
            !row.disabled
                && matches(if row.text_value.is_empty() {
                    row.label.as_str()
                } else {
                    row.text_value.as_str()
                })
        })
    }

    fn len(&self) -> usize {
        self.items.row_count()
    }

    fn row(&self, index: usize) -> Option<Row> {
        self.items.row_data(index).map(|row| Row {
            key: row.key.to_string(),
            search_text: if row.text_value.is_empty() {
                row.label
            } else {
                row.text_value
            }
            .to_string(),
            disabled: row.disabled,
            has_action: row.has_action,
        })
    }

    fn index_of(&self, key: &str) -> Option<usize> {
        if let Some(lookup) = &self.lookup {
            return lookup.get(key).copied();
        }
        // Only the immutable LazyRows model generates keys from positions.
        if let Some(index) = key
            .strip_prefix("row-")
            .and_then(|index| index.parse::<usize>().ok())
        {
            return self.row(index).filter(|row| row.key == key).map(|_| index);
        }
        (0..self.len().min(6)).find(|&index| self.row(index).is_some_and(|row| row.key == key))
    }

    fn selectable_len(&self) -> Option<usize> {
        self.lookup
            .is_none()
            .then(|| self.len() - usize::from(self.len() > 1))
    }
}

fn row(index: usize, action: bool) -> ListViewRow {
    let data = [
        ("a", "Alpha"),
        ("b", "Bravo"),
        ("c", "Charlie"),
        ("d", "Delta"),
        ("e", "Echo"),
        ("f", "Foxtrot"),
    ];
    let (key, label) = match data.get(index) {
        Some(&(key, label)) => (key.into(), label.into()),
        None => (format!("row-{index}").into(), format!("Row {index}").into()),
    };
    ListViewRow {
        key,
        label,
        disabled: index == 1,
        has_action: action && index == 0,
        description: if index == 4 {
            "A secondary description".into()
        } else {
            "".into()
        },
        ..Default::default()
    }
}

struct LazyRows {
    count: usize,
    action: bool,
    reads: Cell<usize>,
}

impl LazyRows {
    fn new(count: usize, action: bool) -> Self {
        Self {
            count,
            action,
            reads: Cell::new(0),
        }
    }
}

impl SlintModel for LazyRows {
    type Data = ListViewRow;

    fn row_count(&self) -> usize {
        self.count
    }
    fn row_data(&self, index: usize) -> Option<ListViewRow> {
        self.reads.set(self.reads.get() + 1);
        (index < self.count).then(|| row(index, self.action))
    }
    fn model_tracker(&self) -> &dyn slint::ModelTracker {
        &()
    }
}

#[derive(Default)]
struct State {
    model: Option<Rows>,
    controller: Controller,
    actions: Vec<String>,
    focus_trace: Option<Vec<&'static str>>,
    load_requests: usize,
    row_offsets: Option<RowOffsets>,
    geometry_reads: Cell<usize>,
}

fn input(event: &CollectionEvent) -> Input<'_> {
    use CollectionIntent::*;
    let mods = Modifiers {
        extend: event.extend,
        toggle: event.toggle,
    };
    let page = event.page_size.max(0) as usize;
    let index = event.index.try_into().unwrap_or(usize::MAX);
    match event.intent {
        EnterView => Input::EnterView,
        LeaveView => Input::LeaveView,
        Previous => Input::Navigate(Direction::Previous, mods),
        Next => Input::Navigate(Direction::Next, mods),
        First => Input::Navigate(Direction::First, mods),
        Last => Input::Navigate(Direction::Last, mods),
        PageUp => Input::Navigate(Direction::PageUp(page), mods),
        PageDown => Input::Navigate(Direction::PageDown(page), mods),
        Search => Input::Search(&event.text),
        SelectAll => Input::SelectAll,
        Clear => Input::Clear,
        Space => Input::SelectKey(mods),
        EnterDown => Input::EnterDown(mods),
        EnterUp => Input::EnterUp,
        PointerDown => Input::PointerDown(index, &event.key, mods),
        PointerUp => Input::PointerUp(&event.key),
        PointerCancel => Input::PointerCancel,
        Checkbox => Input::Checkbox(index, &event.key),
        DoubleClick => Input::DoubleClick(index, &event.key),
        AccessibleDefault => Input::AccessibleDefault(index, &event.key),
    }
}

fn apply_event(controller: &mut Controller, model: &Rows, event: &CollectionEvent) -> Change {
    if event.intent == CollectionIntent::EnterView {
        if event.key.is_empty() {
            return controller.enter_view(model, event.extend);
        }
        return Change {
            handled: usize::try_from(event.index)
                .is_ok_and(|index| controller.focus_row(model, index, &event.key)),
            ..Change::default()
        };
    }
    controller.apply(model, input(event), Instant::now())
}

fn connect(window: &CollectionsExample) -> Rc<RefCell<State>> {
    let state = Rc::new(RefCell::new(State::default()));
    let read_state = state.clone();
    window.on_is_selected(move |key, _| read_state.borrow().controller.selection().contains(&key));
    let write_state = state.clone();
    let weak = window.as_weak();
    window.on_item_event(move |event| {
        let Some(window) = weak.upgrade() else {
            return false;
        };
        let (result, focused) = {
            let mut state = write_state.borrow_mut();
            if let Some(log) = &mut state.focus_trace {
                match event.intent {
                    CollectionIntent::EnterView if event.extend => log.push("reverse"),
                    CollectionIntent::EnterView => log.push("forward"),
                    CollectionIntent::LeaveView => log.push("leave"),
                    CollectionIntent::Checkbox => log.push("checkbox"),
                    _ => {}
                }
            }
            let State {
                model,
                controller,
                actions,
                ..
            } = &mut *state;
            let Some(model) = model.as_ref() else {
                return false;
            };
            let result = apply_event(controller, model, &event);
            if let Some(key) = &result.action {
                actions.push(key.clone());
            }
            (result, controller.focused_index())
        };
        window.set_focused_index(focused.map_or(-1, |index| index as i32));
        if result.selection_changed {
            window.set_selection_revision(window.get_selection_revision().wrapping_add(1));
        }
        if let Some(key) = &result.action {
            window.set_status(format!("Opened {key}").into());
        }
        result.handled
    });
    let load_state = state.clone();
    window.on_load_more(move || load_state.borrow_mut().load_requests += 1);
    let weak = window.as_weak();
    window.on_retry(move || {
        if let Some(window) = weak.upgrade() {
            window.set_custom_empty_content(false);
            window.set_loading(true);
        }
    });
    let geometry = state.clone();
    window.on_row_offset(move |index, _revision| {
        let state = geometry.borrow();
        state.geometry_reads.set(state.geometry_reads.get() + 1);
        state
            .row_offsets
            .as_ref()
            .and_then(|offsets| offsets.offset(index as usize))
            .unwrap_or(0.0)
    });
    let geometry = state.clone();
    window.on_row_index_at(move |offset, _revision| {
        let state = geometry.borrow();
        state.geometry_reads.set(state.geometry_reads.get() + 1);
        state
            .row_offsets
            .as_ref()
            .and_then(|offsets| offsets.index_at(offset))
            .map_or(0, |index| index as i32)
    });
    state
}

fn set_row_offsets(window: &CollectionsExample, state: &RefCell<State>, offsets: RowOffsets) {
    let count = i32::try_from(offsets.len()).expect("row count fits the Slint model");
    state.borrow_mut().row_offsets = Some(offsets);
    window.set_row_layout_count(count);
    window.set_row_layout_revision(window.get_row_layout_revision().wrapping_add(1));
}

fn measure_rows(window: &CollectionsExample, state: &RefCell<State>) {
    let items = window.get_collection().rows;
    let last = items.row_count().saturating_sub(1);
    let heights = items
        .iter()
        .enumerate()
        .map(|(index, row)| window.invoke_measure_row(row, index == last));
    set_row_offsets(
        window,
        state,
        RowOffsets::from_heights(heights).expect("valid native geometry"),
    );
}

fn configure(
    window: &CollectionsExample,
    state: &RefCell<State>,
    model: Rows,
    mode: Mode,
    style: Style,
) {
    let items = model.items.clone();
    window.set_row_layout_count(-1);
    {
        let mut state = state.borrow_mut();
        state.controller = Controller::new(Options {
            mode,
            style,
            disallow_empty: false,
        });
        state.model = Some(model);
        state.actions.clear();
        state.load_requests = 0;
        state.geometry_reads.set(0);
        state.row_offsets = None;
    }
    window.set_collection(Collection { rows: items });
    window.set_mode(match mode {
        Mode::None => CollectionSelectionMode::None,
        Mode::Single => CollectionSelectionMode::Single,
        Mode::Multiple => CollectionSelectionMode::Multiple,
    });
    window.set_style(match style {
        Style::Checkbox => CollectionSelectionStyle::Checkbox,
        Style::Highlight => CollectionSelectionStyle::Highlight,
    });
    window.set_focused_index(-1);
    window.set_status("".into());
    window.set_selection_revision(window.get_selection_revision().wrapping_add(1));
}

fn main() -> Result<(), Box<dyn Error>> {
    slint::BackendSelector::new()
        .backend_name("winit".into())
        .renderer_name("software".into())
        .select()?;
    let mode = std::env::args().nth(1);
    if mode.as_deref() == Some("--grid-semantics") {
        let directory = std::env::args_os()
            .nth(2)
            .ok_or("missing grid fixture directory")?;
        return grid_semantics::run(std::path::Path::new(&directory));
    }
    if mode.as_deref() == Some("--presentation") {
        return trace::run_presentation(
            std::env::args_os()
                .nth(2)
                .ok_or("missing capture directory")?
                .into(),
        );
    }
    let window = CollectionsExample::new()?;
    window.set_use_meta_key(cfg!(target_os = "macos"));
    let state = connect(&window);
    match mode.as_deref() {
        Some("--search") => {
            search::setup(&window, &state);
            window.run()?;
        }
        Some(
            mode @ ("--trace" | "--row-heights" | "--loading" | "--typeahead" | "--tab-entry"
            | "--checkbox-entry"),
        ) => trace::run(
            window,
            state,
            std::env::args_os()
                .nth(2)
                .ok_or("missing capture directory")?
                .into(),
            mode,
        )?,
        Some("--loading-probe") => {
            let mode = std::env::args()
                .nth(2)
                .ok_or("missing loading probe state")?;
            let count = match mode.as_str() {
                "initial" => 0,
                "append" | "append-custom" => 2,
                _ => return Err(format!("unrecognized loading probe state {mode}").into()),
            };
            configure(
                &window,
                &state,
                Rows::lazy(Rc::new(LazyRows::new(count, false))),
                Mode::Multiple,
                Style::Checkbox,
            );
            window.invoke_set_reduced_motion(true);
            if mode == "append-custom" {
                window.set_loading_text("Fetching files".into());
            }
            window.set_loading(count == 0);
            window.set_loading_more(count != 0);
            slint::Timer::single_shot(std::time::Duration::from_secs(15), || {
                slint::quit_event_loop().unwrap()
            });
            window.run()?;
        }
        Some("--probe") => {
            configure(
                &window,
                &state,
                Rows::lazy(Rc::new(LazyRows::new(10_000, true))),
                Mode::Multiple,
                Style::Checkbox,
            );
            {
                let mut state = state.borrow_mut();
                let State {
                    model, controller, ..
                } = &mut *state;
                controller.set_selection(
                    model.as_ref().unwrap(),
                    Selection::Keys(["a".to_owned()].into()),
                );
            }
            window.set_selection_revision(window.get_selection_revision().wrapping_add(1));
            slint::Timer::single_shot(std::time::Duration::from_secs(15), || {
                slint::quit_event_loop().unwrap()
            });
            window.run()?;
        }
        Some(other) => return Err(format!("unrecognized option {other}").into()),
        None => {
            let rows = Rc::new(VecModel::from(
                (0..60).map(|i| row(i, true)).collect::<Vec<_>>(),
            ));
            configure(
                &window,
                &state,
                Rows::indexed(ModelRc::from(rows)),
                Mode::Multiple,
                Style::Checkbox,
            );
            measure_rows(&window, &state);
            window.run()?;
        }
    }
    Ok(())
}
