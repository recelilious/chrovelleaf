//! Keyed navigation and filtering for the native menu family.

use crate::collection::{self, Collection, Direction, Input, Model, Modifiers};
use std::time::Instant;

#[derive(Clone, Copy, Debug, Default, Eq, PartialEq)]
pub enum Kind {
    #[default]
    Item,
    Section,
    Submenu,
    Unavailable,
}

pub struct Row<'a> {
    pub key: &'a str,
    pub parent_key: &'a str,
    pub label: &'a str,
    pub search_text: &'a str,
    pub enabled: bool,
    pub kind: Kind,
}

impl Row<'_> {
    fn search_text(&self) -> &str {
        if self.search_text.is_empty() {
            self.label
        } else {
            self.search_text
        }
    }

    fn can_focus(&self) -> bool {
        !self.key.is_empty() && self.enabled && self.kind != Kind::Section
    }
}

struct MenuRows<'a, 'text>(&'a [Row<'text>]);

impl Model for MenuRows<'_, '_> {
    fn len(&self) -> usize {
        self.0.len()
    }

    fn row(&self, index: usize) -> Option<collection::Row> {
        let row = self.0.get(index)?;
        Some(collection::Row {
            key: row.key.to_owned(),
            search_text: row.search_text().to_owned(),
            disabled: !row.can_focus(),
            has_action: false,
        })
    }

    fn index_of(&self, key: &str) -> Option<usize> {
        self.0.iter().position(|row| row.key == key)
    }
}

/// Map the filtered panel to the original row indices. A header is included only when a
/// matching row follows it before the next header in its own panel.
pub fn visible_rows(rows: &[Row<'_>], parent: &str, query: &str) -> Vec<usize> {
    let query = query.to_lowercase();
    visible_rows_by(rows, parent, |text| text.to_lowercase().contains(&query))
}

pub fn visible_rows_by(
    rows: &[Row<'_>],
    parent: &str,
    matches: impl Fn(&str) -> bool,
) -> Vec<usize> {
    let mut visible = Vec::new();
    let mut header = None;
    for (index, row) in rows
        .iter()
        .enumerate()
        .filter(|(_, row)| row.parent_key == parent)
    {
        if row.kind == Kind::Section {
            header = Some(index);
        } else if matches(row.search_text()) {
            visible.extend(header.take());
            visible.push(index);
        }
    }
    visible
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Movement<'a> {
    First,
    Last,
    Next,
    Previous,
    Keep,
    Search(&'a str),
}

/// Resolve a key in the currently displayed panel. Navigation can either wrap or clamp.
pub fn navigate<'a>(
    rows: &[Row<'a>],
    key: &str,
    movement: Movement<'_>,
    wrap: bool,
) -> Option<&'a str> {
    let model = MenuRows(rows);
    let mut collection = Collection::default();
    collection.focus_key(&model, key);
    let position = collection.focused_index();
    let (direction, wrap_to) = match movement {
        Movement::First => (Direction::First, None),
        Movement::Last => (Direction::Last, None),
        Movement::Keep if position.is_some() => return position.map(|index| rows[index].key),
        Movement::Keep => (Direction::First, None),
        Movement::Next => (Direction::Next, Some(Direction::First)),
        Movement::Previous => (Direction::Previous, Some(Direction::Last)),
        Movement::Search(input) => {
            return model
                .search(input, position.unwrap_or(0))
                .map(|index| rows[index].key);
        }
    };
    let now = Instant::now();
    collection.apply(
        &model,
        Input::Navigate(direction, Modifiers::default()),
        now,
    );
    if let Some(direction) = wrap_to.filter(|_| wrap && collection.focused_index() == position) {
        collection.apply(
            &model,
            Input::Navigate(direction, Modifiers::default()),
            now,
        );
    }
    collection.focused_index().map(|index| rows[index].key)
}

/// Connects the exported `MenuLogic` global to this crate's native menu model helpers.
///
/// Re-export `MenuLogic`, `MenuRow`, `MenuRowKind` and `MenuMovement` from the
/// application's root Slint file. Bring the generated row and enum types into
/// scope where you call `chrovelleaf::install_menu_logic!(window.global::<MenuLogic>())`.
/// If you rename the Slint exports, pass the generated row, kind and movement
/// types explicitly as the second, third and fourth arguments:
/// `chrovelleaf::install_menu_logic!(logic, MaterialRow, MaterialKind, MaterialMovement)`.
/// Install once per window. Handlers on the public callbacks, such as
/// `on_visible_rows`, take precedence regardless of registration order.
#[macro_export]
macro_rules! install_menu_logic {
    ($global:expr $(,)?) => {
        $crate::install_menu_logic!($global, MenuRow, MenuRowKind, MenuMovement)
    };
    ($global:expr, $menu_row:ty, $row_kind:ty, $menu_movement:ty $(,)?) => {{
        use ::slint::{Model, ModelExt, ModelRc, SharedString, VecModel};
        use $crate::menus::{self, Kind, Movement, Row};

        fn tracked_rows(model: &ModelRc<$menu_row>) -> impl Iterator<Item = $menu_row> + '_ {
            // A snapshot computed in a Slint binding must follow edits to the same source model.
            model.model_tracker().track_row_count_changes();
            (0..model.row_count()).map_while(move |index| model.row_data_tracked(index))
        }

        fn model_row(row: &$menu_row) -> Row<'_> {
            Row {
                key: row.key.as_str(),
                parent_key: row.parent_key.as_str(),
                label: row.label.as_str(),
                search_text: row.search_text.as_str(),
                enabled: row.enabled,
                kind: match row.kind {
                    <$row_kind>::Item => Kind::Item,
                    <$row_kind>::Section => Kind::Section,
                    <$row_kind>::Submenu => Kind::Submenu,
                    <$row_kind>::Unavailable => Kind::Unavailable,
                },
            }
        }

        let logic = $global;
        logic.on_default_visible_rows(|model, parent, query| {
            let rows: Vec<_> = tracked_rows(&model).collect();
            let model: Vec<_> = rows.iter().map(model_row).collect();
            let visible = menus::visible_rows(&model, parent.as_str(), query.as_str());
            ModelRc::new(VecModel::from(
                visible
                    .into_iter()
                    .map(|index| rows[index].clone())
                    .collect::<Vec<_>>(),
            ))
        });
        logic.on_default_index_of(|rows, key| {
            tracked_rows(&rows)
                .position(|row| row.key == key)
                .map_or(-1, |index| index as i32)
        });
        logic.on_default_navigate(|model, key, movement, query, wrap| {
            let rows: Vec<_> = model.iter().collect();
            let model: Vec<_> = rows.iter().map(model_row).collect();
            let movement = match movement {
                <$menu_movement>::First => Movement::First,
                <$menu_movement>::Last => Movement::Last,
                <$menu_movement>::Next => Movement::Next,
                <$menu_movement>::Previous => Movement::Previous,
                <$menu_movement>::Keep => Movement::Keep,
                <$menu_movement>::Search => Movement::Search(query.as_str()),
            };
            SharedString::from(
                menus::navigate(&model, key.as_str(), movement, wrap).unwrap_or_default(),
            )
        });
        logic.on_default_contains_key(|keys, key| keys.iter().any(|candidate| candidate == key));
        logic.on_default_toggle_key(|keys, key| {
            let mut keys: Vec<_> = keys.iter().collect();
            if let Some(index) = keys.iter().position(|candidate| *candidate == key) {
                keys.remove(index);
            } else {
                keys.push(key);
            }
            ModelRc::new(VecModel::from(keys))
        });
    }};
}

#[cfg(test)]
mod tests {
    use super::*;

    fn row(key: &str, enabled: bool, kind: Kind) -> Row<'_> {
        Row {
            key,
            parent_key: "",
            label: key,
            search_text: "",
            enabled,
            kind,
        }
    }

    #[test]
    fn filters_headers_within_each_parent_and_keeps_disabled_matching_rows() {
        let mut child = row("Marble child", true, Kind::Item);
        child.parent_key = "branch";
        let rows = [
            row("Stone", false, Kind::Section),
            row("Granite", true, Kind::Item),
            row("Wood", false, Kind::Section),
            child,
            row("Maple", false, Kind::Item),
            row("Metal", false, Kind::Section),
        ];
        assert_eq!(visible_rows(&rows, "", "APL"), [2, 4]);
        assert_eq!(visible_rows(&rows, "branch", "mar"), [3]);
        assert!(visible_rows(&rows, "", "mar").is_empty());
        assert_eq!(visible_rows(&rows, "", ""), [0, 1, 2, 4]);
    }

    #[test]
    fn traversal_skips_disabled_and_headers_but_can_enter_unavailable_help() {
        let rows = [
            row("header", true, Kind::Section),
            row("edit", true, Kind::Item),
            row("erase", false, Kind::Item),
            row("export", true, Kind::Unavailable),
        ];
        assert_eq!(
            navigate(&rows, "edit", Movement::Next, true),
            Some("export")
        );
        assert_eq!(
            navigate(&rows, "export", Movement::Next, true),
            Some("edit")
        );
        assert_eq!(
            navigate(&rows, "export", Movement::Next, false),
            Some("export")
        );
        assert_eq!(
            navigate(&rows, "erase", Movement::Keep, false),
            Some("edit")
        );
        assert_eq!(
            navigate(&rows, "edit", Movement::Search("E"), true),
            Some("edit")
        );
        assert_eq!(
            navigate(&rows, "edit", Movement::Search("EX"), true),
            Some("export")
        );
        assert_eq!(
            navigate(&rows, "export", Movement::Search("eras"), true),
            None
        );
    }
}
