//! Model operations used by the native SideNav, Breadcrumbs and TagGroup delegates.

use std::collections::{HashMap, HashSet};

#[derive(Clone, Default, Debug)]
pub struct Entry {
    pub key: String,
    pub label: String,
    pub disabled: bool,
}

#[derive(Default)]
pub struct SideItem {
    pub entry: Entry,
    pub parent_key: String,
    pub route: String,
    pub header: bool,
}

#[derive(Debug)]
pub struct SideRow {
    pub entry: Entry,
    pub index: usize,
    pub parent: Option<usize>,
    pub depth: usize,
    pub expanded: bool,
    pub current: bool,
    pub current_ancestor: bool,
    pub header: bool,
    pub later_section: bool,
    pub top: f32,
    pub height: f32,
}

pub fn side_layout(
    items: &[SideItem],
    expanded: &[String],
    route: &str,
    rail: bool,
    coarse: bool,
) -> Vec<SideRow> {
    let expanded: HashSet<_> = expanded.iter().map(String::as_str).collect();
    let indices: HashMap<_, _> = items
        .iter()
        .enumerate()
        .map(|(index, item)| (item.entry.key.as_str(), index))
        .collect();
    let parent = |index: usize| {
        indices
            .get(items[index].parent_key.as_str())
            .copied()
            .filter(|parent| *parent < index && !items[*parent].header)
    };
    let current = items
        .iter()
        .position(|item| !item.header && !route.is_empty() && item.route == route);
    let mut ancestors = HashSet::new();
    let mut next = current.and_then(parent);
    while let Some(index) = next {
        ancestors.insert(index);
        next = parent(index);
    }

    let mut rows: Vec<SideRow> = Vec::new();
    let mut row_indices: Vec<Option<usize>> = vec![None; items.len()];
    let density = if coarse { 1.25 } else { 1.0 };
    let mut top = 0.0;
    let mut previous_was_item = false;
    let mut rail_section_start = false;
    for (index, item) in items.iter().enumerate() {
        if item.header && rail {
            rail_section_start = true;
            continue;
        }
        let parent = match parent(index) {
            Some(source_index) => match row_indices[source_index] {
                Some(row_index) if !rail && rows[row_index].expanded => Some(row_index),
                _ => continue,
            },
            None if item.parent_key.is_empty() => None,
            None => continue,
        };
        let later_section = item.header && !rows.is_empty();
        let height = if item.header {
            24.0 + if later_section { 24.0 * density } else { 0.0 }
        } else {
            if rail_section_start {
                // The hidden header still precedes the first item. Between sections the
                // larger section margin covers that item's normal leading margin.
                top += if previous_was_item { 24.0 } else { 6.0 } * density;
                rail_section_start = false;
            } else if previous_was_item {
                top += 6.0 * density;
            }
            32.0 * density
        };
        let mut entry = item.entry.clone();
        entry.disabled |= item.header;
        row_indices[index] = Some(rows.len());
        rows.push(SideRow {
            entry,
            index,
            parent,
            depth: parent.map_or(0, |parent| rows[parent].depth + 1),
            expanded: !rail && expanded.contains(item.entry.key.as_str()),
            current: current == Some(index),
            current_ancestor: ancestors.contains(&index),
            header: item.header,
            later_section,
            top,
            height,
        });
        top += height;
        previous_was_item = !item.header;
    }
    rows
}

/// Advance from `from` without wrapping. At either end there is no match.
pub fn next_enabled(
    len: usize,
    from: i32,
    step: i32,
    mut enabled: impl FnMut(usize) -> bool,
) -> i32 {
    let range = 0..len as i32;
    let mut index = from + step.signum();
    while step != 0 && range.contains(&index) {
        if enabled(index as usize) {
            return index;
        }
        index += step.signum();
    }
    -1
}

pub fn search(entries: &[Entry], from: i32, text: &str) -> i32 {
    let text = text.to_lowercase();
    let start = (from + 1).max(0) as usize;
    let start = start.min(entries.len());
    (start..entries.len())
        .chain(0..start)
        .find(|&i| !entries[i].disabled && entries[i].label.to_lowercase().starts_with(&text))
        .map_or(-1, |index| index as i32)
}

#[doc(hidden)]
pub fn search_side_row(entries: &[Entry], from: i32, text: &str) -> i32 {
    search_side_row_in_locale(entries, from, text, "en-US")
}

#[doc(hidden)]
pub fn search_side_row_in_locale(entries: &[Entry], from: i32, text: &str, locale: &str) -> i32 {
    if text.is_empty() {
        return -1;
    }
    let mut matches = crate::menus::prefix_matcher(text, locale);
    let start = (from.max(0) as usize).min(entries.len());
    (start..entries.len())
        .chain(0..start)
        .find(|&index| !entries[index].disabled && matches(&entries[index].label))
        .map_or(-1, |index| index as i32)
}

pub fn toggle_key(mut keys: Vec<String>, key: String) -> Vec<String> {
    if keys.iter().any(|selected| *selected == key) {
        keys.retain(|selected| *selected != key);
    } else {
        keys.push(key);
    }
    keys
}

#[derive(Debug)]
pub struct TagRow {
    pub entry: Entry,
    pub index: usize,
    pub selected: bool,
    pub row: usize,
    pub left: f32,
    pub top: f32,
    pub width: f32,
}

#[derive(Clone, Copy, Debug)]
pub struct TagOptions {
    pub width: f32,
    pub height: f32,
    pub gap: f32,
    pub show_all: f32,
    pub show_less: f32,
    pub group_action: f32,
    pub max_rows: usize,
    pub expanded: bool,
}

#[derive(Default, Debug, PartialEq)]
pub struct Position {
    pub x: f32,
    pub y: f32,
}

#[derive(Default, Debug)]
pub struct TagArrangement {
    pub tags: Vec<TagRow>,
    pub hidden: usize,
    pub height: f32,
    pub toggle: Position,
    pub action: Position,
}

pub fn tag_layout(
    entries: Vec<Entry>,
    widths: &HashMap<String, f32>,
    selected: &HashSet<String>,
    options: TagOptions,
) -> TagArrangement {
    let available = options.width.max(0.0);
    let row_advance = options.height + options.gap;
    let mut row = 0;
    let mut left = 0.0;
    let mut tags = Vec::with_capacity(entries.len());
    for (index, entry) in entries.into_iter().enumerate() {
        let estimate = || options.height * (1.4 + 0.22 * entry.label.chars().count() as f32);
        let width = widths
            .get(&entry.key)
            .copied()
            .unwrap_or_else(estimate)
            .clamp(0.0, available);
        if left > 0.0 && left + width > available {
            left = 0.0;
            row += 1;
        }
        tags.push(TagRow {
            selected: selected.contains(&entry.key),
            entry,
            index,
            row,
            left,
            top: row as f32 * row_advance,
            width,
        });
        left += width + options.gap;
    }

    let mut count = tags.len();
    let mut hidden = 0;
    if options.max_rows > 0 && count > 0 {
        let row_limit = options.max_rows - 1;
        count = tags.partition_point(|tag| tag.row <= row_limit);
        let action_width = options.group_action.clamp(0.0, available);
        let edge = |count: usize| tags[count - 1].left + tags[count - 1].width + options.gap;
        let last_row = |count: usize| tags[count - 1].row == row_limit;
        let needs_toggle = count < tags.len()
            || (action_width > 0.0 && last_row(count) && edge(count) + action_width > available);
        if needs_toggle {
            let required = options.show_all.clamp(0.0, available)
                + action_width
                + if action_width > 0.0 { options.gap } else { 0.0 };
            while count > 1 && last_row(count) && edge(count) + required > available {
                count -= 1;
            }
            hidden = tags.len() - count;
        }
    }
    if !options.expanded {
        tags.truncate(count);
    }

    (row, left) = tags.last().map_or((0, 0.0), |tag| {
        (tag.row, tag.left + tag.width + options.gap)
    });
    let mut place_button = |width: f32| {
        let width = width.clamp(0.0, available);
        if width == 0.0 {
            return Position::default();
        }
        if left > 0.0 && left + width > available {
            left = 0.0;
            row += 1;
        }
        let position = Position {
            x: left,
            y: row as f32 * row_advance,
        };
        left += width + options.gap;
        position
    };
    let toggle = place_button(if hidden == 0 {
        0.0
    } else if options.expanded {
        options.show_less
    } else {
        options.show_all
    });
    let action = place_button(options.group_action);
    let height = if tags.is_empty() && options.group_action == 0.0 {
        0.0
    } else {
        row as f32 * row_advance + options.height
    };
    TagArrangement {
        tags,
        hidden,
        height,
        toggle,
        action,
    }
}

/// The horizontal tag collection uses model order for every arrow key.
pub fn next_tag(
    len: usize,
    from: i32,
    step: i32,
    wrap: bool,
    mut enabled: impl FnMut(usize) -> bool,
) -> i32 {
    let next = next_enabled(len, from, step, &mut enabled);
    if next >= 0 || !wrap || step == 0 {
        return next;
    }
    let edge = if step > 0 { -1 } else { len as i32 };
    next_enabled(len, edge, step, enabled)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn entry(key: &str) -> Entry {
        Entry {
            key: key.into(),
            label: key.into(),
            disabled: key == "disabled",
        }
    }

    #[test]
    fn rail_keeps_the_section_spacing_used_by_the_reveal_origins() {
        let items = [
            ("Workspace", "", true),
            ("Home", "", false),
            ("Reports", "", false),
            ("Usage", "Reports", false),
            ("Administration", "", true),
            ("disabled", "", false),
            ("Settings", "", false),
        ]
        .map(|(key, parent, header)| SideItem {
            entry: entry(key),
            parent_key: parent.into(),
            header,
            ..Default::default()
        });
        let rail = side_layout(&items, &["Reports".into()], "", true, false);
        assert_eq!(
            rail.iter().map(|row| row.top).collect::<Vec<_>>(),
            [6.0, 44.0, 100.0, 138.0]
        );
        assert!(rail[2].entry.disabled);
        let expanded = side_layout(&items, &["Reports".into()], "", false, false);
        assert_eq!(
            expanded
                .iter()
                .filter(|row| !row.header)
                .map(|row| row.top)
                .collect::<Vec<_>>(),
            [24.0, 62.0, 100.0, 180.0, 218.0]
        );
    }

    #[test]
    fn rail_keeps_current_ancestor_and_restores_the_saved_expansion() {
        let branch = SideItem {
            entry: entry("Reports"),
            ..Default::default()
        };
        let selected = SideItem {
            entry: entry("Usage"),
            parent_key: "Reports".into(),
            route: "/usage".into(),
            header: false,
        };
        let items = [
            branch,
            selected,
            SideItem {
                entry: entry("disabled"),
                ..Default::default()
            },
            SideItem {
                entry: entry("Settings"),
                ..Default::default()
            },
        ];
        let expanded = vec!["Reports".into()];
        let rail = side_layout(&items, &expanded, "/usage", true, false);
        assert_eq!(rail.len(), 3);
        assert!(rail[0].current_ancestor && !rail[0].expanded);
        let restored = side_layout(&items, &expanded, "/usage", false, false);
        assert!(restored[0].expanded);
        assert!(restored[1].current);
        assert_eq!(restored[1].parent, Some(0));
        assert_eq!(restored[1].depth, 1);
        assert_eq!(
            next_enabled(restored.len(), 1, 1, |index| !restored[index]
                .entry
                .disabled),
            3
        );
        assert_eq!(
            search(
                &restored
                    .iter()
                    .map(|row| row.entry.clone())
                    .collect::<Vec<_>>(),
                3,
                "u"
            ),
            1
        );
    }

    #[test]
    fn row_search_skips_disabled_choices_and_preserves_the_public_prefix_helper() {
        let mut entries = [
            Entry {
                key: "a".into(),
                label: "Alpha".into(),
                disabled: false,
            },
            Entry {
                key: "accent".into(),
                label: "Éclair".into(),
                disabled: false,
            },
            Entry {
                key: "plain".into(),
                label: "Eagle".into(),
                disabled: false,
            },
        ];
        assert_eq!(search(&entries, 0, "e"), 2);
        #[cfg(feature = "menu-locale")]
        assert_eq!(search_side_row(&entries, 0, "e"), 1);
        #[cfg(not(feature = "menu-locale"))]
        assert_eq!(search_side_row(&entries, 0, "e"), 2);
        entries[1].disabled = true;
        assert_eq!(search_side_row(&entries, 0, "e"), 2);
        assert_eq!(search_side_row(&entries, 2, "a"), 0);
        assert_eq!(search_side_row(&entries, 2, "q"), -1);
    }

    #[test]
    fn row_search_uses_the_calling_controls_locale() {
        let entries = ["Beta", "Älg", "Atlas"].map(|label| Entry {
            key: label.into(),
            label: label.into(),
            disabled: false,
        });
        #[cfg(feature = "menu-locale")]
        for locale in ["en-US", "", "invalid_locale!"] {
            assert_eq!(
                search_side_row_in_locale(&entries, 0, "a", locale),
                1,
                "{locale}"
            );
        }
        #[cfg(not(feature = "menu-locale"))]
        assert_eq!(search_side_row_in_locale(&entries, 0, "a", "en-US"), 2);
        for locale in ["sv-SE", "de-DE"] {
            assert_eq!(
                search_side_row_in_locale(&entries, 0, "a", locale),
                2,
                "{locale}"
            );
        }
    }

    #[test]
    fn tag_limit_reserves_space_and_expanded_navigation_follows_model_order() {
        let options = TagOptions {
            width: 180.,
            height: 32.,
            gap: 8.,
            show_all: 82.,
            show_less: 72.,
            group_action: 0.,
            max_rows: 1,
            expanded: false,
        };
        let tags = || {
            ["Alpha", "Beta", "disabled", "Delta", "Epsilon"]
                .map(entry)
                .to_vec()
        };
        let widths = tags().into_iter().map(|entry| (entry.key, 68.)).collect();
        let selected = HashSet::from(["Beta".into()]);
        let collapsed = tag_layout(tags(), &widths, &selected, options);
        assert_eq!(collapsed.tags.len(), 1);
        assert_eq!(collapsed.hidden, 4);
        assert_eq!(collapsed.toggle, Position { x: 76., y: 0. });

        let expanded = tag_layout(
            tags(),
            &widths,
            &selected,
            TagOptions {
                expanded: true,
                ..options
            },
        );
        assert_eq!(expanded.hidden, 4);
        assert_eq!(expanded.tags.len(), 5);
        assert!(expanded.tags[1].selected);
        assert_eq!(expanded.tags[0].row, expanded.tags[1].row);
        let next = |from, step, wrap| {
            next_tag(expanded.tags.len(), from, step, wrap, |index| {
                !expanded.tags[index].entry.disabled
            })
        };
        assert_eq!(next(0, 1, true), 1);
        assert_eq!(next(1, 1, true), 3);
        assert_eq!(next(4, 1, true), 0);
        assert_eq!(next(0, -1, true), 4);
        assert_eq!(next(4, 1, false), -1);
        assert_eq!(next_tag(3, 0, 1, true, |_| false), -1);
    }

    #[test]
    fn stable_key_toggle_preserves_order() {
        let keys = toggle_key(vec!["alpha".into(), "beta".into()], "alpha".into());
        assert_eq!(keys, ["beta"]);
        assert_eq!(toggle_key(keys, "alpha".into()), ["beta", "alpha"]);
    }
}

/// Connects the exported `NavigationModel` global to this crate's native model helpers.
/// Re-export the Slint global from your root UI and call this once after making a new window.
#[macro_export]
macro_rules! install_navigation_model {
    ($global:expr) => {{
        use ::slint::{Model, ModelRc, VecModel};
        use $crate::navigation;
        let model = $global;
        model.on_search_character(|text| {
            let mut chars = text.chars();
            chars.next().is_some_and(char::is_alphanumeric) && chars.next().is_none()
        });
        let to_model = |keys: Vec<String>| {
            ModelRc::new(VecModel::from(
                keys.into_iter()
                    .map(::slint::SharedString::from)
                    .collect::<Vec<_>>(),
            ))
        };
        model.on_next_breadcrumb(|items, count, from, step| {
            // Index zero is the root crumb, so use the menu's one-based item indices.
            let index =
                navigation::next_enabled(count.max(0) as usize, from.max(0) - 1, step, |index| {
                    items.row_data(index + 1).is_some_and(|item| !item.disabled)
                });
            if index < 0 {
                -1
            } else {
                index + 1
            }
        });
        model.on_side_layout(|items, keys, route, rail, coarse, _, _| {
            let items: Vec<_> = items
                .iter()
                .map(|item| navigation::SideItem {
                    entry: navigation::Entry {
                        key: item.key.to_string(),
                        label: if item.text_value.is_empty() {
                            item.label
                        } else {
                            item.text_value
                        }
                        .to_string(),
                        disabled: item.disabled,
                    },
                    parent_key: item.parent_key.to_string(),
                    route: item.target.to_string(),
                    header: item.header,
                })
                .collect();
            let keys: Vec<_> = keys.iter().map(|key| key.to_string()).collect();
            ModelRc::new(VecModel::from(
                navigation::side_layout(&items, &keys, &route, rail, coarse)
                    .into_iter()
                    .map(|row| SideNavPlacement {
                        entry: NavigationEntry {
                            key: row.entry.key.into(),
                            label: row.entry.label.into(),
                            disabled: row.entry.disabled,
                        },
                        index: row.index as i32,
                        parent: row.parent.map_or(-1, |index| index as i32),
                        depth: row.depth as i32,
                        expanded: row.expanded,
                        current: row.current,
                        current_ancestor: row.current_ancestor,
                        header: row.header,
                        later_section: row.later_section,
                        top: row.top,
                        height: row.height,
                    })
                    .collect::<Vec<_>>(),
            ))
        });
        model.on_side_rail_tops(|rows, rail| {
            let tops: ::std::collections::HashMap<_, _> =
                rail.iter().map(|row| (row.entry.key, row.top)).collect();
            ModelRc::new(VecModel::from(
                rows.iter()
                    .map(|row| tops.get(&row.entry.key).copied().unwrap_or(-1.0))
                    .collect::<Vec<_>>(),
            ))
        });
        model.on_next_side(|items, from, step| {
            navigation::next_enabled(items.row_count(), from, step, |index| {
                items.row_data(index).is_some_and(|row| !row.entry.disabled)
            })
        });
        model.on_find_side(|items, key, use_current| {
            let available = |row: &SideNavPlacement| !row.entry.disabled;
            let index = if use_current {
                items
                    .iter()
                    .position(|row| available(&row) && row.current)
                    .or_else(|| {
                        items
                            .iter()
                            .enumerate()
                            .filter(|(_, row)| available(row) && row.current_ancestor)
                            .map(|(index, _)| index)
                            .last()
                    })
            } else {
                items
                    .iter()
                    .position(|row| available(&row) && row.entry.key == key)
            };
            index.map_or(-1, |index| index as i32)
        });
        model.on_default_search_side(|items, from, text, locale| {
            let entries: Vec<_> = items
                .iter()
                .map(|row| navigation::Entry {
                    key: row.entry.key.to_string(),
                    label: row.entry.label.to_string(),
                    disabled: row.entry.disabled,
                })
                .collect();
            navigation::search_side_row_in_locale(&entries, from, &text, &locale)
        });
        model.on_toggle_key(move |keys, key| {
            to_model(navigation::toggle_key(
                keys.iter().map(|key| key.to_string()).collect(),
                key.to_string(),
            ))
        });
        model.on_tag_layout(
            |items,
             widths,
             selected,
             width,
             height,
             gap,
             show_all,
             show_less,
             group_action,
             rows,
             expanded,
             _| {
                let entries = items
                    .iter()
                    .map(|tag| navigation::Entry {
                        key: tag.key.to_string(),
                        label: if tag.text_value.is_empty() {
                            tag.label
                        } else {
                            tag.text_value
                        }
                        .to_string(),
                        disabled: tag.disabled,
                    })
                    .collect();
                let widths = widths
                    .iter()
                    .map(|item| (item.key.to_string(), item.width))
                    .collect();
                let selected = selected.iter().map(|key| key.to_string()).collect();
                let layout = navigation::tag_layout(
                    entries,
                    &widths,
                    &selected,
                    navigation::TagOptions {
                        width,
                        height,
                        gap,
                        show_all,
                        show_less,
                        group_action,
                        max_rows: rows.max(0) as usize,
                        expanded,
                    },
                );
                TagLayout {
                    tags: ModelRc::new(VecModel::from(
                        layout
                            .tags
                            .into_iter()
                            .map(|tag| TagPlacement {
                                entry: NavigationEntry {
                                    key: tag.entry.key.into(),
                                    label: tag.entry.label.into(),
                                    disabled: tag.entry.disabled,
                                },
                                index: tag.index as i32,
                                selected: tag.selected,
                                row: tag.row as i32,
                                left: tag.left,
                                top: tag.top,
                                width: tag.width,
                            })
                            .collect::<Vec<_>>(),
                    )),
                    hidden: layout.hidden as i32,
                    height: layout.height,
                    toggle_x: layout.toggle.x,
                    toggle_y: layout.toggle.y,
                    action_x: layout.action.x,
                    action_y: layout.action.y,
                }
            },
        );
        model.on_find_tag(|items, key| {
            items
                .iter()
                .position(|row| !row.entry.disabled && row.entry.key == key)
                .map_or(-1, |index| index as i32)
        });
        model.on_next_tag(|items, from, step, wrap| {
            navigation::next_tag(items.row_count(), from, step, wrap, |index| {
                items.row_data(index).is_some_and(|tag| !tag.entry.disabled)
            })
        });
        model.on_search_tag(|items, from, text| {
            let entries: Vec<_> = items
                .iter()
                .map(|tag| navigation::Entry {
                    key: tag.entry.key.to_string(),
                    label: tag.entry.label.to_string(),
                    disabled: tag.entry.disabled,
                })
                .collect();
            navigation::search(&entries, from, &text)
        });
        model.on_select_tag(move |keys, key, mode| {
            let keys: Vec<_> = keys.iter().map(|key| key.to_string()).collect();
            to_model(match mode {
                TagSelectionMode::None => keys,
                TagSelectionMode::Multiple => navigation::toggle_key(keys, key.to_string()),
                TagSelectionMode::Single
                    if !keys.iter().any(|selected| selected == key.as_str()) =>
                {
                    vec![key.to_string()]
                }
                TagSelectionMode::Single => Vec::new(),
            })
        });
        model.set_installed(true);
    }};
}
