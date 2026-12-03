use std::cell::{Cell, RefCell};
use std::rc::Rc;

use serde::Serialize;
use slint::{Model, ModelRc, VecModel};

use super::Case;
use crate::{TableCellData, TableColumnData, TableRowData, TableTreeProbeWindow, TreeRowData};

pub(super) const ROWS: usize = 1_000_000;
pub(super) const COLUMNS: usize = 512;
pub(super) const SMALL_ROWS: usize = 32;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
pub(super) struct Target {
    pub row: usize,
    pub column: Option<usize>,
}

#[derive(Default, Serialize, Clone, Copy)]
pub(super) struct Reads {
    pub table_rows: u64,
    pub table_cells: u64,
    pub tree_rows: u64,
}

#[derive(Default)]
pub(super) struct Watch {
    pub counts: Cell<Reads>,
    pub target: Cell<Option<Target>>,
    pub row_seen: Cell<bool>,
    pub cell_seen: Cell<bool>,
}

impl Watch {
    pub fn watch(&self, target: Target) {
        self.row_seen.set(false);
        self.cell_seen.set(false);
        self.target.set(Some(target));
    }
}

struct LazyRows(Rc<Watch>);
struct LazyCells(usize, Rc<Watch>);
struct LazyTree(Rc<Watch>);

impl Model for LazyRows {
    type Data = TableRowData;
    fn row_count(&self) -> usize {
        ROWS
    }
    fn row_data(&self, row: usize) -> Option<Self::Data> {
        let mut reads = self.0.counts.get();
        reads.table_rows += 1;
        self.0.counts.set(reads);
        if self
            .0
            .target
            .get()
            .is_some_and(|target| target.column.is_some() && row == target.row)
        {
            self.0.row_seen.set(true);
        }
        (row < ROWS).then(|| table_row(row, Rc::new(LazyCells(row, self.0.clone())).into()))
    }
    fn model_tracker(&self) -> &dyn slint::ModelTracker {
        &()
    }
}

impl Model for LazyCells {
    type Data = TableCellData;
    fn row_count(&self) -> usize {
        COLUMNS
    }
    fn row_data(&self, column: usize) -> Option<Self::Data> {
        let mut reads = self.1.counts.get();
        reads.table_cells += 1;
        self.1.counts.set(reads);
        if self.1.target.get()
            == Some(Target {
                row: self.0,
                column: Some(column),
            })
        {
            self.1.cell_seen.set(true);
        }
        (column < COLUMNS).then(|| cell(self.0, column))
    }
    fn model_tracker(&self) -> &dyn slint::ModelTracker {
        &()
    }
}

impl Model for LazyTree {
    type Data = TreeRowData;
    fn row_count(&self) -> usize {
        ROWS
    }
    fn row_data(&self, row: usize) -> Option<Self::Data> {
        let mut reads = self.0.counts.get();
        reads.tree_rows += 1;
        self.0.counts.set(reads);
        if self.0.target.get() == Some(Target { row, column: None }) {
            self.0.row_seen.set(true);
        }
        (row < ROWS).then(|| TreeRowData {
            level: if row.is_multiple_of(12) { 15 } else { 1 },
            ..node(&format!("n{row}"), &format!("Node {row:07}"))
        })
    }
    fn model_tracker(&self) -> &dyn slint::ModelTracker {
        &()
    }
}

fn cell(row: usize, column: usize) -> TableCellData {
    TableCellData {
        text: format!("R{row:07} C{column:03}").into(),
        editable: column == 1,
        ..Default::default()
    }
}

fn table_row(row: usize, cells: ModelRc<TableCellData>) -> TableRowData {
    TableRowData {
        key: format!("r{row}").into(),
        cells,
        ..Default::default()
    }
}

fn node(key: &str, label: &str) -> TreeRowData {
    TreeRowData {
        key: key.into(),
        label: label.into(),
        level: 1,
        ..Default::default()
    }
}

fn columns(count: usize) -> Rc<VecModel<TableColumnData>> {
    Rc::new(VecModel::from(
        (0..count)
            .map(|column| TableColumnData {
                key: format!("c{column}").into(),
                title: format!("Column {column}").into(),
                offset: if column == 0 {
                    0.
                } else {
                    144. + (column - 1) as f32 * 128.
                },
                width: if column == 0 { 144. } else { 128. },
                min_width: 96.,
                max_width: 220.,
                resizable: true,
                ..Default::default()
            })
            .collect::<Vec<_>>(),
    ))
}

fn apply_width(columns: &VecModel<TableColumnData>, width: f32) {
    let mut end = 0.;
    for index in 0..columns.row_count() {
        let mut column = columns.row_data(index).unwrap();
        column.offset = end;
        if index == 0 {
            column.width = width;
        }
        end += column.width;
        columns.set_row_data(index, column);
    }
}

fn set_expanded(items: &VecModel<TreeRowData>, expanded: bool) {
    let mut root = items.row_data(0).unwrap();
    if root.expanded != expanded {
        root.expanded = expanded;
        items.set_row_data(0, root);
        if expanded {
            items.insert(
                1,
                TreeRowData {
                    parent_key: "root".into(),
                    level: 2,
                    ..node("child", "Child record")
                },
            );
        } else {
            items.remove(1);
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub(super) enum Event {
    WidthStart(String, f32),
    WidthChange(String, f32),
    WidthEnd(String, f32, bool),
    Open(String, String),
    Submit(String, String, String),
    Cancel(String, String),
    Expand(String, bool),
}

pub(super) struct Host {
    pub watch: Rc<Watch>,
    pub events: Rc<RefCell<Vec<Event>>>,
    pub columns: Rc<VecModel<TableColumnData>>,
    pub edit_cells: Rc<VecModel<TableCellData>>,
    pub tree: Rc<VecModel<TreeRowData>>,
}

impl Host {
    pub fn install(window: &TableTreeProbeWindow, case: Case) -> Self {
        let watch = Rc::new(Watch::default());
        let events = Rc::new(RefCell::new(Vec::new()));
        let columns = columns(if case.large() && case.table() {
            COLUMNS
        } else {
            4
        });
        let edit_cells = Rc::new(VecModel::from(
            (0..4).map(|c| cell(0, c)).collect::<Vec<_>>(),
        ));
        let tree = Rc::new(VecModel::from(
            (0..SMALL_ROWS)
                .map(|row| {
                    if row == 0 {
                        TreeRowData {
                            has_children: true,
                            ..node("root", "Root folder")
                        }
                    } else {
                        node(&format!("n{row}"), &format!("Node {row}"))
                    }
                })
                .collect::<Vec<_>>(),
        ));
        window.set_show_table(case.table());
        if case.table() {
            window.set_columns(columns.clone().into());
            if case.large() {
                window.set_table_rows(Rc::new(LazyRows(watch.clone())).into());
            } else {
                let rows = (0..SMALL_ROWS)
                    .map(|row| {
                        let cells = if row == 0 {
                            edit_cells.clone()
                        } else {
                            Rc::new(VecModel::from(
                                (0..4).map(|col| cell(row, col)).collect::<Vec<_>>(),
                            ))
                        };
                        table_row(row, cells.into())
                    })
                    .collect::<Vec<_>>();
                window.set_table_rows(Rc::new(VecModel::from(rows)).into());
            }
        } else if case.large() {
            window.set_tree_items(Rc::new(LazyTree(watch.clone())).into());
        } else {
            window.set_tree_items(tree.clone().into());
        }

        let indexed_columns = columns.clone();
        window.on_column_at(move |offset| {
            let mut low = 0;
            let mut high = indexed_columns.row_count();
            while low < high {
                let mid = low + (high - low) / 2;
                if indexed_columns.row_data(mid).unwrap().offset <= offset {
                    low = mid + 1;
                } else {
                    high = mid;
                }
            }
            low.saturating_sub(1) as i32
        });
        let key_index = |key: &str, prefix, limit| {
            key.strip_prefix(prefix)
                .and_then(|index| index.parse::<usize>().ok())
                .filter(|&index| index < limit)
                .map_or(-1, |index| index as i32)
        };
        let row_limit = if case.large() { ROWS } else { SMALL_ROWS };
        let column_limit = columns.row_count();
        window.on_locate_row(move |key| key_index(&key, 'r', row_limit));
        window.on_locate_column(move |key| key_index(&key, 'c', column_limit));

        let log = events.clone();
        window.on_resize_start(move |key, width| {
            log.borrow_mut()
                .push(Event::WidthStart(key.to_string(), width))
        });
        let log = events.clone();
        let resize_columns = columns.clone();
        window.on_resize_change(move |key, width| {
            log.borrow_mut()
                .push(Event::WidthChange(key.to_string(), width));
            if key == "c0" {
                apply_width(&resize_columns, width);
            }
        });
        let log = events.clone();
        window.on_resize_end(move |key, width, canceled| {
            log.borrow_mut()
                .push(Event::WidthEnd(key.to_string(), width, canceled))
        });
        let log = events.clone();
        window.on_edit_opened(move |row, column| {
            log.borrow_mut()
                .push(Event::Open(row.to_string(), column.to_string()))
        });
        let log = events.clone();
        window.on_edit_canceled(move |row, column| {
            log.borrow_mut()
                .push(Event::Cancel(row.to_string(), column.to_string()))
        });
        let log = events.clone();
        let target_cells = edit_cells.clone();
        window.on_edit_submitted(move |row, column, value| {
            log.borrow_mut().push(Event::Submit(
                row.to_string(),
                column.to_string(),
                value.to_string(),
            ));
            if row == "r0" && column == "c1" {
                let mut cell = target_cells.row_data(1).unwrap();
                cell.text = value;
                target_cells.set_row_data(1, cell);
            }
        });
        let log = events.clone();
        let projected = tree.clone();
        window.on_expand(move |key, expanded| {
            log.borrow_mut()
                .push(Event::Expand(key.to_string(), expanded));
            if key == "root" {
                set_expanded(&projected, expanded);
            }
        });
        Self {
            watch,
            events,
            columns,
            edit_cells,
            tree,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lazy_watch_separates_target_row_and_target_cell() {
        let watch = Rc::new(Watch::default());
        let rows = LazyRows(watch.clone());
        watch.watch(Target {
            row: 900002,
            column: Some(450),
        });
        let row = rows.row_data(900002).unwrap();
        assert!(watch.row_seen.get());
        assert!(!watch.cell_seen.get());
        assert_eq!(row.cells.row_data(450).unwrap().text, "R0900002 C450");
        assert!(watch.cell_seen.get());
    }

    #[test]
    fn width_offsets_and_expanded_projection_are_published() {
        let columns = columns(4);
        apply_width(&columns, 176.);
        assert_eq!(columns.row_data(2).unwrap().offset, 304.);
        let items = VecModel::from(vec![TreeRowData {
            has_children: true,
            ..node("root", "Root")
        }]);
        set_expanded(&items, true);
        assert_eq!(items.row_data(1).unwrap().parent_key, "root");
        set_expanded(&items, false);
        assert_eq!(items.row_count(), 1);
        assert!(!items.row_data(0).unwrap().expanded);
    }
}
