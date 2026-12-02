//! Keyed collection interaction independent of the consumer's UI and model implementation.

use std::{
    collections::HashSet,
    ops::Range,
    time::{Duration, Instant},
};

/// The parts of a row needed for navigation.
pub struct Row {
    pub key: String,
    pub search_text: String,
    pub disabled: bool,
    pub has_action: bool,
}

/// A host model with unique nonempty keys. Indexed data can be computed lazily.
pub trait Model {
    fn len(&self) -> usize;

    fn row(&self, index: usize) -> Option<Row>;

    fn is_empty(&self) -> bool {
        self.len() == 0
    }

    /// Override when the model can look up a key without scanning.
    fn index_of(&self, key: &str) -> Option<usize> {
        (0..self.len()).find(|&index| self.row(index).is_some_and(|row| row.key == key))
    }

    /// Override for locale-specific collation or an indexed search. Start at `start` and wrap.
    fn search(&self, prefix: &str, start: usize) -> Option<usize> {
        let prefix = prefix.to_lowercase();
        (start..self.len()).chain(0..start).find(|&index| {
            self.row(index).is_some_and(|row| {
                !row.disabled && row.search_text.to_lowercase().starts_with(&prefix)
            })
        })
    }
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum Mode {
    #[default]
    None,
    Single,
    Multiple,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum Style {
    #[default]
    Checkbox,
    Highlight,
}

#[derive(Clone, Copy, Debug, Default)]
pub struct Options {
    pub mode: Mode,
    pub style: Style,
    pub disallow_empty: bool,
}

/// Select-all represents every enabled row, including rows added by the host.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Selection {
    Keys(HashSet<String>),
    AllExcept(HashSet<String>),
}

impl Default for Selection {
    fn default() -> Self {
        Self::Keys(HashSet::new())
    }
}

impl Selection {
    /// Tests membership for an existing, enabled row. Check the model before
    /// querying keys that may be stale or point to disabled rows.
    pub fn contains(&self, key: &str) -> bool {
        match self {
            Self::Keys(keys) => keys.contains(key),
            Self::AllExcept(keys) => !keys.contains(key),
        }
    }
}

#[derive(Clone, Copy, Debug, Default)]
pub struct Modifiers {
    pub extend: bool,
    pub toggle: bool,
}

#[derive(Clone, Copy, Debug)]
pub enum Direction {
    Previous,
    Next,
    First,
    Last,
    PageUp(usize),
    PageDown(usize),
}

pub enum Input<'a> {
    EnterView,
    LeaveView,
    Navigate(Direction, Modifiers),
    Search(&'a str),
    SelectAll,
    Clear,
    SelectKey(Modifiers),
    EnterDown(Modifiers),
    EnterUp,
    PointerDown(usize, &'a str, Modifiers),
    PointerUp(&'a str),
    PointerCancel,
    Checkbox(usize, &'a str),
    DoubleClick(usize, &'a str),
    AccessibleDefault(usize, &'a str),
}

#[derive(Debug, Default, PartialEq, Eq)]
pub struct Change {
    pub handled: bool,
    pub selection_changed: bool,
    pub action: Option<String>,
}

#[derive(Default)]
pub struct Collection {
    options: Options,
    selected: Selection,
    focused: Option<(usize, String)>,
    anchor: Option<String>,
    range: Option<ExtendRange>,
    pointer_action: Option<String>,
    enter_action: Option<String>,
    search: String,
    last_search: Option<Instant>,
}

struct ExtendRange {
    anchor: usize,
    end: Option<usize>,
}

impl Collection {
    pub fn new(options: Options) -> Self {
        Self {
            options,
            ..Self::default()
        }
    }

    pub fn selection(&self) -> &Selection {
        &self.selected
    }

    pub fn focused_index(&self) -> Option<usize> {
        self.focused.as_ref().map(|(index, _)| *index)
    }

    pub fn focused_key(&self) -> Option<&str> {
        self.focused.as_ref().map(|(_, key)| key.as_str())
    }

    /// Move logical focus to an enabled model item without modifying selection.
    pub fn focus_key(&mut self, model: &impl Model, key: &str) -> bool {
        let Some(target) = model.index_of(key).and_then(|index| enabled(model, index)) else {
            return false;
        };
        self.focused = Some(target);
        self.enter_action = None;
        true
    }

    /// Replace host-controlled options, normalize selection, and retain valid focus.
    pub fn set_options(&mut self, model: &impl Model, options: Options) {
        self.options = options;
        self.reconcile(model);
    }

    /// Replace host-controlled selection without returning a user input event.
    pub fn set_selection(&mut self, model: &impl Model, selection: Selection) {
        self.selected = selection;
        self.reconcile(model);
    }

    /// Call after the host mutates or replaces the model, including equal-length reorders.
    pub fn reconcile(&mut self, model: &impl Model) {
        self.range = None;
        self.anchor = None;
        self.pointer_action = None;
        self.enter_action = None;
        self.search.clear();
        if let Some((index, key)) = self.focused.take() {
            self.focused = model
                .index_of(&key)
                .and_then(|new_index| enabled(model, new_index))
                .or_else(|| seek(model, index.min(model.len())..model.len()))
                .or_else(|| seek(model, (0..index.min(model.len())).rev()));
        }

        match &mut self.selected {
            Selection::Keys(keys) => keys.retain(|key| {
                model
                    .index_of(key)
                    .and_then(|index| enabled(model, index))
                    .is_some()
            }),
            Selection::AllExcept(exceptions) => {
                exceptions.retain(|key| model.index_of(key).is_some())
            }
        }
        match self.options.mode {
            Mode::None => self.selected = Selection::default(),
            Mode::Single => {
                if let Some((_, key)) = self.first_selected(model) {
                    self.replace(&key);
                } else {
                    self.selected = Selection::default();
                }
            }
            Mode::Multiple => {}
        }
    }

    pub fn apply(&mut self, model: &impl Model, input: Input<'_>, now: Instant) -> Change {
        let mut result = Change {
            handled: true,
            ..Change::default()
        };
        match input {
            Input::EnterView => {
                if self.focused.is_none() {
                    self.focused = self
                        .first_selected(model)
                        .or_else(|| seek(model, 0..model.len()));
                }
                if self.options.style == Style::Highlight && !self.any_selected(model) {
                    if let Some((_, key)) = self.focused.clone() {
                        result.selection_changed = self.replace(&key);
                    }
                }
            }
            Input::LeaveView => {
                self.enter_action = None;
                self.pointer_action = None;
                self.search.clear();
            }
            Input::Navigate(direction, modifiers) => {
                if let Some((index, key)) = self.destination(model, direction) {
                    let boundary = matches!(direction, Direction::First | Direction::Last);
                    let extend = modifiers.extend && (!boundary || modifiers.toggle);
                    let replace =
                        self.options.style == Style::Highlight && (boundary || !modifiers.toggle);
                    if self.focused_index() != Some(index) {
                        self.enter_action = None;
                    }
                    self.focused = Some((index, key.clone()));
                    result.selection_changed = if self.options.mode == Mode::Multiple && extend {
                        self.extend(model, index, &key)
                    } else {
                        replace && self.replace(&key)
                    };
                }
            }
            Input::Search(text) => {
                result = self.typeahead(model, text, now);
            }
            Input::SelectAll => {
                result.handled = self.options.mode == Mode::Multiple;
                if result.handled && seek(model, 0..model.len()).is_some() {
                    result.selection_changed = self.assign(Selection::AllExcept(HashSet::new()));
                }
            }
            Input::Clear => {
                result.handled = !self.options.disallow_empty && self.any_selected(model);
                if result.handled {
                    result.selection_changed = self.assign(Selection::default());
                }
            }
            Input::SelectKey(modifiers) => {
                if let Some((index, key)) = self.focused.clone() {
                    result.selection_changed = self.select(model, index, &key, modifiers);
                }
            }
            Input::EnterDown(modifiers) => {
                if let Some((index, key)) = self.focused.clone() {
                    if let Some(row) = model.row(index) {
                        if row.has_action {
                            if self.has_primary(model, &row)
                                || self.options.style == Style::Highlight
                            {
                                self.enter_action = Some(key);
                            }
                        } else {
                            result.selection_changed = self.select(model, index, &key, modifiers);
                        }
                    }
                }
            }
            Input::EnterUp => {
                let pending = self.enter_action.take();
                if pending.as_deref() == self.focused_key() {
                    result.action = pending;
                }
            }
            Input::PointerDown(index, key, modifiers) => {
                self.pointer_action = None;
                if let Some(row) = model
                    .row(index)
                    .filter(|row| row.key == key && !row.disabled)
                {
                    self.focused = Some((index, row.key.clone()));
                    self.enter_action = None;
                    if self.has_primary(model, &row) {
                        self.pointer_action = Some(row.key);
                    } else {
                        result.selection_changed = self.select(model, index, key, modifiers);
                    }
                }
            }
            Input::PointerUp(key) => {
                result.action = self.pointer_action.take().filter(|pending| pending == key);
            }
            Input::PointerCancel => self.pointer_action = None,
            Input::Checkbox(index, key) | Input::AccessibleDefault(index, key) => {
                if let Some(row) = model
                    .row(index)
                    .filter(|row| row.key == key && !row.disabled)
                {
                    self.focused = Some((index, row.key.clone()));
                    self.enter_action = None;
                    if matches!(input, Input::AccessibleDefault(..))
                        && self.has_primary(model, &row)
                    {
                        result.action = Some(row.key);
                    } else if self.options.mode != Mode::None {
                        result.selection_changed = self.toggle(model, &row.key);
                    }
                }
            }
            Input::DoubleClick(index, key) => {
                if self.options.style == Style::Highlight
                    && self.options.mode != Mode::None
                    && model
                        .row(index)
                        .is_some_and(|row| row.key == key && !row.disabled && row.has_action)
                {
                    result.action = Some(key.to_owned());
                }
            }
        }
        result
    }

    fn has_primary(&self, model: &impl Model, row: &Row) -> bool {
        row.has_action
            && (self.options.mode == Mode::None
                || (self.options.style == Style::Checkbox && !self.any_selected(model)))
    }

    fn any_selected(&self, model: &impl Model) -> bool {
        match &self.selected {
            Selection::Keys(keys) => !keys.is_empty(),
            Selection::AllExcept(exceptions) if exceptions.is_empty() => true,
            Selection::AllExcept(_) => self.first_selected(model).is_some(),
        }
    }

    fn first_selected(&self, model: &impl Model) -> Option<(usize, String)> {
        match &self.selected {
            Selection::Keys(keys) => keys
                .iter()
                .filter_map(|key| model.index_of(key))
                .filter_map(|index| enabled(model, index))
                .min_by_key(|(index, _)| *index),
            Selection::AllExcept(keys) => (0..model.len())
                .filter_map(|index| enabled(model, index))
                .find(|(_, key)| !keys.contains(key)),
        }
    }

    fn destination(&self, model: &impl Model, direction: Direction) -> Option<(usize, String)> {
        let len = model.len();
        if len == 0 {
            return None;
        }
        let index = self.focused_index().filter(|&index| index < len);
        match direction {
            Direction::Previous => seek(model, (0..index.unwrap_or(len)).rev()),
            Direction::Next => seek(model, index.map_or(0, |index| index + 1)..len),
            Direction::First => seek(model, 0..len),
            Direction::Last => seek(model, (0..len).rev()),
            Direction::PageUp(page) => {
                let first = index.unwrap_or(0).saturating_sub(page);
                seek(model, (0..=first).rev())
                    .or_else(|| seek(model, first + 1..index.unwrap_or(len)))
            }
            Direction::PageDown(page) => {
                let last = index.unwrap_or(0).saturating_add(page).min(len - 1);
                seek(model, last..len)
                    .or_else(|| seek(model, (index.map_or(0, |i| i + 1)..last).rev()))
            }
        }
    }

    fn typeahead(&mut self, model: &impl Model, text: &str, now: Instant) -> Change {
        if !self
            .last_search
            .is_some_and(|last| now.saturating_duration_since(last) < Duration::from_secs(1))
        {
            self.search.clear();
        }
        if text.is_empty()
            || text
                .chars()
                .any(|ch| ch.is_control() || ('\u{e000}'..='\u{f8ff}').contains(&ch))
            || (self.search.is_empty() && text == " ")
        {
            return Change::default();
        }
        self.search.push_str(text);
        self.last_search = Some(now);
        let start = self.focused_index().unwrap_or(0).min(model.len());
        if let Some((index, key)) = model
            .search(&self.search, start)
            .and_then(|index| enabled(model, index))
        {
            if self.focused_index() != Some(index) {
                self.enter_action = None;
            }
            self.focused = Some((index, key));
            return Change {
                handled: true,
                ..Change::default()
            };
        }
        let handled = text == " ";
        if !handled {
            self.search.clear();
        }
        Change {
            handled,
            ..Change::default()
        }
    }

    fn select(
        &mut self,
        model: &impl Model,
        index: usize,
        key: &str,
        modifiers: Modifiers,
    ) -> bool {
        match self.options.mode {
            Mode::None => false,
            Mode::Single => self.toggle(model, key),
            Mode::Multiple if modifiers.extend => self.extend(model, index, key),
            Mode::Multiple if self.options.style == Style::Checkbox || modifiers.toggle => {
                self.toggle(model, key)
            }
            Mode::Multiple => self.replace(key),
        }
    }

    fn assign(&mut self, selection: Selection) -> bool {
        self.anchor = None;
        self.range = None;
        if self.selected == selection {
            return false;
        }
        self.selected = selection;
        true
    }

    fn replace(&mut self, key: &str) -> bool {
        if self.options.mode == Mode::None {
            return false;
        }
        let changed = self.assign(Selection::Keys(HashSet::from([key.to_owned()])));
        self.anchor = Some(key.to_owned());
        changed
    }

    fn toggle(&mut self, model: &impl Model, key: &str) -> bool {
        if self.options.mode == Mode::Single && !self.selected.contains(key) {
            return self.replace(key);
        }
        if self.options.disallow_empty && self.selected.contains(key) {
            let has_another = match &self.selected {
                Selection::Keys(keys) => keys.len() > 1,
                Selection::AllExcept(keys) => (0..model.len())
                    .filter_map(|index| enabled(model, index))
                    .any(|(_, other)| other != key && !keys.contains(&other)),
            };
            if !has_another {
                return false;
            }
        }
        let keys = match &mut self.selected {
            Selection::Keys(keys) | Selection::AllExcept(keys) => keys,
        };
        if !keys.remove(key) {
            keys.insert(key.to_owned());
        }
        self.range = None;
        self.anchor = Some(key.to_owned());
        true
    }

    fn extend(&mut self, model: &impl Model, index: usize, key: &str) -> bool {
        if matches!(self.selected, Selection::AllExcept(_)) {
            return self.replace(key);
        }
        let range = self.range.get_or_insert_with(|| ExtendRange {
            anchor: self
                .anchor
                .as_deref()
                .and_then(|key| model.index_of(key))
                .unwrap_or(index),
            end: None,
        });
        let next = covered_range(range.anchor, index);
        let previous = range
            .end
            .map_or(0..0, |end| covered_range(range.anchor, end));
        let Selection::Keys(keys) = &mut self.selected else {
            unreachable!()
        };
        let mut changed = false;
        for (_, key) in outside(&previous, &next).filter_map(|i| enabled(model, i)) {
            changed |= keys.remove(&key);
        }
        for (_, key) in outside(&next, &previous).filter_map(|i| enabled(model, i)) {
            changed |= keys.insert(key);
        }
        range.end = Some(index);
        changed
    }
}

fn covered_range(anchor: usize, end: usize) -> Range<usize> {
    anchor.min(end)..anchor.max(end) + 1
}

fn outside(range: &Range<usize>, excluded: &Range<usize>) -> impl Iterator<Item = usize> {
    (range.start..range.end.min(excluded.start)).chain(range.start.max(excluded.end)..range.end)
}

fn enabled(model: &impl Model, index: usize) -> Option<(usize, String)> {
    model
        .row(index)
        .filter(|row| !row.disabled)
        .map(|row| (index, row.key))
}

fn seek(model: &impl Model, mut indices: impl Iterator<Item = usize>) -> Option<(usize, String)> {
    indices.find_map(|index| enabled(model, index))
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Items(Vec<(&'static str, &'static str, bool, bool)>);

    impl Model for Items {
        fn len(&self) -> usize {
            self.0.len()
        }

        fn row(&self, index: usize) -> Option<Row> {
            self.0
                .get(index)
                .map(|&(key, text, disabled, has_action)| Row {
                    key: key.into(),
                    search_text: text.into(),
                    disabled,
                    has_action,
                })
        }
    }

    fn fixture() -> (Items, Collection, Instant) {
        (
            Items(vec![
                ("a", "Alpine", false, true),
                ("b", "Bee", true, false),
                ("c", "Café au lait", false, false),
                ("d", "Café noir", false, false),
                ("e", "Echo", false, false),
            ]),
            Collection::new(Options {
                mode: Mode::Multiple,
                ..Options::default()
            }),
            Instant::now(),
        )
    }

    fn keys(collection: &Collection, keys: &[&str]) {
        assert_eq!(
            *collection.selection(),
            Selection::Keys(keys.iter().map(|key| key.to_string()).collect())
        );
    }

    #[test]
    fn keeps_keys_on_reorder_and_moves_focus_after_removal() {
        let (mut items, mut collection, now) = fixture();
        collection.set_selection(&items, Selection::Keys(["a".into(), "c".into()].into()));
        assert!(collection.focus_key(&items, "c"));
        items.0.rotate_left(2);
        collection.reconcile(&items);
        assert_eq!(collection.focused_index(), Some(0));
        assert_eq!(collection.focused_key(), Some("c"));
        keys(&collection, &["a", "c"]);

        // An event queued against the old index must not select the replacement row.
        assert!(
            !collection
                .apply(
                    &items,
                    Input::PointerDown(2, "c", Modifiers::default()),
                    now
                )
                .selection_changed
        );
        items.0.remove(0);
        collection.reconcile(&items);
        assert_eq!(collection.focused_key(), Some("d"));
        keys(&collection, &["a"]);
        items.0[0].2 = true;
        collection.reconcile(&items);
        assert_eq!(collection.focused_key(), Some("e"));
    }

    #[test]
    fn checks_press_order_and_cancels_armed_actions() {
        let (items, mut collection, now) = fixture();
        let mods = Modifiers::default();
        assert_eq!(
            collection
                .apply(&items, Input::PointerDown(0, "a", mods), now)
                .action,
            None
        );
        collection.apply(&items, Input::PointerCancel, now);
        assert_eq!(
            collection.apply(&items, Input::PointerUp("a"), now).action,
            None
        );
        collection.apply(&items, Input::PointerDown(0, "a", mods), now);
        assert_eq!(
            collection
                .apply(&items, Input::PointerUp("a"), now)
                .action
                .as_deref(),
            Some("a")
        );
        assert!(
            collection
                .apply(&items, Input::Checkbox(0, "a"), now)
                .selection_changed
        );
        collection.apply(&items, Input::EnterDown(mods), now);
        assert_eq!(collection.apply(&items, Input::EnterUp, now).action, None);
        collection.apply(&items, Input::Clear, now);
        collection.apply(&items, Input::EnterDown(mods), now);
        collection.apply(&items, Input::Navigate(Direction::Next, mods), now);
        assert_eq!(collection.focused_key(), Some("c"));
        collection.apply(&items, Input::Navigate(Direction::First, mods), now);
        assert_eq!(collection.apply(&items, Input::EnterUp, now).action, None);
        assert!(!collection.apply(&items, Input::Clear, now).handled);
    }

    #[test]
    fn reverses_range_and_replaces_select_all_with_a_single_anchor() {
        let (items, mut collection, now) = fixture();
        collection.apply(&items, Input::Checkbox(0, "a"), now);
        let extend = Modifiers {
            extend: true,
            toggle: false,
        };
        collection.apply(&items, Input::Navigate(Direction::PageDown(3), extend), now);
        keys(&collection, &["a", "c", "d"]);
        collection.apply(&items, Input::Navigate(Direction::Previous, extend), now);
        keys(&collection, &["a", "c"]);
        collection.apply(&items, Input::Navigate(Direction::Previous, extend), now);
        keys(&collection, &["a"]);
        assert!(
            collection
                .apply(&items, Input::SelectAll, now)
                .selection_changed
        );
        assert!(
            !collection
                .apply(&items, Input::SelectAll, now)
                .selection_changed
        );
        collection.apply(&items, Input::Navigate(Direction::Next, extend), now);
        keys(&collection, &["c"]);
    }

    #[test]
    fn searches_from_focus_wraps_and_expires_without_changing_selection() {
        let (items, mut collection, now) = fixture();
        collection.set_options(
            &items,
            Options {
                mode: Mode::Multiple,
                style: Style::Highlight,
                ..Options::default()
            },
        );
        collection.apply(&items, Input::EnterView, now);
        assert!(collection.focus_key(&items, "e"));
        assert!(collection.apply(&items, Input::Search("CAFÉ"), now).handled);
        assert_eq!(collection.focused_key(), Some("c"));
        let sooner = now + Duration::from_millis(999);
        assert!(collection.apply(&items, Input::Search(" "), sooner).handled);
        assert!(
            collection
                .apply(&items, Input::Search("no"), sooner)
                .handled
        );
        assert_eq!(collection.focused_key(), Some("d"));
        keys(&collection, &["a"]);
        let expired = sooner + Duration::from_secs(1);
        assert!(
            !collection
                .apply(&items, Input::Search(" "), expired)
                .handled
        );
        assert!(
            !collection
                .apply(&items, Input::Search("b"), expired)
                .handled
        );
        assert_eq!(collection.focused_key(), Some("d"));
    }

    #[test]
    fn a_single_selection_can_disallow_empty_and_disabled_targets() {
        let (items, mut collection, now) = fixture();
        collection.set_options(
            &items,
            Options {
                mode: Mode::Single,
                disallow_empty: true,
                ..Options::default()
            },
        );
        assert!(
            collection
                .apply(&items, Input::Checkbox(0, "a"), now)
                .selection_changed
        );
        assert!(
            !collection
                .apply(&items, Input::Checkbox(0, "a"), now)
                .selection_changed
        );
        assert!(
            !collection
                .apply(&items, Input::Checkbox(1, "b"), now)
                .selection_changed
        );
        assert!(!collection.apply(&items, Input::Clear, now).handled);
        assert!(
            collection
                .apply(&items, Input::Checkbox(2, "c"), now)
                .selection_changed
        );
        keys(&collection, &["c"]);
    }
}
