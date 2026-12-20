//! Keyed collection interaction independent of the consumer's UI and model implementation.

use std::{
    cell::Cell,
    collections::HashSet,
    ops::Range,
    time::{Duration, Instant},
};

// Only the default index_of reports a scan. This is a cost hint for choosing
// between equivalent walks, never a cached result or a source of row identity.
// Keep the type name so a host's lookup in a different model is not charged
// to the outer model. No row, key or reference to a model survives a call.
thread_local! {
    static LAST_SCAN: Cell<Option<(&'static str, usize)>> = const { Cell::new(None) };
}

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
        let len = self.len();
        let found = (0..len).find(|&index| self.row(index).is_some_and(|row| row.key == key));
        let reads = found.map_or(len, |index| index + 1);
        LAST_SCAN.set(Some((std::any::type_name::<Self>(), reads)));
        found
    }

    /// A filtered model can provide its complete selection universe for select-all.
    fn unfiltered(&self) -> Option<&dyn Model> {
        None
    }

    /// Supply this count when the model maintains it without reading its rows.
    fn selectable_len(&self) -> Option<usize> {
        None
    }

    /// BCP 47 locale for typeahead. Invalid tags fall back to US English.
    /// Return `None` for plain Unicode lowercase matching.
    /// Without the default `menu-locale` feature, search ignores this and uses Unicode lowercase.
    fn search_locale(&self) -> Option<&str> {
        Some("en-US")
    }

    /// Feed an enabled row's search text to the query matcher. Models that
    /// already own the label can borrow it here and avoid constructing a Row.
    fn matches_search(&self, index: usize, matches: &mut dyn FnMut(&str) -> bool) -> bool {
        self.row(index)
            .is_some_and(|row| !row.disabled && matches(&row.search_text))
    }

    /// Match from the focused row, then wrap. Override for an indexed or custom search.
    /// The default collator compares a prefix with the query's UTF-16 length.
    fn search(&self, prefix: &str, start: usize) -> Option<usize> {
        let len = self.len();
        let start = start.min(len);
        let find = |matches: &mut dyn FnMut(&str) -> bool| {
            (start..len).chain(0..start).find(|&index| {
                self.matches_search(index, &mut |text| {
                    (prefix.is_empty() || !text.is_empty()) && matches(text)
                })
            })
        };
        match self.search_locale() {
            Some(locale) => find(&mut crate::menus::prefix_matcher(prefix, locale)),
            None => find(&mut crate::menus::lowercase_prefix_matcher(prefix)),
        }
    }
}

/// Prefix offsets for a measured projection, in logical pixels. Build once per change in
/// row order or geometry, then use indexed lookups while the viewport moves.
pub struct RowOffsets {
    edges: Vec<f32>,
}

impl RowOffsets {
    /// Returns `None` if a height is invalid or its trailing edge cannot be represented.
    pub fn from_heights(heights: impl IntoIterator<Item = f32>) -> Option<Self> {
        let heights = heights.into_iter();
        let mut edges = Vec::with_capacity(heights.size_hint().0.saturating_add(1));
        let mut total = 0.0_f64;
        let mut offset = 0.0_f32;
        edges.push(offset);
        for height in heights {
            total += f64::from(height);
            let next = total as f32;
            if !next.is_finite() || height < 1.0 || next <= offset {
                return None;
            }
            offset = next;
            edges.push(offset);
        }
        Some(Self { edges })
    }

    pub fn len(&self) -> usize {
        self.edges.len() - 1
    }

    pub fn is_empty(&self) -> bool {
        self.len() == 0
    }

    /// A row's leading edge, or the total extent when `index == len()`.
    pub fn offset(&self, index: usize) -> Option<f32> {
        self.edges.get(index).copied()
    }

    /// A row starts at its leading edge and ends just before the next edge.
    /// Offsets outside the extent resolve to the nearest row.
    pub fn index_at(&self, offset: f32) -> Option<usize> {
        let last = self.len().checked_sub(1)?;
        let end = self.edges.partition_point(|edge| *edge <= offset);
        Some(end.saturating_sub(1).min(last))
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
    anchor: Option<(usize, String)>,
    range_end: Option<(usize, String)>,
    pointer_action: Option<String>,
    enter_action: Option<String>,
    search: String,
    last_search: Option<Instant>,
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

    /// Move logical focus when the current row is enabled and still has the given key.
    /// A successful request preserves selection and cancels pending activation.
    pub fn focus_row(&mut self, model: &impl Model, index: usize, key: &str) -> bool {
        let Some(target) = enabled(model, index).filter(|(_, actual)| actual == key) else {
            return false;
        };
        self.focused = Some(target);
        self.enter_action = None;
        self.pointer_action = None;
        self.search.clear();
        true
    }

    /// Replace host-controlled options, normalize selection, and retain valid focus.
    pub fn set_options(&mut self, model: &impl Model, options: Options) {
        let mode_changed = options.mode != self.options.mode;
        self.options = options;
        if mode_changed {
            self.anchor = None;
            self.range_end = None;
            self.normalize_selection(model);
        }
        self.reconcile(model);
    }

    /// Replace host-controlled selection without returning a user input event.
    pub fn set_selection(&mut self, model: &impl Model, selection: Selection) {
        if self.assign(selection) {
            self.normalize_selection(model);
        }
        self.reconcile(model);
    }

    /// Reconcile focus after a projection changes, including filtering and equal-length
    /// reorders. Selection and range endpoints survive by key.
    pub fn reconcile(&mut self, model: &impl Model) {
        self.pointer_action = None;
        self.enter_action = None;
        self.search.clear();
        if let Some((index, key)) = self.focused.take() {
            self.focused = index_for(model, &key, Some(index))
                .and_then(|new_index| enabled(model, new_index))
                .or_else(|| seek(model, index.min(model.len())..model.len()))
                .or_else(|| seek(model, (0..index.min(model.len())).rev()));
        }
    }

    /// Forget permanently deleted keys after updating the host model.
    /// Use `reconcile` for rows that may reappear when a filter is cleared.
    pub fn remove_keys<'key>(
        &mut self,
        model: &impl Model,
        deleted: impl IntoIterator<Item = &'key str>,
    ) {
        let keys = match &mut self.selected {
            Selection::Keys(keys) | Selection::AllExcept(keys) => keys,
        };
        for key in deleted {
            keys.remove(key);
            if self
                .anchor
                .as_ref()
                .is_some_and(|position| position.1 == key)
            {
                self.anchor = None;
                self.range_end = None;
            } else if self
                .range_end
                .as_ref()
                .is_some_and(|position| position.1 == key)
            {
                self.range_end = None;
            }
        }
        self.reconcile(model);
    }

    fn normalize_selection(&mut self, model: &impl Model) {
        match self.options.mode {
            Mode::None => self.selected = Selection::default(),
            Mode::Single => {
                if matches!(&self.selected, Selection::Keys(keys) if keys.len() <= 1) {
                    return;
                }
                let key = self
                    .selected_endpoint(model, false)
                    .map(|(_, key)| key)
                    .or_else(|| match &self.selected {
                        Selection::Keys(keys) => keys.iter().min().cloned(),
                        Selection::AllExcept(_) => None,
                    });
                self.selected = Selection::Keys(key.into_iter().collect());
            }
            Mode::Multiple => {}
        }
    }

    /// Enter the collection. Forward entry starts at the leading end, and backward entry
    /// starts at the trailing end. A remembered enabled row takes priority over an enabled
    /// selected row and then over the nearest enabled endpoint.
    ///
    /// As with [`Input::EnterView`], Highlight can select an entry row when selection is
    /// empty, including on remembered focus. Explicit host selection survives when all of
    /// its keys are filtered or disabled. [React Aria] only selects on newly assigned
    /// focus and can replace selection when a fallback row is newly focused. Checkbox
    /// entry preserves selection. Entry never reports a row action.
    ///
    /// [React Aria]: https://github.com/adobe/react-spectrum/blob/740c6c5c4a717ca8c82fc4d15d199f6166cd42dc/packages/react-aria/src/selection/useSelectableCollection.ts#L452-L517
    pub fn enter_view(&mut self, model: &impl Model, backwards: bool) -> Change {
        let remembered = self
            .focused
            .take()
            .and_then(|(index, key)| match model.row(index) {
                Some(row) if row.key == key => (!row.disabled).then_some((index, key)),
                _ => model.index_of(&key).and_then(|index| enabled(model, index)),
            });
        let restoring = remembered.is_some();
        self.focused = remembered.or_else(|| {
            self.selected_endpoint(model, backwards).or_else(|| {
                let direction = if backwards {
                    Direction::Last
                } else {
                    Direction::First
                };
                self.destination(model, direction)
            })
        });
        let mut result = Change {
            handled: true,
            ..Change::default()
        };
        if self.options.style == Style::Highlight {
            if let Some((index, key)) = self.focused.as_ref() {
                let has_selection = match &self.selected {
                    // A host selection can survive filtering even when it cannot receive focus.
                    Selection::Keys(keys) => !keys.is_empty(),
                    Selection::AllExcept(keys) => {
                        // Fresh entry already searched for a selected row.
                        !keys.contains(key)
                            || (restoring && self.selected_endpoint(model, backwards).is_some())
                    }
                };
                if !has_selection {
                    result.selection_changed = self.replace(*index, &key.clone());
                }
            }
        }
        result
    }

    pub fn apply(&mut self, model: &impl Model, input: Input<'_>, now: Instant) -> Change {
        self.apply_with_range(model, input, now, |_, _| None)
    }

    /// Apply an input using the inclusive range supplied by a spatial layout.
    /// Return `None` to keep the model-order range between the two indices.
    pub fn apply_with_range(
        &mut self,
        model: &impl Model,
        input: Input<'_>,
        now: Instant,
        selection_range: impl Fn(usize, usize) -> Option<Vec<usize>>,
    ) -> Change {
        let mut result = Change {
            handled: true,
            ..Change::default()
        };
        match input {
            Input::EnterView => return self.enter_view(model, false),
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
                        self.extend(model, index, &key, &selection_range)
                    } else {
                        replace && self.replace(index, &key)
                    };
                }
            }
            Input::Search(text) => {
                result = self.typeahead(model, text, now);
            }
            Input::SelectAll => {
                result.handled = self.options.mode == Mode::Multiple;
                if result.handled && self.has_unselected(model.unfiltered().unwrap_or(model)) {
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
                    result.selection_changed =
                        self.select(model, index, &key, modifiers, &selection_range);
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
                            result.selection_changed =
                                self.select(model, index, &key, modifiers, &selection_range);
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
                        result.selection_changed =
                            self.select(model, index, key, modifiers, &selection_range);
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
                        result.selection_changed = self.toggle(model, index, &row.key);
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

    fn has_unselected(&self, model: &dyn Model) -> bool {
        match &self.selected {
            Selection::Keys(keys) => match model.selectable_len() {
                Some(0) => false,
                Some(len) if len > keys.len() => true,
                _ => (0..model.len()).any(|index| {
                    model
                        .row(index)
                        .is_some_and(|row| !row.disabled && !keys.contains(&row.key))
                }),
            },
            Selection::AllExcept(keys) => keys.iter().any(|key| {
                model
                    .index_of(key)
                    .and_then(|index| model.row(index))
                    .is_some_and(|row| !row.disabled)
            }),
        }
    }

    fn any_selected(&self, model: &impl Model) -> bool {
        match &self.selected {
            Selection::Keys(keys) => !keys.is_empty(),
            Selection::AllExcept(exceptions) if exceptions.is_empty() => true,
            Selection::AllExcept(_) => self.selected_endpoint(model, false).is_some(),
        }
    }

    fn selected_endpoint<M: Model>(&self, model: &M, backwards: bool) -> Option<(usize, String)> {
        match &self.selected {
            Selection::Keys(keys) if keys.len() <= 1 => {
                let index = model.index_of(keys.iter().next()?)?;
                enabled(model, index)
            }
            // Small selections need no strategy decision. A single distant
            // lookup must not force a reverse walk over a large empty tail.
            Selection::Keys(keys) if keys.len() <= 4 => {
                let selected = keys
                    .iter()
                    .filter_map(|key| model.index_of(key))
                    .filter_map(|index| enabled(model, index));
                if backwards {
                    selected.max_by_key(|(index, _)| *index)
                } else {
                    selected.min_by_key(|(index, _)| *index)
                }
            }
            Selection::Keys(keys) => {
                let mut remaining = keys.iter();
                let mut best = None;
                let mut work = 0usize;
                while let Some(key) = remaining.next() {
                    LAST_SCAN.set(None);
                    let index = model.index_of(key);
                    if let Some((name, reads)) = LAST_SCAN.take() {
                        if name == std::any::type_name::<M>() {
                            work = work.saturating_add(reads);
                        }
                    }
                    let candidate = index.filter(|i| match &best {
                        None => true,
                        Some((old, _)) if backwards => i > old,
                        Some((old, _)) => i < old,
                    });
                    if let Some(row) = candidate.and_then(|i| enabled(model, i)) {
                        best = Some(row);
                    }
                    // Once repeated linear lookups cost half a pass, search
                    // only the rows that can still improve the endpoint.
                    if work != 0 && remaining.len() >= 4 && work >= model.len() / 2 {
                        let bound = best.as_ref().map(|(i, _)| *i);
                        let range = if backwards {
                            bound.map_or(0, |i| i + 1)..model.len()
                        } else {
                            0..bound.unwrap_or_else(|| model.len())
                        };
                        let mut rows = range.filter_map(|i| enabled(model, i));
                        let selected = |(_, key): &(usize, String)| keys.contains(key);
                        return if backwards {
                            rows.rfind(selected)
                        } else {
                            rows.find(selected)
                        }
                        .or(best);
                    }
                }
                best
            }
            Selection::AllExcept(keys) => {
                let mut rows = (0..model.len()).filter_map(|index| enabled(model, index));
                if backwards {
                    rows.rfind(|(_, key)| !keys.contains(key))
                } else {
                    rows.find(|(_, key)| !keys.contains(key))
                }
            }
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
        selection_range: &impl Fn(usize, usize) -> Option<Vec<usize>>,
    ) -> bool {
        match self.options.mode {
            Mode::None => false,
            Mode::Single => self.toggle(model, index, key),
            Mode::Multiple if modifiers.extend => self.extend(model, index, key, selection_range),
            Mode::Multiple if self.options.style == Style::Checkbox || modifiers.toggle => {
                self.toggle(model, index, key)
            }
            Mode::Multiple => self.replace(index, key),
        }
    }

    fn assign(&mut self, selection: Selection) -> bool {
        if self.selected == selection {
            return false;
        }
        self.anchor = None;
        self.range_end = None;
        self.selected = selection;
        true
    }

    fn replace(&mut self, index: usize, key: &str) -> bool {
        if self.options.mode == Mode::None {
            return false;
        }
        let changed = self.assign(Selection::Keys(HashSet::from([key.to_owned()])));
        if changed {
            self.anchor = Some((index, key.to_owned()));
        }
        changed
    }

    fn toggle(&mut self, model: &impl Model, index: usize, key: &str) -> bool {
        if self.options.mode == Mode::Single && !self.selected.contains(key) {
            return self.replace(index, key);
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
        self.range_end = None;
        self.anchor = Some((index, key.to_owned()));
        true
    }

    fn extend(
        &mut self,
        model: &impl Model,
        index: usize,
        key: &str,
        selection_range: &impl Fn(usize, usize) -> Option<Vec<usize>>,
    ) -> bool {
        if matches!(self.selected, Selection::AllExcept(_)) {
            return self.replace(index, key);
        }
        let position = |(hint, key): &(usize, String)| index_for(model, key, Some(*hint));
        let prior_anchor = self.anchor.as_ref().and_then(position);
        let anchor = prior_anchor.unwrap_or(index);
        let previous = prior_anchor.zip(self.range_end.as_ref().and_then(position));
        if let Some((hint, _)) = self.anchor.as_mut().filter(|_| prior_anchor.is_some()) {
            *hint = anchor;
        } else {
            self.anchor = Some((index, key.to_owned()));
        }
        let Selection::Keys(keys) = &mut self.selected else {
            unreachable!()
        };
        let changed = if let Some(next) = selection_range(anchor, index) {
            let next: HashSet<_> = next.into_iter().collect();
            let previous: HashSet<_> = previous
                .and_then(|(from, to)| selection_range(from, to))
                .into_iter()
                .flatten()
                .collect();
            update_range(
                model,
                keys,
                previous.difference(&next).copied(),
                next.difference(&previous).copied(),
            )
        } else {
            let previous = previous.map_or(0..0, |(from, to)| covered_range(from, to));
            let next = covered_range(anchor, index);
            update_range(
                model,
                keys,
                outside(&previous, &next),
                outside(&next, &previous),
            )
        };
        self.range_end = Some((index, key.to_owned()));
        changed
    }
}

fn update_range(
    model: &impl Model,
    keys: &mut HashSet<String>,
    remove: impl Iterator<Item = usize>,
    insert: impl Iterator<Item = usize>,
) -> bool {
    let mut changed = false;
    for (_, key) in remove.filter_map(|i| enabled(model, i)) {
        changed |= keys.remove(&key);
    }
    for (_, key) in insert.filter_map(|i| enabled(model, i)) {
        changed |= keys.insert(key);
    }
    changed
}

fn index_for(model: &impl Model, key: &str, hint: Option<usize>) -> Option<usize> {
    hint.filter(|&index| model.row(index).is_some_and(|row| row.key == key))
        .or_else(|| model.index_of(key))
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
    #[test]
    fn row_offsets_use_half_open_intervals() {
        use super::RowOffsets;
        let offsets = RowOffsets::from_heights([40.0, 52.0, 40.0]).unwrap();
        assert_eq!(offsets.len(), 3);
        assert_eq!(offsets.offset(3), Some(132.0));
        assert_eq!(offsets.offset(4), None);
        for (offset, index) in [
            (-1.0, 0),
            (39.9, 0),
            (40.0, 1),
            (91.9, 1),
            (92.0, 2),
            (132.0, 2),
        ] {
            assert_eq!(offsets.index_at(offset), Some(index));
        }
    }

    #[test]
    fn row_offsets_handle_empty_and_reject_invalid_geometry() {
        use super::RowOffsets;
        let empty = RowOffsets::from_heights([]).unwrap();
        assert!(empty.is_empty());
        assert_eq!(empty.offset(0), Some(0.0));
        assert_eq!(empty.index_at(0.0), None);
        for invalid in [0.0, -1.0, f32::NAN, f32::INFINITY] {
            assert!(RowOffsets::from_heights([40.0, invalid]).is_none());
        }
        assert!(RowOffsets::from_heights([f32::MAX, 40.0]).is_none());
    }

    use super::*;
    use std::cell::Cell;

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

    #[test]
    fn linear_entry_bounds_reads_and_keeps_both_enabled_endpoints() {
        struct Linear(Cell<usize>);
        impl Model for Linear {
            fn len(&self) -> usize {
                2_000
            }
            fn row(&self, i: usize) -> Option<Row> {
                self.0.set(self.0.get() + 1);
                (i < self.len()).then(|| Row {
                    key: i.to_string(),
                    search_text: String::new(),
                    disabled: i == 1968 || i == 1999,
                    has_action: false,
                })
            }
        }
        let rows = Linear(Cell::new(0));
        let options = Options {
            mode: Mode::Multiple,
            ..Options::default()
        };
        let selection = Selection::Keys((1968..=2000).map(|i| i.to_string()).collect());
        for (reverse, expected) in [(false, 1969), (true, 1998)] {
            let mut c = Collection::new(options);
            c.set_selection(&rows, selection.clone());
            rows.0.set(0);
            c.enter_view(&rows, reverse);
            assert_eq!(c.focused_index(), Some(expected));
            assert_eq!(c.selection(), &selection);
            assert!(rows.0.get() <= 2 * rows.len() + 1);
        }
        let mut single = Collection::new(Options {
            mode: Mode::Single,
            ..options
        });
        single.set_selection(&rows, Selection::Keys(["17".into()].into()));
        rows.0.set(0);
        single.enter_view(&rows, false);
        assert_eq!(single.focused_index(), Some(17));
        assert_eq!(rows.0.get(), 19);

        let mut sparse = Collection::new(options);
        sparse.set_selection(
            &rows,
            Selection::Keys(["0", "1", "1000"].map(String::from).into()),
        );
        rows.0.set(0);
        sparse.enter_view(&rows, true);
        assert_eq!(sparse.focused_index(), Some(1000));
        assert_eq!(rows.0.get(), 1 + 2 + 1001 + 3);
    }

    #[test]
    fn borrowed_search_skips_disabled_and_wraps_without_fetching_rows() {
        struct Labels;
        impl Model for Labels {
            fn len(&self) -> usize {
                4
            }
            fn row(&self, _: usize) -> Option<Row> {
                panic!("owned row in search")
            }
            fn matches_search(&self, i: usize, matches: &mut dyn FnMut(&str) -> bool) -> bool {
                i != 2 && matches(["Alpha", "Beta", "Also", ""][i])
            }
        }
        assert_eq!(Labels.search("aL", 1), Some(0));
        assert_eq!(Labels.search("be", 0), Some(1));
        assert_eq!(Labels.search("", 3), Some(3));
        assert_eq!(Labels.search("Also", 1), None);
    }

    #[test]
    fn assistive_focus_preserves_selection_and_skips_stale_rows() {
        let (items, mut collection, now) = fixture();
        let mods = Modifiers::default();
        collection.apply(&items, Input::EnterView, now);
        assert_eq!(collection.focused_key(), Some("a"));
        collection.apply(&items, Input::PointerDown(0, "a", mods), now);
        collection.apply(&items, Input::EnterDown(mods), now);
        assert!(collection.focus_row(&items, 0, "a"));
        assert!(collection
            .apply(&items, Input::PointerUp("a"), now)
            .action
            .is_none());
        assert!(collection
            .apply(&items, Input::EnterUp, now)
            .action
            .is_none());

        collection.apply(&items, Input::Checkbox(0, "a"), now);
        let before = collection.selection().clone();
        assert!(collection.focus_row(&items, 2, "c"));
        assert_eq!(collection.focused_key(), Some("c"));
        assert!(!collection.focus_row(&items, 1, "b"));
        assert!(!collection.focus_row(&items, 2, "a"));
        assert_eq!(collection.focused_key(), Some("c"));
        collection.apply(&items, Input::Navigate(Direction::Previous, mods), now);
        assert_eq!(collection.focused_key(), Some("a"));
        assert_eq!(collection.selection(), &before);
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
    fn entry_uses_enabled_selected_rows_in_model_order() {
        let (mut items, _, now) = fixture();
        items.0.swap(2, 3);
        let selection = Selection::Keys(["c", "b", "d", "filtered"].map(str::to_owned).into());
        let options = Options {
            mode: Mode::Multiple,
            style: Style::Highlight,
            ..Options::default()
        };
        let unchanged = Change {
            handled: true,
            ..Change::default()
        };
        let mut forward = Collection::new(options);
        forward.set_selection(&items, selection.clone());
        assert_eq!(forward.apply(&items, Input::EnterView, now), unchanged);
        assert_eq!(forward.focused_key(), Some("d"));
        assert_eq!(forward.selection(), &selection);

        let mut reverse = Collection::new(options);
        reverse.set_selection(&items, selection.clone());
        assert_eq!(reverse.enter_view(&items, true), unchanged);
        assert_eq!(reverse.focused_key(), Some("c"));
        assert_eq!(reverse.selection(), &selection);
    }

    #[test]
    fn entry_restores_remembered_focus_before_considering_selection() {
        let (mut items, mut collection, now) = fixture();
        let selection = Selection::Keys(["a", "e"].map(str::to_owned).into());
        collection.set_selection(&items, selection.clone());
        assert!(collection.focus_row(&items, 2, "c"));
        items.0.swap(0, 2);
        let unchanged = Change {
            handled: true,
            ..Change::default()
        };
        for backwards in [true, false] {
            collection.apply(&items, Input::LeaveView, now);
            assert_eq!(collection.enter_view(&items, backwards), unchanged);
            assert_eq!(collection.focused_index(), Some(0));
            assert_eq!(collection.focused_key(), Some("c"));
            assert_eq!(collection.selection(), &selection);
        }
        items.0[0].2 = true;
        collection.apply(&items, Input::LeaveView, now);
        assert_eq!(collection.enter_view(&items, true), unchanged);
        assert_eq!(collection.focused_key(), Some("e"));
        assert_eq!(collection.selection(), &selection);
    }

    #[test]
    fn entry_falls_back_to_eligible_endpoints_and_only_selects_in_highlight_mode() {
        let (mut items, _, _) = fixture();
        items.0[4].2 = true;
        for (backwards, expected) in [(false, "a"), (true, "d")] {
            for style in [Style::Checkbox, Style::Highlight] {
                let mut collection = Collection::new(Options {
                    mode: Mode::Multiple,
                    style,
                    ..Options::default()
                });
                let highlight = style == Style::Highlight;
                assert_eq!(
                    collection.enter_view(&items, backwards),
                    Change {
                        handled: true,
                        selection_changed: highlight,
                        action: None,
                    }
                );
                assert_eq!(collection.focused_key(), Some(expected));
                if highlight {
                    keys(&collection, &[expected]);
                } else {
                    keys(&collection, &[]);
                }
                assert!(!collection.enter_view(&items, backwards).selection_changed);
            }

            let mut collection = Collection::new(Options {
                mode: Mode::Multiple,
                style: Style::Highlight,
                ..Options::default()
            });
            let selection = Selection::Keys(["b", "filtered"].map(str::to_owned).into());
            collection.set_selection(&items, selection.clone());
            assert!(!collection.enter_view(&items, backwards).selection_changed);
            assert_eq!(collection.focused_key(), Some(expected));
            assert_eq!(collection.selection(), &selection);
        }
    }

    #[test]
    fn entry_into_empty_highlight_selection_selects_the_remembered_row() {
        let (items, _, now) = fixture();
        let mut collection = Collection::new(Options {
            mode: Mode::Single,
            style: Style::Highlight,
            ..Options::default()
        });
        assert!(collection.focus_row(&items, 2, "c"));
        assert!(
            collection
                .apply(&items, Input::EnterView, now)
                .selection_changed
        );
        keys(&collection, &["c"]);
        collection.apply(&items, Input::LeaveView, now);
        collection.set_selection(&items, Selection::default());
        assert!(collection.enter_view(&items, true).selection_changed);
        assert_eq!(collection.focused_key(), Some("c"));
        keys(&collection, &["c"]);
    }

    #[test]
    fn entry_handles_empty_and_fully_disabled_projections() {
        let empty = Items(vec![]);
        let disabled = Items(vec![("a", "Alpha", true, true)]);
        for items in [&empty, &disabled] {
            let mut collection = Collection::new(Options {
                mode: Mode::Single,
                style: Style::Highlight,
                ..Options::default()
            });
            for backwards in [false, true] {
                assert_eq!(
                    collection.enter_view(items, backwards),
                    Change {
                        handled: true,
                        ..Change::default()
                    }
                );
                assert_eq!(collection.focused_key(), None);
                keys(&collection, &[]);
            }
        }
    }

    #[test]
    fn entry_preserves_complement_selection_on_new_and_remembered_focus() {
        let (mut items, _, now) = fixture();
        items.0[3].2 = true;
        let selection = Selection::AllExcept(["a", "e", "filtered"].map(str::to_owned).into());
        for backwards in [false, true] {
            let mut collection = Collection::new(Options {
                mode: Mode::Multiple,
                style: Style::Highlight,
                ..Options::default()
            });
            collection.set_selection(&items, selection.clone());
            assert!(!collection.enter_view(&items, backwards).selection_changed);
            assert_eq!(collection.focused_key(), Some("c"));
            assert_eq!(collection.selection(), &selection);

            assert!(collection.focus_row(&items, 4, "e"));
            collection.apply(&items, Input::LeaveView, now);
            assert!(!collection.enter_view(&items, backwards).selection_changed);
            assert_eq!(collection.focused_key(), Some("e"));
            assert_eq!(collection.selection(), &selection);
        }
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
        collection.remove_keys(&items, ["c"]);
        assert_eq!(collection.focused_key(), Some("d"));
        keys(&collection, &["a"]);
        items.0[0].2 = true;
        collection.reconcile(&items);
        assert_eq!(collection.focused_key(), Some("e"));
    }

    #[test]
    fn filtering_retains_selection_and_only_deletion_forgets_keys() {
        let (items, mut collection, now) = fixture();
        let filtered = Items(items.0.iter().skip(1).copied().collect());
        collection.apply(&items, Input::Checkbox(0, "a"), now);
        collection.reconcile(&filtered);
        keys(&collection, &["a"]);
        collection.reconcile(&items);
        keys(&collection, &["a"]);
        collection.remove_keys(&filtered, ["a"]);
        collection.reconcile(&items);
        keys(&collection, &[]);

        collection.apply(&items, Input::SelectAll, now);
        collection.apply(&items, Input::Checkbox(0, "a"), now);
        collection.reconcile(&filtered);
        assert!(!collection.selection().contains("a"));
        collection.reconcile(&items);
        assert!(!collection.selection().contains("a"));
        collection.remove_keys(&filtered, ["a"]);
        assert!(matches!(collection.selection(), Selection::AllExcept(keys) if keys.is_empty()));
    }

    #[test]
    fn select_all_with_every_selectable_key_already_selected_keeps_the_set() {
        let (items, mut collection, now) = fixture();
        collection.set_selection(
            &items,
            Selection::Keys(["a", "c", "d", "e"].map(str::to_owned).into()),
        );
        let result = collection.apply(&items, Input::SelectAll, now);
        assert!(result.handled);
        assert!(!result.selection_changed);
        keys(&collection, &["a", "c", "d", "e"]);

        struct Projection<'a>(&'a Items);
        impl Model for Projection<'_> {
            fn len(&self) -> usize {
                1
            }
            fn row(&self, index: usize) -> Option<Row> {
                (index == 0).then(|| self.0.row(0)).flatten()
            }
            fn unfiltered(&self) -> Option<&dyn Model> {
                Some(self.0)
            }
        }
        let filtered = Projection(&items);
        collection.set_selection(&filtered, Selection::Keys(["a".into()].into()));
        assert!(
            collection
                .apply(&filtered, Input::SelectAll, now)
                .selection_changed
        );
        assert!(collection.selection().contains("e"));
    }

    #[test]
    fn reconciliation_preserves_the_anchor_and_the_reversible_range() {
        let items = Items(vec![
            ("a", "Alpha", false, false),
            ("b", "Bravo", false, false),
            ("c", "Charlie", false, false),
        ]);
        let now = Instant::now();
        let mut collection = Collection::new(Options {
            mode: Mode::Multiple,
            ..Options::default()
        });
        let extend = Modifiers {
            extend: true,
            toggle: false,
        };
        collection.apply(&items, Input::Checkbox(0, "a"), now);
        collection.apply(&items, Input::Navigate(Direction::Next, extend), now);
        collection.reconcile(&items);
        collection.apply(&items, Input::Navigate(Direction::Next, extend), now);
        keys(&collection, &["a", "b", "c"]);
        assert!(
            collection
                .apply(&items, Input::Navigate(Direction::Previous, extend), now)
                .selection_changed
        );
        keys(&collection, &["a", "b"]);
    }

    #[derive(Default)]
    struct Million(Cell<usize>);

    impl Model for Million {
        fn len(&self) -> usize {
            1_000_000
        }

        fn row(&self, index: usize) -> Option<Row> {
            self.0.set(self.0.get() + 1);
            (index < self.len()).then(|| Row {
                key: index.to_string(),
                search_text: String::new(),
                disabled: false,
                has_action: false,
            })
        }

        fn index_of(&self, key: &str) -> Option<usize> {
            key.parse::<usize>()
                .ok()
                .filter(|&index| index < self.len())
        }

        fn selectable_len(&self) -> Option<usize> {
            Some(self.len())
        }
    }

    #[test]
    fn sparse_index_keeps_direct_lookups_for_large_selections() {
        let rows = Million::default();
        for reverse in [false, true] {
            let mut c = Collection::new(Options {
                mode: Mode::Multiple,
                ..Options::default()
            });
            c.set_selection(
                &rows,
                Selection::Keys((999968..1000000).map(|i| i.to_string()).collect()),
            );
            rows.0.set(0);
            c.enter_view(&rows, reverse);
            assert_eq!(
                c.focused_index(),
                Some(if reverse { 999999 } else { 999968 })
            );
            assert!((1..=32).contains(&rows.0.get()));
        }
    }

    #[test]
    fn million_indexed_rows_keep_directional_entry_bounded() {
        let rows = Million::default();
        let options = Options {
            mode: Mode::Multiple,
            style: Style::Highlight,
            ..Options::default()
        };
        let sparse = Selection::Keys(["203000", "743000", "filtered"].map(str::to_owned).into());
        let all_except = Selection::AllExcept(["0", "999999"].map(str::to_owned).into());
        for (backwards, endpoint, sparse_index, complement_index) in
            [(false, 0, 203_000, 1), (true, 999_999, 743_000, 999_998)]
        {
            let mut collection = Collection::new(options);
            rows.0.set(0);
            assert!(collection.enter_view(&rows, backwards).selection_changed);
            assert_eq!(collection.focused_index(), Some(endpoint));
            assert_eq!(rows.0.get(), 1);

            for (selection, expected) in [(&sparse, sparse_index), (&all_except, complement_index)]
            {
                let mut collection = Collection::new(options);
                collection.set_selection(&rows, selection.clone());
                rows.0.set(0);
                assert!(!collection.enter_view(&rows, backwards).selection_changed);
                assert_eq!(collection.focused_index(), Some(expected));
                assert_eq!(collection.selection(), selection);
                assert_eq!(rows.0.get(), 2);
            }
        }
    }

    #[test]
    fn million_indexed_rows_keep_select_all_and_unchanged_focus_bounded() {
        let rows = Million::default();
        let now = Instant::now();
        let mut collection = Collection::new(Options {
            mode: Mode::Multiple,
            ..Options::default()
        });
        collection.apply(
            &rows,
            Input::Navigate(Direction::Last, Modifiers::default()),
            now,
        );
        collection.reconcile(&rows);
        assert_eq!(collection.focused_index(), Some(999_999));
        assert_eq!(rows.0.get(), 3);
        assert!(
            collection
                .apply(&rows, Input::SelectAll, now)
                .selection_changed
        );
        assert!(
            !collection
                .apply(&rows, Input::SelectAll, now)
                .selection_changed
        );
        assert_eq!(rows.0.get(), 3);

        collection.apply(&rows, Input::Clear, now);
        collection.apply(&rows, Input::SelectKey(Modifiers::default()), now);
        let before_range = rows.0.get();
        let extend = Modifiers {
            extend: true,
            toggle: false,
        };
        assert!(
            collection
                .apply(&rows, Input::Navigate(Direction::Previous, extend), now)
                .selection_changed
        );
        keys(&collection, &["999998", "999999"]);
        assert_eq!(rows.0.get() - before_range, 4);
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
    fn direct_empty_search_keeps_the_first_eligible_unnamed_row() {
        let items = Items(vec![
            ("disabled", "", true, false),
            ("untitled", "", false, false),
            ("named", "Title", false, false),
        ]);
        assert_eq!(items.search("", 0), Some(1));
        assert_eq!(items.search("t", 0), Some(2));
    }

    #[test]
    fn typeahead_matches_the_host_locale_and_skips_disabled_rows() {
        struct Localized<'a>(&'a Items, &'a str);
        impl Model for Localized<'_> {
            fn len(&self) -> usize {
                self.0.len()
            }

            fn row(&self, index: usize) -> Option<Row> {
                self.0.row(index)
            }

            fn search_locale(&self) -> Option<&str> {
                Some(self.1)
            }
        }
        let items = Items(vec![
            ("a", "istanbul", true, false),
            ("b", "Izmir", false, false),
            ("c", "İzmir", false, false),
            ("d", "Åland", false, false),
            ("e", "Aarhus", false, false),
        ]);
        assert_eq!(items.search("i", 0), Some(1));
        assert_eq!(Localized(&items, "bad_tag").search("i", 0), Some(1));
        let locale_enabled = cfg!(feature = "menu-locale");
        assert_eq!(
            Localized(&items, "tr-TR").search("i", 0),
            Some(if locale_enabled { 2 } else { 1 })
        );
        assert_eq!(
            items.search("a", 0),
            Some(if locale_enabled { 3 } else { 4 })
        );
        assert_eq!(Localized(&items, "sv-SE").search("a", 0), Some(4));
        assert_eq!(items.search("i", usize::MAX), Some(1));
    }

    #[test]
    #[cfg(feature = "menu-locale")]
    fn accent_insensitive_typeahead_keeps_space_in_the_search() {
        let (items, mut controller, now) = fixture();
        controller.apply(&items, Input::EnterView, now);
        controller.apply(&items, Input::SelectKey(Modifiers::default()), now);
        for key in ["c", "a", "f", "e", " ", "n"] {
            let result = controller.apply(&items, Input::Search(key), now);
            assert!(result.handled, "{key}");
            assert!(!result.selection_changed);
            keys(&controller, &["a"]);
        }
        assert_eq!(controller.focused_key(), Some("d"));
    }

    #[test]
    fn typeahead_slices_before_collating_and_honors_indexed_search() {
        let items = Items(vec![
            ("a", "E\u{301}té", false, false),
            ("b", "Etna", false, false),
            ("c", "🚀B", false, false),
            ("d", "🚀A", false, false),
        ]);
        assert_eq!(items.search("et", 0), Some(1));
        assert_eq!(items.search("🚀a", 1), Some(3));
        assert_eq!(items.search("\u{fffd}", 2), None);
        struct Indexed(Items);
        impl Model for Indexed {
            fn len(&self) -> usize {
                self.0.len()
            }

            fn row(&self, index: usize) -> Option<Row> {
                self.0.row(index)
            }

            fn search(&self, prefix: &str, start: usize) -> Option<usize> {
                assert_eq!((prefix, start), ("alias", 2));
                Some(0)
            }
        }
        let model = Indexed(items);
        let mut controller = Collection::default();
        assert!(controller.focus_key(&model, "c"));
        assert!(
            controller
                .apply(&model, Input::Search("alias"), Instant::now())
                .handled
        );
        assert_eq!(controller.focused_key(), Some("a"));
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
