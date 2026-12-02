//! Keyed navigation and filtering for the native menu family.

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
    let position = rows
        .iter()
        .position(|row| row.key == key && row.can_focus());
    let forward = |range: std::ops::Range<usize>| range.filter(|&index| rows[index].can_focus());
    let len = rows.len();
    let first = || forward(0..len).next();
    let last = || forward(0..len).next_back();
    let next = || forward(position.map_or(0, |index| index + 1)..len).next();
    let previous = || forward(0..position.unwrap_or(len)).next_back();
    let index = match movement {
        Movement::First => first(),
        Movement::Last => last(),
        Movement::Keep => position.or_else(first),
        Movement::Next => next().or_else(|| if wrap { first() } else { position }),
        Movement::Previous => previous().or_else(|| if wrap { last() } else { position }),
        Movement::Search(input) => {
            let prefix = input.to_lowercase();
            let start = position.unwrap_or(0);
            forward(start..len).chain(forward(0..start)).find(|&index| {
                rows[index]
                    .search_text()
                    .to_lowercase()
                    .starts_with(&prefix)
            })
        }
    }?;
    Some(rows[index].key)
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
