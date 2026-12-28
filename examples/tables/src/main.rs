use chrovelleaf::collection::{
    Collection, Direction, Input, Mode, Model, Modifiers, Options, Row, Selection,
};
use slint::{ComponentHandle, Model as SlintModel, ModelRc, SharedString, VecModel};
use std::{cell::RefCell, collections::HashSet, error::Error, rc::Rc, time::Instant};

mod accessibility;
mod verify;

slint::include_modules!();

const DISABLED_TABLE_INDEX: usize = 1;

trait Selectable {
    fn collection_row(self) -> Row;
}

impl Selectable for TableRowData {
    fn collection_row(self) -> Row {
        Row {
            key: self.key.into(),
            search_text: self.text_value.into(),
            disabled: self.disabled,
            has_action: true,
        }
    }
}

impl Selectable for TreeRowData {
    fn collection_row(self) -> Row {
        Row {
            key: self.key.into(),
            search_text: if self.text_value.is_empty() {
                self.label
            } else {
                self.text_value
            }
            .into(),
            disabled: self.disabled || self.loader,
            has_action: !self.loader,
        }
    }
}

struct Rows<T> {
    items: ModelRc<T>,
    lazy_prefix: Option<&'static str>,
    disabled_keys: Option<HashSet<String>>,
}

impl<T: Selectable + 'static> Model for Rows<T> {
    fn len(&self) -> usize {
        self.items.row_count()
    }

    fn row(&self, index: usize) -> Option<Row> {
        self.items.row_data(index).map(Selectable::collection_row)
    }

    fn index_of(&self, key: &str) -> Option<usize> {
        if let Some(prefix) = self.lazy_prefix {
            let index: usize = key.strip_prefix(prefix)?.parse().ok()?;
            return (index < self.len()).then_some(index);
        }
        (0..self.len()).find(|&index| self.row(index).is_some_and(|row| row.key == key))
    }

    fn selectable_len(&self) -> Option<usize> {
        self.disabled_keys
            .as_ref()
            .map(|disabled| self.len() - disabled.len())
    }
}

impl<T> Default for Rows<T> {
    fn default() -> Self {
        Self {
            items: ModelRc::default(),
            lazy_prefix: None,
            disabled_keys: None,
        }
    }
}

struct State {
    columns: Vec<TableColumnData>,
    table_model: Rows<TableRowData>,
    tree_model: Rows<TreeRowData>,
    records: Vec<TableRowData>,
    tree_nodes: Vec<TreeRowData>,
    expanded: HashSet<String>,
    hidden_selection: HashSet<String>,
    table: Collection,
    tree: Collection,
    events: Vec<serde_json::Value>,
}

impl Default for State {
    fn default() -> Self {
        Self {
            columns: vec![],
            table_model: Rows::default(),
            tree_model: Rows::default(),
            records: vec![],
            tree_nodes: vec![],
            expanded: HashSet::new(),
            hidden_selection: HashSet::new(),
            table: Collection::new(Options {
                mode: Mode::Multiple,
                ..Options::default()
            }),
            tree: Collection::new(Options {
                mode: Mode::Multiple,
                ..Options::default()
            }),
            events: vec![],
        }
    }
}

impl State {
    fn table_header_selection(&self) -> (bool, bool) {
        let Some(disabled) = &self.table_model.disabled_keys else {
            return (false, false);
        };
        let selectable = self.table_model.len() - disabled.len();
        let enabled_keys =
            |keys: &HashSet<String>| keys.len() - keys.intersection(disabled).count();
        let selected = match self.table.selection() {
            Selection::Keys(keys) => enabled_keys(keys),
            Selection::AllExcept(keys) => selectable - enabled_keys(keys),
        };
        (
            selectable > 0 && selected == selectable,
            selected > 0 && selected < selectable,
        )
    }
}

fn input(event: &CollectionEvent) -> Input<'_> {
    use CollectionIntent::*;
    let modifiers = Modifiers {
        extend: event.extend,
        toggle: event.toggle,
    };
    let page = event.page_size.max(1) as usize;
    let index = usize::try_from(event.index).unwrap_or(usize::MAX);
    match event.intent {
        EnterView => Input::EnterView,
        LeaveView => Input::LeaveView,
        Previous => Input::Navigate(Direction::Previous, modifiers),
        Next => Input::Navigate(Direction::Next, modifiers),
        First => Input::Navigate(Direction::First, modifiers),
        Last => Input::Navigate(Direction::Last, modifiers),
        PageUp => Input::Navigate(Direction::PageUp(page), modifiers),
        PageDown => Input::Navigate(Direction::PageDown(page), modifiers),
        Search => Input::Search(&event.text),
        SelectAll => Input::SelectAll,
        Clear => Input::Clear,
        Space => Input::SelectKey(modifiers),
        EnterDown => Input::EnterDown(modifiers),
        EnterUp => Input::EnterUp,
        PointerDown => Input::PointerDown(index, &event.key, modifiers),
        PointerUp => Input::PointerUp(&event.key),
        PointerCancel => Input::PointerCancel,
        Checkbox => Input::Checkbox(index, &event.key),
        DoubleClick => Input::DoubleClick(index, &event.key),
        AccessibleDefault => Input::AccessibleDefault(index, &event.key),
    }
}

fn update_indices(window: &TablesDemo, state: &Rc<RefCell<State>>) {
    let (table_index, tree_index) = {
        let state = state.borrow();
        (state.table.focused_index(), state.tree.focused_index())
    };
    window.set_table_index(table_index.map_or(-1, |index| index as i32));
    window.set_tree_index(tree_index.map_or(-1, |index| index as i32));
    window.set_table_selection_revision(window.get_table_selection_revision().wrapping_add(1));
    window.set_tree_selection_revision(window.get_tree_selection_revision().wrapping_add(1));
}

fn update_table_selection(window: &TablesDemo, state: &Rc<RefCell<State>>) {
    let (all, partial) = state.borrow().table_header_selection();
    window.set_all_selected(all);
    window.set_partial_selection(partial);
}

fn connect(window: &TablesDemo) -> Rc<RefCell<State>> {
    use serde_json::json;

    let state = Rc::new(RefCell::new(State::default()));
    let read = state.clone();
    window.on_table_selected(move |key, _| read.borrow().table.selection().contains(&key));
    let read = state.clone();
    window.on_tree_selected(move |key, _| read.borrow().tree.selection().contains(&key));
    let read = state.clone();
    window.on_column_at(move |offset| {
        read.borrow()
            .columns
            .partition_point(|c| c.offset <= offset)
            .saturating_sub(1) as i32
    });
    let read = state.clone();
    window.on_row_at(move |key| {
        read.borrow()
            .table_model
            .index_of(&key)
            .map_or(-1, |i| i as i32)
    });
    let read = state.clone();
    window.on_row_offset_at(move |offset| {
        read.borrow()
            .records
            .partition_point(|row| row.offset <= offset)
            .saturating_sub(1) as i32
    });
    let read = state.clone();
    window.on_column_key_at(move |key| {
        read.borrow()
            .columns
            .iter()
            .position(|col| col.key == key)
            .map_or(-1, |i| i as i32)
    });
    let read = state.clone();
    window.on_tree_at(move |key| {
        read.borrow()
            .tree_model
            .index_of(&key)
            .map_or(-1, |i| i as i32)
    });
    let shared = state.clone();
    let weak = window.as_weak();
    window.on_table_event(move |event| {
        let change = {
            let mut state = shared.borrow_mut();
            if event.intent == CollectionIntent::SelectAll
                && state.table_model.selectable_len() == Some(0)
            {
                return true;
            }
            let State {
                table,
                table_model,
                events,
                ..
            } = &mut *state;
            let change = table.apply(table_model, input(&event), Instant::now());
            if let Some(key) = &change.action {
                events.push(json!(["table-action", key]));
            }
            change
        };
        if let Some(window) = weak.upgrade() {
            if change.selection_changed {
                update_table_selection(&window, &shared);
            }
            update_indices(&window, &shared);
        }
        change.handled
    });
    let shared = state.clone();
    let weak = window.as_weak();
    window.on_tree_event(move |event| {
        let change = {
            let mut state = shared.borrow_mut();
            let State {
                tree,
                tree_model,
                hidden_selection,
                events,
                ..
            } = &mut *state;
            if event.intent == CollectionIntent::Clear
                || event.intent == CollectionIntent::SelectAll
            {
                hidden_selection.clear();
            }
            let change = tree.apply(tree_model, input(&event), Instant::now());
            if let Some(key) = &change.action {
                events.push(json!(["tree-action", key]));
            }
            change
        };
        if let Some(window) = weak.upgrade() {
            update_indices(&window, &shared);
        }
        change.handled
    });
    let shared = state.clone();
    let weak = window.as_weak();
    window.on_focus_table_row(move |key| {
        {
            let mut state = shared.borrow_mut();
            let State {
                table, table_model, ..
            } = &mut *state;
            table.focus_key(table_model, &key);
        }
        if let Some(window) = weak.upgrade() {
            update_indices(&window, &shared);
        }
    });
    let shared = state.clone();
    let weak = window.as_weak();
    window.on_focus_node(move |key| {
        {
            let mut state = shared.borrow_mut();
            let State {
                tree, tree_model, ..
            } = &mut *state;
            tree.focus_key(tree_model, &key);
        }
        if let Some(window) = weak.upgrade() {
            update_indices(&window, &shared);
        }
    });
    let shared = state.clone();
    let weak = window.as_weak();
    window.on_expand(move |key, expanded| {
        let Some(window) = weak.upgrade() else { return };
        let mut state = shared.borrow_mut();
        state.events.push(json!(["expand", key.as_str(), expanded]));
        if expanded {
            state.expanded.insert(key.to_string());
        } else {
            state.expanded.remove(key.as_str());
        }
        drop(state);
        publish_tree(&window, &shared, Some(&key));
    });
    let shared = state.clone();
    let weak = window.as_weak();
    window.on_sort_request(move |sort| {
        let Some(window) = weak.upgrade() else { return };
        let mut state = shared.borrow_mut();
        state.events.push(json!([
            "sort",
            sort.key.as_str(),
            format!("{:?}", sort.direction)
        ]));
        let column = state
            .columns
            .iter()
            .position(|column| column.key == sort.key)
            .unwrap();
        if state.table_model.lazy_prefix.is_none() {
            state.records.sort_by(|left, right| {
                let a = left.cells.row_data(column).unwrap_or_default().text;
                let b = right.cells.row_data(column).unwrap_or_default().text;
                if sort.direction == TableSortDirection::Descending {
                    b.cmp(&a)
                } else {
                    a.cmp(&b)
                }
            });
        }
        drop(state);
        window.set_sorting(sort);
        publish_table(&window, &shared);
    });
    let shared = state.clone();
    window.on_resize_start(move |key, width| {
        shared
            .borrow_mut()
            .events
            .push(json!(["resize-start", key.as_str(), width]))
    });
    let shared = state.clone();
    let weak = window.as_weak();
    window.on_resize_change(move |key, width| {
        let Some(window) = weak.upgrade() else { return };
        let mut state = shared.borrow_mut();
        state
            .events
            .push(json!(["resize-change", key.as_str(), width]));
        if let Some(column) = state.columns.iter_mut().find(|column| column.key == key) {
            column.width = width;
        }
        let mut end = 0.0;
        for column in &mut state.columns {
            column.offset = end;
            end += column.width;
        }
        let columns = state.columns.clone();
        drop(state);
        window.set_columns(model(columns));
    });
    let shared = state.clone();
    window.on_resize_end(move |key, width, canceled| {
        shared
            .borrow_mut()
            .events
            .push(json!(["resize-end", key.as_str(), width, canceled]))
    });
    let shared = state.clone();
    window.on_edit_opened(move |row, column| {
        shared
            .borrow_mut()
            .events
            .push(json!(["edit-open", row.as_str(), column.as_str()]))
    });
    let shared = state.clone();
    window.on_edit_canceled(move |row, column| {
        shared
            .borrow_mut()
            .events
            .push(json!(["edit-cancel", row.as_str(), column.as_str()]))
    });
    let shared = state.clone();
    let weak = window.as_weak();
    window.on_edit_submitted(move |row, column, text| {
        let Some(window) = weak.upgrade() else { return };
        let mut state = shared.borrow_mut();
        state.events.push(json!([
            "edit-submit",
            row.as_str(),
            column.as_str(),
            text.as_str()
        ]));
        let index = state
            .columns
            .iter()
            .position(|candidate| candidate.key == column);
        if let (Some(index), Some(record)) = (
            index,
            state.records.iter_mut().find(|record| record.key == row),
        ) {
            let mut cells: Vec<_> = record.cells.iter().collect();
            if let Some(cell) = cells.get_mut(index) {
                cell.text = text;
            }
            record.cells = model(cells);
        }
        drop(state);
        publish_table(&window, &shared);
    });
    let shared = state.clone();
    let weak = window.as_weak();
    window.on_table_load(move || {
        let Some(window) = weak.upgrade() else { return };
        let mut state = shared.borrow_mut();
        state.events.push(json!(["table-load"]));
        let next = state.records.len() + 1;
        let width = state.columns.len();
        state.records.push(table_record(next, width));
        drop(state);
        window.set_has_more(false);
        publish_table(&window, &shared);
    });
    let shared = state.clone();
    let weak = window.as_weak();
    window.on_tree_load(move |key, generation| {
        let Some(window) = weak.upgrade() else { return };
        let mut state = shared.borrow_mut();
        state
            .events
            .push(json!(["tree-load", key.as_str(), generation]));
        if let Some(loader) = state
            .tree_nodes
            .iter_mut()
            .find(|node| node.key == key && node.loader)
        {
            *loader = node("loaded", &loader.parent_key, "Loaded item", false, false);
        }
        drop(state);
        // A viewport repeater may be materializing this loader while it calls out.
        let shared = shared.clone();
        slint::Timer::single_shot(std::time::Duration::ZERO, move || {
            publish_tree(&window, &shared, None)
        });
    });
    for (name, is_tree) in [("table-drag", false), ("tree-drag", true)] {
        let shared = state.clone();
        let weak = window.as_weak();
        let callback = move |event: TableDrag| {
            let Some(window) = weak.upgrade() else { return };
            let mut state = shared.borrow_mut();
            state.events.push(json!([
                name,
                format!("{:?}", event.phase),
                event.source_key.as_str(),
                event.target_key.as_str(),
                format!("{:?}", event.position)
            ]));
            let moved = event.phase == TableDragPhase::Commit
                && if is_tree {
                    move_node(&mut state.tree_nodes, &event)
                } else {
                    move_record(&mut state.records, &event)
                };
            drop(state);
            if moved && is_tree {
                publish_tree(&window, &shared, None);
            } else if moved {
                publish_table(&window, &shared);
            }
        };
        if is_tree {
            window.on_tree_drag(callback);
        } else {
            window.on_table_drag(callback);
        }
    }
    state
}

fn model<T: Clone + 'static>(values: Vec<T>) -> ModelRc<T> {
    ModelRc::new(VecModel::from(values))
}

fn update_first_column(
    window: &TablesDemo,
    shared: &Rc<RefCell<State>>,
    update: impl FnOnce(&mut TableColumnData),
) {
    let column = {
        let mut state = shared.borrow_mut();
        let column = &mut state.columns[0];
        update(column);
        column.clone()
    };
    window.get_columns().set_row_data(0, column);
}

fn publish_table(window: &TablesDemo, shared: &Rc<RefCell<State>>) {
    let rows = {
        let mut state = shared.borrow_mut();
        if state.table_model.lazy_prefix.is_some() {
            return;
        }
        let State {
            table,
            table_model,
            records,
            ..
        } = &mut *state;
        let live_keys: HashSet<_> = records.iter().map(|row| row.key.as_str()).collect();
        let deleted: Vec<_> = table_model
            .items
            .iter()
            .filter_map(|row| (!live_keys.contains(row.key.as_str())).then_some(row.key))
            .collect();
        table_model.disabled_keys = Some(
            records
                .iter()
                .filter(|row| row.disabled)
                .map(|row| row.key.to_string())
                .collect(),
        );
        table_model.items = model(records.clone());
        table.remove_keys(table_model, deleted.iter().map(|key| key.as_str()));
        table_model.items.clone()
    };
    window.set_rows(rows);
    update_table_selection(window, shared);
    update_indices(window, shared);
}

fn publish_tree(window: &TablesDemo, shared: &Rc<RefCell<State>>, collapse_focus: Option<&str>) {
    let rows = {
        let mut state = shared.borrow_mut();
        if state.tree_model.lazy_prefix.is_some() {
            return;
        }
        let State {
            tree,
            tree_model,
            tree_nodes,
            expanded,
            hidden_selection,
            ..
        } = &mut *state;
        let focus = tree.focused_key().map(str::to_owned);
        let prior_selection = tree.selection().clone();
        let sorted = project_tree(tree_nodes, expanded);
        let visible: HashSet<_> = sorted.iter().map(|node| node.key.to_string()).collect();
        tree_model.items = model(sorted);
        let (mut keys, all) = match prior_selection {
            Selection::Keys(keys) => (keys, false),
            Selection::AllExcept(exclusions) => (exclusions, true),
        };
        keys.extend(hidden_selection.drain());
        hidden_selection.extend(
            tree_nodes
                .iter()
                .map(|node| node.key.as_str())
                .filter(|key| keys.contains(*key) && !visible.contains(*key))
                .map(str::to_owned),
        );
        tree.set_selection(
            tree_model,
            if all {
                Selection::AllExcept(keys)
            } else {
                Selection::Keys(keys)
            },
        );
        if focus.is_some_and(|key| !visible.contains(&key)) {
            if let Some(key) = collapse_focus {
                tree.focus_key(tree_model, key);
            }
        }
        tree_model.items.clone()
    };
    window.set_tree_items(rows);
    update_indices(window, shared);
}

fn project_tree(items: &[TreeRowData], expanded: &HashSet<String>) -> Vec<TreeRowData> {
    use std::collections::HashMap;
    let mut children = HashMap::<&str, Vec<&TreeRowData>>::new();
    for item in items {
        children
            .entry(item.parent_key.as_str())
            .or_default()
            .push(item);
    }
    let mut output = Vec::new();
    let mut agenda = Vec::new();
    if let Some(roots) = children.get("") {
        agenda.extend(roots.iter().rev().map(|&root| (root, 1)));
    }
    while let Some((item, level)) = agenda.pop() {
        let mut data = item.clone();
        data.level = level;
        data.expanded = data.has_children && expanded.contains(data.key.as_str());
        if data.expanded {
            if let Some(children) = children.get(data.key.as_str()) {
                agenda.extend(children.iter().rev().map(|&node| (node, level + 1)));
            }
        }
        output.push(data);
    }
    output
}

fn move_record(items: &mut Vec<TableRowData>, event: &TableDrag) -> bool {
    if event.source_key == event.target_key {
        return false;
    }
    let Some(source) = items.iter().position(|item| item.key == event.source_key) else {
        return false;
    };
    if !items.iter().any(|item| item.key == event.target_key) {
        return false;
    }
    let row = items.remove(source);
    let target = items
        .iter()
        .position(|item| item.key == event.target_key)
        .unwrap();
    items.insert(
        target + usize::from(event.position == TableDropPosition::After),
        row,
    );
    true
}

fn move_node(items: &mut Vec<TreeRowData>, event: &TableDrag) -> bool {
    if event.source_key == event.target_key {
        return false;
    }
    let Some(source) = items.iter().position(|item| item.key == event.source_key) else {
        return false;
    };
    let Some(target) = items
        .iter()
        .find(|item| item.key == event.target_key && !item.loader)
    else {
        return false;
    };
    let destination = if event.position == TableDropPosition::On && target.has_children {
        target.key.clone()
    } else {
        target.parent_key.clone()
    };
    let mut ancestor = destination.clone();
    while !ancestor.is_empty() {
        if ancestor == event.source_key {
            return false;
        }
        ancestor = items
            .iter()
            .find(|item| item.key == ancestor)
            .map_or(SharedString::default(), |item| item.parent_key.clone());
    }
    let mut node = items.remove(source);
    let at = items
        .iter()
        .position(|item| item.key == event.target_key)
        .unwrap();
    node.parent_key = destination;
    items.insert(
        at + usize::from(event.position != TableDropPosition::Before),
        node,
    );
    true
}

fn table_record(index: usize, width: usize) -> TableRowData {
    let labels = [
        "Alpha", "Bravo", "Charlie", "Delta", "Echo", "Foxtrot", "Golf", "Hotel",
    ];
    let label: SharedString = labels
        .get(index)
        .map_or_else(|| format!("Record {index}").into(), |text| (*text).into());
    TableRowData {
        key: format!("r{index}").into(),
        text_value: label.clone(),
        disabled: index == DISABLED_TABLE_INDEX,
        draggable: true,
        cells: ModelRc::new(CellColumns {
            index,
            width,
            label,
        }),
        ..Default::default()
    }
}

struct CellColumns {
    index: usize,
    width: usize,
    label: SharedString,
}

impl SlintModel for CellColumns {
    type Data = TableCellData;
    fn row_count(&self) -> usize {
        self.width
    }
    fn row_data(&self, column: usize) -> Option<Self::Data> {
        (column < self.width).then(|| TableCellData {
            text: match column {
                0 => self.label.clone(),
                1 => format!("{} units", (self.index + 1) * 10).into(),
                2 => {
                    if self.index.is_multiple_of(2) {
                        "Ready".into()
                    } else {
                        "Review".into()
                    }
                }
                _ => format!("Row {} / Column {}", self.index + 1, column + 1).into(),
            },
            editable: column == 1,
            ..Default::default()
        })
    }
    fn model_tracker(&self) -> &dyn slint::ModelTracker {
        &()
    }
}

fn node(key: &str, parent: &str, label: &str, branch: bool, disabled: bool) -> TreeRowData {
    TreeRowData {
        key: key.into(),
        parent_key: parent.into(),
        label: label.into(),
        has_children: branch,
        disabled,
        draggable: true,
        ..Default::default()
    }
}

fn columns(count: usize) -> Vec<TableColumnData> {
    let names = ["Name", "Quantity", "Status", "Location"];
    let mut offset = 0.0;
    (0..count)
        .map(|index| {
            let width = if index == 0 { 144.0 } else { 128.0 };
            let column = TableColumnData {
                key: format!("c{index}").into(),
                title: names.get(index).map_or_else(
                    || format!("Column {}", index + 1).into(),
                    |name| (*name).into(),
                ),
                row_header: index == 0,
                sortable: index < 3,
                resizable: index == 0,
                offset,
                width,
                min_width: 96.0,
                max_width: 220.0,
                ..Default::default()
            };
            offset += width;
            column
        })
        .collect()
}

fn configure(window: &TablesDemo, shared: &Rc<RefCell<State>>) {
    let mut state = shared.borrow_mut();
    *state = State::default();
    state.columns = columns(4);
    state.records = (0..8).map(|index| table_record(index, 4)).collect();
    state.tree_nodes = vec![
        node("docs", "", "Documents", true, false),
        node("reports", "docs", "Reports", true, false),
        node("year", "reports", "Year 2026", false, false),
        node("drafts", "docs", "Drafts", false, false),
        node("archive", "", "Archive", false, true),
        node("photos", "", "Photos", true, false),
        node("travel", "photos", "Travel", false, false),
    ];
    state.expanded.insert("photos".into());
    let columns = model(state.columns.clone());
    drop(state);
    window.set_columns(columns);
    window.set_footer(model(vec![TableRowData {
        key: "footer".into(),
        cells: model(vec![TableCellData {
            text: "Summary".into(),
            ..Default::default()
        }]),
        ..Default::default()
    }]));
    publish_table(window, shared);
    publish_tree(window, shared, None);
}

fn main() -> Result<(), Box<dyn Error>> {
    slint::BackendSelector::new()
        .backend_name("winit".into())
        .renderer_name("software".into())
        .select()?;
    let window = TablesDemo::new()?;
    let state = connect(&window);
    configure(&window, &state);
    let mut args = std::env::args_os().skip(1);
    match args.next().as_deref().and_then(std::ffi::OsStr::to_str) {
        Some("--verify") => verify::run(
            window,
            state,
            args.next().ok_or("missing output directory")?.into(),
        )?,
        Some("--accessibility") => accessibility::run(
            &window,
            &state,
            args.next().ok_or("missing command file")?.into(),
        )?,
        _ => {
            window.on_tree_decoration(|key, _| {
                if key == "drafts" {
                    TreeRowDecoration {
                        status: "*".into(),
                        status_label: "Unsaved changes".into(),
                        ..Default::default()
                    }
                } else {
                    TreeRowDecoration::default()
                }
            });
            window.run()?;
        }
    }
    Ok(())
}
