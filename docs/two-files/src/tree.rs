use crate::{CollectionEvent, CollectionIntent, Document, TreeRowData};
use chrovelleaf::collection::{Collection, Direction, Input, Model, Modifiers, Row};

pub(crate) const FOLDER: &str = "workshop";

pub(crate) struct VisibleRows(pub Vec<TreeRowData>);

impl Model for VisibleRows {
    fn len(&self) -> usize {
        self.0.len()
    }

    fn row(&self, index: usize) -> Option<Row> {
        let row = self.0.get(index)?;
        Some(Row {
            key: row.key.to_string(),
            search_text: row.label.to_string(),
            disabled: false,
            has_action: row.key != FOLDER,
        })
    }
}

pub(crate) fn visible_rows(docs: &[Document], expanded: bool) -> VisibleRows {
    let mut rows = vec![TreeRowData {
        key: FOLDER.into(),
        label: "Workshop".into(),
        level: 1,
        has_children: true,
        expanded,
        ..Default::default()
    }];
    if expanded {
        rows.extend(docs.iter().map(|doc| TreeRowData {
            key: doc.key.into(),
            label: doc.name.into(),
            parent_key: FOLDER.into(),
            level: 2,
            ..Default::default()
        }));
    }
    VisibleRows(rows)
}

pub(crate) fn focused_index(nav: &Collection) -> i32 {
    nav.focused_index().map_or(-1, |index| index as i32)
}

pub(crate) fn input(event: &CollectionEvent) -> Input<'_> {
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
