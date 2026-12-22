//! Keyed navigation and filtering for the native menu family.

use crate::collection::{self, Collection, Direction, Input, Model, Modifiers};
use std::{borrow::Borrow, time::Instant};

#[cfg(all(target_os = "windows", feature = "windows-menu-capture"))]
mod windows_capture;
#[cfg(all(target_os = "windows", feature = "windows-menu-capture"))]
pub use windows_capture::WindowsMenuCapture;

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

    #[doc(hidden)]
    pub fn matches_search(&self, matches: &mut dyn FnMut(&str) -> bool) -> bool {
        self.can_focus() && matches(self.search_text())
    }
}

impl From<&Row<'_>> for collection::Row {
    fn from(row: &Row<'_>) -> Self {
        Self {
            key: row.key.to_owned(),
            search_text: row.search_text().to_owned(),
            disabled: !row.can_focus(),
            has_action: false,
        }
    }
}

struct MenuRows<'a, 'text>(&'a [Row<'text>]);

impl Model for MenuRows<'_, '_> {
    fn search_locale(&self) -> Option<&str> {
        None
    }

    fn len(&self) -> usize {
        self.0.len()
    }

    fn row(&self, index: usize) -> Option<collection::Row> {
        self.0.get(index).map(collection::Row::from)
    }

    fn matches_search(&self, index: usize, matches: &mut dyn FnMut(&str) -> bool) -> bool {
        self.0
            .get(index)
            .is_some_and(|row| row.matches_search(matches))
    }

    fn index_of(&self, key: &str) -> Option<usize> {
        self.0.iter().position(|row| row.key == key)
    }
}

/// Map the filtered panel to the original row indices. A header is included only when a
/// matching row follows it before the next header in its own panel.
pub fn visible_rows(rows: &[Row<'_>], parent: &str, query: &str) -> Vec<usize> {
    visible_rows_in_locale(rows, parent, query, "en-US")
}

/// Filter a panel using the host's BCP 47 locale. Missing and invalid locale tags use `en-US`.
/// Disabling the default `menu-locale` feature selects Unicode lowercase substring matching.
pub fn visible_rows_in_locale(
    rows: &[Row<'_>],
    parent: &str,
    query: &str,
    locale: &str,
) -> Vec<usize> {
    visible_row_indices(rows, parent, query, locale)
}

#[doc(hidden)]
pub fn visible_row_indices<'a>(
    rows: impl IntoIterator<Item = impl Borrow<Row<'a>>>,
    parent: &str,
    query: &str,
    locale: &str,
) -> Vec<usize> {
    if query.is_empty() {
        return visible_rows_matching(rows, parent, |_| true);
    }
    visible_rows_matching(rows, parent, contains_matcher(query, locale))
}

#[cfg(feature = "menu-locale")]
fn search_collator(locale: &str) -> std::rc::Rc<icu_collator::Collator> {
    use icu_collator::{
        options::{AlternateHandling, CollatorOptions, Strength},
        preferences::CollationType,
        Collator, CollatorPreferences,
    };
    use icu_locale_core::{locale, Locale};
    use icu_locale_fallback::LocaleFallbacker;
    use icu_provider_adapters::fallback::LocaleFallbackProvider;
    use icu_provider_blob::BlobDataProvider;
    use std::{cell::RefCell, rc::Rc};

    type CachedCollator = Option<(Box<str>, Rc<Collator>)>;
    thread_local! {
        // Two panels can have different locales. Keep just the last two
        // collators so alternating focus does not rebuild both on every key.
        static COLLATORS: RefCell<[CachedCollator; 2]> = const { RefCell::new([None, None]) };
        static SEARCH_DATA: LocaleFallbackProvider<BlobDataProvider> = LocaleFallbackProvider::new(
            BlobDataProvider::try_new_from_static_blob(include_bytes!("../data/menu-search-collation.postcard"))
                .expect("packaged ICU search data is valid"),
            LocaleFallbacker::new().static_to_owned(),
        );
    }

    COLLATORS.with(|cache| {
        {
            let mut entries = cache.borrow_mut();
            for i in 0..entries.len() {
                if let Some((key, collator)) = &entries[i] {
                    if key.as_ref() == locale {
                        let hit = Rc::clone(collator);
                        entries.swap(0, i);
                        return hit;
                    }
                }
            }
        }

        let parsed: Locale = locale.parse().unwrap_or_else(|_| locale!("en-US"));
        let mut preferences: CollatorPreferences = (&parsed).into();
        preferences.collation_type = Some(CollationType::Search);
        let mut options = CollatorOptions::default();
        options.strength = Some(Strength::Primary);
        options.alternate_handling = Some(AlternateHandling::NonIgnorable);
        let collator = Rc::new(SEARCH_DATA.with(|provider| {
            Collator::try_new_with_buffer_provider(provider, preferences, options)
                .expect("packaged ICU search data includes the root fallback")
        }));
        // Bound retained host input. Matchers keep their own Rc after a locale switch.
        const MAX_CACHED_LOCALE_BYTES: usize = 64;
        if locale.len() <= MAX_CACHED_LOCALE_BYTES {
            let mut entries = cache.borrow_mut();
            entries[1] = entries[0].take();
            entries[0] = Some((locale.into(), Rc::clone(&collator)));
        }
        collator
    })
}

// With the pinned search data, each of these printable characters maps
// to one independent primary weight. '=' has a contextual mapping. Never
// infer a match rule from a language prefix or ignore locale extensions.
#[cfg(feature = "menu-locale")]
const SIMPLE_SEARCH_LOCALES: &[&str] = &["en-US", "en", "zh-CN", "zh", "zh-TW", "ja-JP", "fr-FR"];

#[cfg(feature = "menu-locale")]
fn simple_character(b: u8) -> bool {
    (b' '..=b'~').contains(&b) && b != b'='
}

// Query length and collation are fixed for one projection. Use disjoint
// key spaces for ASCII strings and up to seven UTF-16 units. Reserve one
// unused bit for validity and another for equality. A collision only
// replaces a result after an exact key check.
#[cfg(feature = "menu-locale")]
#[inline]
fn window_result(recent: &mut [u128; 256], word: u128, compare: impl FnOnce() -> bool) -> bool {
    const VALID: u128 = 1 << 127;
    const EQUAL: u128 = 1 << 126;
    let mixed = (word as u64) ^ ((word >> 64) as u64).rotate_left(17);
    let index = (mixed.wrapping_mul(0x9e37_79b9_7f4a_7c15) >> 56) as usize;
    let slot = &mut recent[index];
    if (*slot & !EQUAL) != (word | VALID) {
        *slot = word | VALID | if compare() { EQUAL } else { 0 };
    }
    *slot & EQUAL != 0
}

#[cfg(feature = "menu-locale")]
fn contains_matcher<'a>(query: &'a str, locale: &str) -> impl FnMut(&str) -> bool + 'a {
    let collator = search_collator(locale);
    let nfc = icu_normalizer::ComposingNormalizer::new_nfc();
    let query = nfc.normalize(query);
    let simple = !query.is_empty()
        && SIMPLE_SEARCH_LOCALES.contains(&locale)
        && query.bytes().all(simple_character);
    let units: Vec<_> = query.encode_utf16().collect();
    let mut text_units = Vec::new();
    let mut recent = [0u128; 256];
    move |text| {
        if simple && text.bytes().all(simple_character) {
            let q = query.as_bytes();
            return text
                .as_bytes()
                .windows(q.len())
                .any(|s| s[0].eq_ignore_ascii_case(&q[0]) && s[1..].eq_ignore_ascii_case(&q[1..]));
        }
        let collator = collator.as_borrowed();
        // ASCII is already NFC and each byte is one UTF-16 unit. Use the
        // same locale-aware comparison with borrowed substring windows.
        if text.is_ascii() {
            let width = units.len();
            if (1..=8).contains(&width) {
                if text.len() < width {
                    return false;
                }
                let mask = u64::MAX >> (8 * (8 - width));
                let mut word = 0u64;
                for (i, byte) in text.bytes().enumerate() {
                    word = ((word << 8) | u64::from(byte)) & mask;
                    if i + 1 < width {
                        continue;
                    }
                    if window_result(&mut recent, word.into(), || {
                        let window = &text[i + 1 - width..i + 1];
                        collator.compare(&query, window).is_eq()
                    }) {
                        return true;
                    }
                }
                return false;
            }
            return text.len().checked_sub(units.len()).is_some_and(|end| {
                (0..=end).any(|start| {
                    collator
                        .compare(&query, &text[start..start + units.len()])
                        .is_eq()
                })
            });
        }
        text_units.clear();
        text_units.extend(nfc.normalize(text).encode_utf16());
        let width = units.len();
        if text_units.len() < width {
            return false;
        }
        // Exact normalized prefixes are common in short menus. They also
        // avoid probing the cache for the first row of a new projection.
        if text_units.starts_with(&units) {
            return true;
        }
        let memoize = (1..=7).contains(&width);
        let mask = if memoize {
            u128::MAX >> (128 - 16 * width)
        } else {
            0
        };
        let mut word = 0u128;
        if memoize {
            for &unit in &text_units[..width - 1] {
                word = (word << 16) | u128::from(unit);
            }
        }
        // React Aria uses the query's UTF-16 length before applying collation.
        text_units.windows(width).any(|window| {
            if memoize {
                word = ((word << 16) | u128::from(window[width - 1])) & mask;
            }
            // A split surrogate cannot match a well-formed query. ICU would compare it as U+FFFD.
            if (0xdc00..=0xdfff).contains(&window[0])
                || (0xd800..=0xdbff).contains(&window[window.len() - 1])
            {
                return false;
            }
            let compare = || collator.compare_utf16(&units, window).is_eq();
            if memoize {
                window_result(&mut recent, (1 << 112) | word, compare)
            } else {
                compare()
            }
        })
    }
}

#[cfg(not(feature = "menu-locale"))]
fn contains_matcher(query: &str, _locale: &str) -> impl Fn(&str) -> bool {
    let query = query.to_lowercase();
    move |text| text.to_lowercase().contains(&query)
}

#[cfg(feature = "menu-locale")]
pub(crate) fn prefix_matcher<'a>(query: &'a str, locale: &str) -> impl FnMut(&str) -> bool + 'a {
    let collator = search_collator(locale);
    let original = query;
    let query: Vec<_> = query.encode_utf16().collect();
    let mut prefix = Vec::with_capacity(query.len());
    move |text| {
        // ASCII bytes each occupy one UTF-16 unit. Keep the same ICU
        // collator for locale-specific case and punctuation rules.
        let head = &text.as_bytes()[..text.len().min(query.len())];
        if head.is_ascii() {
            return collator
                .as_borrowed()
                .compare(&text[..head.len()], original)
                .is_eq();
        }
        prefix.clear();
        prefix.extend(text.encode_utf16().take(query.len()));
        // A truncated surrogate cannot equal a well-formed Rust query.
        if prefix
            .last()
            .is_some_and(|unit| (0xd800..=0xdbff).contains(unit))
        {
            return false;
        }
        collator
            .as_borrowed()
            .compare_utf16(&prefix, &query)
            .is_eq()
    }
}

#[cfg(not(feature = "menu-locale"))]
pub(crate) fn prefix_matcher(query: &str, _locale: &str) -> impl FnMut(&str) -> bool {
    lowercase_prefix_matcher(query)
}

pub(crate) fn lowercase_prefix_matcher(query: &str) -> impl Fn(&str) -> bool {
    let query = query.to_lowercase();
    move |text| {
        let head = &text.as_bytes()[..text.len().min(query.len())];
        if head.is_ascii() {
            head.eq_ignore_ascii_case(query.as_bytes())
        } else {
            text.to_lowercase().starts_with(&query)
        }
    }
}

pub fn visible_rows_by(
    rows: &[Row<'_>],
    parent: &str,
    matches: impl Fn(&str) -> bool,
) -> Vec<usize> {
    visible_rows_matching(rows, parent, matches)
}

fn visible_rows_matching<'a>(
    rows: impl IntoIterator<Item = impl Borrow<Row<'a>>>,
    parent: &str,
    mut matches: impl FnMut(&str) -> bool,
) -> Vec<usize> {
    project(
        rows,
        |r| classify(r.borrow(), parent, &mut matches),
        |i, _| i,
    )
}

enum Include {
    Skip,
    Header,
    Item,
}

fn classify(row: &Row<'_>, parent: &str, matches: &mut impl FnMut(&str) -> bool) -> Include {
    if row.parent_key != parent {
        Include::Skip
    } else if row.kind == Kind::Section {
        Include::Header
    } else if matches(row.search_text()) {
        Include::Item
    } else {
        Include::Skip
    }
}

// Keep a pending header only until the first matching child. The Slint
// bridge moves matching rows here directly from the tracked model iterator.
fn project<R, T>(
    rows: impl IntoIterator<Item = R>,
    mut include: impl FnMut(&R) -> Include,
    keep: impl Fn(usize, R) -> T,
) -> Vec<T> {
    let mut visible = Vec::new();
    let mut header = None;
    for (index, row) in rows.into_iter().enumerate() {
        match include(&row) {
            Include::Skip => {}
            Include::Header => header = Some(keep(index, row)),
            Include::Item => {
                visible.extend(header.take());
                visible.push(keep(index, row));
            }
        }
    }
    visible
}

#[doc(hidden)]
pub fn project_menu_rows<T>(
    rows: impl Iterator<Item = T>,
    view: impl Fn(&T) -> Row<'_>,
    parent: &str,
    query: &str,
    locale: &str,
) -> Vec<T> {
    if query.is_empty() {
        return project(
            rows,
            |r| classify(&view(r), parent, &mut |_| true),
            |_, r| r,
        );
    }
    let mut matches = contains_matcher(query, locale);
    project(rows, |r| classify(&view(r), parent, &mut matches), |_, r| r)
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
    navigate_index(&MenuRows(rows), key, movement, wrap).map(|index| rows[index].key)
}

/// Shared by the installer so keyboard navigation can read the displayed model on demand.
#[doc(hidden)]
pub fn navigate_index(
    model: &impl Model,
    key: &str,
    movement: Movement<'_>,
    wrap: bool,
) -> Option<usize> {
    let mut collection = Collection::default();
    if !key.is_empty() {
        collection.focus_key(model, key);
    }
    let position = collection.focused_index();
    let (direction, wrap_to) = match movement {
        Movement::First => (Direction::First, None),
        Movement::Last => (Direction::Last, None),
        Movement::Keep if position.is_some() => return position,
        Movement::Keep => (Direction::First, None),
        Movement::Next => (Direction::Next, Some(Direction::First)),
        Movement::Previous => (Direction::Previous, Some(Direction::Last)),
        Movement::Search(input) => {
            return model.search(input, position.unwrap_or(0));
        }
    };
    let now = Instant::now();
    collection.apply(model, Input::Navigate(direction, Modifiers::default()), now);
    if let Some(direction) = wrap_to.filter(|_| wrap && collection.focused_index() == position) {
        collection.apply(model, Input::Navigate(direction, Modifiers::default()), now);
    }
    collection.focused_index()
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
        use ::slint::private_unstable_api::re_exports::PropertyTracker;
        use ::slint::{Model, ModelExt, ModelRc, ModelTracker, SharedString, VecModel};
        use ::std::cell::RefCell;
        use ::std::collections::HashMap;
        use ::std::pin::Pin;
        use ::std::rc::{Rc, Weak};
        use $crate::collection;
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

        type SourceModel = dyn Model<Data = $menu_row>;

        // Keep positions only. Label reads still go to the current source row.
        struct SourceIndex {
            source: Weak<SourceModel>,
            tracker: Pin<Box<PropertyTracker<true>>>,
            keys: RefCell<HashMap<SharedString, usize>>,
        }

        impl Drop for SourceIndex {
            fn drop(&mut self) {
                // A label binding may have observed this index before the last
                // projection was replaced. Let it track the source directly again.
                self.tracker.set_dirty();
            }
        }

        #[derive(Default)]
        struct SourceIndexes(RefCell<Vec<Weak<SourceIndex>>>);

        impl SourceIndexes {
            fn find(&self, source: &Weak<SourceModel>) -> Option<Rc<SourceIndex>> {
                let mut result = None;
                self.0.borrow_mut().retain(|weak| {
                    let Some(index) = weak.upgrade() else {
                        return false;
                    };
                    if index.source.ptr_eq(source) {
                        result = Some(index);
                    }
                    true
                });
                result
            }

            fn find_or_create(&self, source: Weak<SourceModel>) -> Rc<SourceIndex> {
                if let Some(index) = self.find(&source) {
                    return index;
                }
                let index = Rc::new(SourceIndex {
                    source,
                    tracker: Box::pin(PropertyTracker::default()),
                    keys: RefCell::default(),
                });
                self.0.borrow_mut().push(Rc::downgrade(&index));
                index
            }
        }

        fn source_identity(model: &ModelRc<$menu_row>) -> Option<Weak<SourceModel>> {
            let source: Rc<SourceModel> = ::std::convert::TryInto::try_into(model.clone()).ok()?;
            Some(Rc::downgrade(&source))
        }

        // Each live projection owns its source index. The registry can find it by
        // identity without retaining either a discarded projection or the host model.
        struct VisibleRows {
            rows: Vec<$menu_row>,
            indices: HashMap<SharedString, usize>,
            _source_index: Option<Rc<SourceIndex>>,
        }

        impl Model for VisibleRows {
            type Data = $menu_row;

            fn row_count(&self) -> usize {
                self.rows.len()
            }

            fn row_data(&self, index: usize) -> Option<Self::Data> {
                self.rows.get(index).cloned()
            }

            fn model_tracker(&self) -> &dyn ModelTracker {
                &()
            }

            fn as_any(&self) -> &dyn ::std::any::Any {
                self
            }
        }

        fn model_index(rows: &ModelRc<$menu_row>, key: &str) -> Option<usize> {
            if let Some(visible) = rows.as_any().downcast_ref::<VisibleRows>() {
                visible.indices.get(key).copied()
            } else {
                tracked_rows(rows).position(|row| row.key.as_str() == key)
            }
        }

        struct NavigationRows<'a>(&'a ModelRc<$menu_row>);

        impl collection::Model for NavigationRows<'_> {
            fn search_locale(&self) -> Option<&str> {
                None
            }

            fn len(&self) -> usize {
                self.0.row_count()
            }

            fn row(&self, index: usize) -> Option<collection::Row> {
                let row = self.0.row_data_tracked(index)?;
                Some(collection::Row::from(&model_row(&row)))
            }

            fn matches_search(&self, index: usize, matches: &mut dyn FnMut(&str) -> bool) -> bool {
                self.0.row_data_tracked(index).is_some_and(|item| {
                    model_row(&item).matches_search(matches)
                })
            }

            fn index_of(&self, key: &str) -> Option<usize> {
                model_index(self.0, key)
            }
        }

        fn filter_rows(
            indexes: &SourceIndexes,
            model: ModelRc<$menu_row>,
            parent: SharedString,
            query: SharedString,
            locale: &str,
        ) -> ModelRc<$menu_row> {
            let source_index = source_identity(&model).map(|source| indexes.find_or_create(source));
            let rows: Vec<_> = if let Some(source) = source_index
                .as_ref()
                .filter(|index| index.tracker.is_dirty())
            {
                // Each source row already has to be read for this filter. Register all
                // notifications and collect the key positions during that same read.
                source.tracker.as_ref().evaluate(|| {
                    let iter = tracked_rows(&model);
                    // Bound the initial reservation for a sparse host model
                    // that can end before its advertised row count.
                    let capacity = iter.size_hint().1.unwrap_or(0).min(64 * 1024);
                    let mut keys = HashMap::with_capacity(capacity);
                    let rows = menus::project_menu_rows(
                        iter.enumerate().map(|(index, row)| {
                            keys.entry(row.key.clone()).or_insert(index);
                            row
                        }),
                        model_row,
                        parent.as_str(),
                        query.as_str(),
                        locale,
                    );
                    *source.keys.borrow_mut() = keys;
                    rows
                })
            } else {
                menus::project_menu_rows(
                    tracked_rows(&model),
                    model_row,
                    parent.as_str(),
                    query.as_str(),
                    locale,
                )
            };
            let mut indices = HashMap::with_capacity(rows.len());
            for (position, row) in rows.iter().enumerate() {
                indices.entry(row.key.clone()).or_insert(position);
            }
            ModelRc::new(VisibleRows {
                rows,
                indices,
                _source_index: source_index,
            })
        }

        let logic = $global;
        let source_indexes = Rc::new(SourceIndexes::default());
        logic.on_default_visible_rows({
            let source_indexes = source_indexes.clone();
            move |model, parent, query| filter_rows(&source_indexes, model, parent, query, "en-US")
        });
        logic.on_default_visible_rows_in_locale({
            let source_indexes = source_indexes.clone();
            move |model, parent, query, locale| {
                filter_rows(&source_indexes, model, parent, query, locale.as_str())
            }
        });
        logic.on_default_index_of(move |rows, key| {
            if let Some(index) = source_identity(&rows)
                .and_then(|source| source_indexes.find(&source))
                .filter(|index| !index.tracker.is_dirty())
            {
                index
                    .tracker
                    .as_ref()
                    .register_as_dependency_to_current_binding();
                return index
                    .keys
                    .borrow()
                    .get(key.as_str())
                    .map_or(-1, |&index| index as i32);
            }
            model_index(&rows, key.as_str()).map_or(-1, |index| index as i32)
        });
        logic.on_default_menu_measurements(|count| {
            ModelRc::new(VecModel::from(vec![Default::default(); count.max(0) as usize]))
        });
        logic.on_default_menu_columns(|rows| {
            let mut columns = rows.row_data(0).unwrap_or_default();
            rows.model_tracker().track_row_count_changes();
            for row in (0..rows.row_count()).filter_map(|index| rows.row_data_tracked(index)) {
                columns.label = columns.label.max(row.label);
                columns.indicator = columns.indicator.max(row.indicator);
                columns.icon = columns.icon.max(row.icon);
                columns.shortcut = columns.shortcut.max(row.shortcut);
                columns.branch = columns.branch.max(row.branch);
            }
            columns
        });
        logic.on_default_menu_heights(|count| {
            ModelRc::new(VecModel::from(vec![0.0; count.max(0) as usize]))
        });
        logic.on_default_menu_offsets(|heights, minimum_height| {
            heights.model_tracker().track_row_count_changes();
            let mut offsets = Vec::with_capacity(heights.row_count() + 1);
            offsets.push(0.0);
            let mut y = 0.0;
            for index in 0..heights.row_count() {
                y += heights.row_data_tracked(index).unwrap_or_default().max(minimum_height);
                offsets.push(y);
            }
            ModelRc::new(VecModel::from(offsets))
        });
        logic.on_default_measured_row_at(|layout, offset| {
            let mut first = 1;
            let mut end = layout.row_count();
            while first < end {
                let index = first + (end - first) / 2;
                if layout.row_data(index).unwrap_or_default() <= offset {
                    first = index + 1;
                } else {
                    end = index;
                }
            }
            first
                .min(layout.row_count().saturating_sub(1))
                .saturating_sub(1) as i32
        });
        logic.on_default_section_gaps(|rows| {
            let mut seen_section = false;
            let mut gaps = 0;
            let offsets = tracked_rows(&rows)
                .map(|row| {
                    if row.kind == <$row_kind>::Section {
                        gaps += i32::from(seen_section);
                        seen_section = true;
                    }
                    gaps
                })
                .collect::<Vec<_>>();
            ModelRc::new(VecModel::from(offsets))
        });
        logic.on_default_release_pane(|slots, depth, x, y| {
            // Later open panels paint on top. Ignore retained closing slots.
            let open = slots.row_count().min(depth.max(0) as usize);
            (0..open)
                .rev()
                .find_map(|index| {
                    let bounds = slots.row_data(index)?.bounds;
                    (x >= bounds.x
                        && x < bounds.x + bounds.width
                        && y >= bounds.y
                        && y < bounds.y + bounds.height)
                        .then_some(index as i32 + 1)
                })
                .unwrap_or(0)
        });
        logic.on_default_row_at(|gaps, offset, row_height, gap_height| {
            // A divider band is part of the following heading's frame.
            let mut first = 0;
            let mut end = gaps.row_count();
            while first < end {
                let index = first + (end - first) / 2;
                let prior_gaps = index
                    .checked_sub(1)
                    .and_then(|previous| gaps.row_data(previous));
                let top =
                    index as f32 * row_height + prior_gaps.unwrap_or_default() as f32 * gap_height;
                if top <= offset {
                    first = index + 1;
                } else {
                    end = index;
                }
            }
            first.saturating_sub(1) as i32
        });
        logic.on_default_navigate(|model, key, movement, query, wrap| {
            let movement = match movement {
                <$menu_movement>::First => Movement::First,
                <$menu_movement>::Last => Movement::Last,
                <$menu_movement>::Next => Movement::Next,
                <$menu_movement>::Previous => Movement::Previous,
                <$menu_movement>::Keep => Movement::Keep,
                <$menu_movement>::Search => Movement::Search(query.as_str()),
            };
            menus::navigate_index(&NavigationRows(&model), key.as_str(), movement, wrap)
                .and_then(|index| model.row_data_tracked(index))
                .map_or_else(SharedString::default, |row| row.key)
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

    #[cfg(feature = "menu-locale")]
    #[test]
    fn simple_search_alphabet_has_independent_primary_weights() {
        use icu_collator::provider::{CollationRootV1, CollationTailoringV1};
        use icu_provider::prelude::*;
        let blob = icu_provider_blob::BlobDataProvider::try_new_from_static_blob(include_bytes!(
            "../data/menu-search-collation.postcard"
        ))
        .unwrap();
        let lookup = icu_provider_adapters::fallback::LocaleFallbackProvider::new(
            blob,
            icu_locale_fallback::LocaleFallbacker::new().static_to_owned(),
        );
        let p = lookup.as_deserializing();
        let root: DataPayload<CollationRootV1> = p.load(Default::default()).unwrap().payload;
        // ICU4X 2.4.0 elements.rs (Tag, CollationElement32::index and
        // to_ce_simple_or_long_primary). Reject contextual mappings, ignored
        // primary weights and expansions when the packaged data changes.
        for tag in SIMPLE_SEARCH_LOCALES {
            let locale: icu_locale_core::Locale = tag.parse().unwrap();
            let prefs = icu_collator::CollatorPreferences::from(&locale);
            let locale = CollationTailoringV1::make_locale(prefs.locale_preferences);
            let req = DataRequest {
                id: DataIdentifierBorrowed::for_marker_attributes_and_locale(
                    DataMarkerAttributes::from_str_or_panic("search"),
                    &locale,
                ),
                ..Default::default()
            };
            let tailored: DataPayload<CollationTailoringV1> = p.load(req).unwrap().payload;
            let collator = search_collator(tag);
            let alphabet: Vec<_> = (0u8..=127).filter(|&b| simple_character(b)).collect();
            for &c in &alphabet {
                // A fallback CE32 in the search data selects the root trie.
                assert_eq!(tailored.get().trie.get(c as char), 0xc0, "{tag} {c}");
                let mut ce = root.get().trie.get(c as char);
                if c.is_ascii_digit() {
                    assert_eq!(ce as u8, 0xca);
                    ce = root.get().ce32s.get((ce >> 13) as usize).unwrap();
                }
                assert!((ce as u8) < 0xc0 && ce >> 16 != 0, "{tag} {c} {ce:x}");
                for &other in &alphabet {
                    assert_eq!(
                        collator.as_borrowed().compare_utf8(&[c], &[other]).is_eq(),
                        c.eq_ignore_ascii_case(&other),
                        "{tag} {c} {other}"
                    );
                }
            }
        }
    }

    #[test]
    fn ascii_prefix_shortcut_preserves_lowercase_context() {
        for q in ["", "Ab", "Β", "i", "k", "ος", "É", "🙂"] {
            for text in ["", "A", "aB", "ABİ", "İstanbul", "K", "ΟΣΑ", "École", "🙂"] {
                assert_eq!(
                    lowercase_prefix_matcher(q)(text),
                    text.to_lowercase().starts_with(&q.to_lowercase()),
                    "{q:?} / {text:?}"
                );
            }
        }
    }

    #[cfg(feature = "menu-locale")]
    #[test]
    fn borrowed_ascii_prefix_keeps_utf16_collation() {
        for locale in ["en-US", "tr-TR", "es-ES"] {
            let collator = search_collator(locale);
            for q in ["i", "İ", "a", "A-", "é", "abc", "🙂", ""] {
                let mut matches = prefix_matcher(q, locale);
                let units: Vec<_> = q.encode_utf16().collect();
                for text in ["", "I", "Izmir", "a-É", "abcİ", "e", "AB", "🙂"] {
                    let head: Vec<_> = text.encode_utf16().take(units.len()).collect();
                    let expected = !head
                        .last()
                        .is_some_and(|unit| (0xd800..=0xdbff).contains(unit))
                        && collator.as_borrowed().compare_utf16(&head, &units).is_eq();
                    assert_eq!(matches(text), expected, "{locale} / {q:?} / {text:?}");
                }
            }
        }
    }

    #[cfg(feature = "menu-locale")]
    #[test]
    fn borrowed_ascii_substrings_keep_normalized_utf16_collation() {
        let nfc = icu_normalizer::ComposingNormalizer::new_nfc();
        for locale in ["en-US", "tr-TR", "es-ES", "sv-SE", "th-TH"] {
            let collator = search_collator(locale);
            for query in [
                "i",
                "ı",
                "İ",
                "a b",
                "A-B",
                "Cafe\u{0301}",
                "å",
                "🙂",
                "\u{fffd}",
            ] {
                let mut matcher = contains_matcher(query, locale);
                let query_units: Vec<_> = nfc.normalize(query).encode_utf16().collect();
                for label in [
                    "",
                    "A",
                    "I",
                    "Is",
                    "A-B",
                    "a b",
                    "Cafe",
                    "Cafe\u{0301}",
                    "Café",
                    "Are",
                    "Åre",
                    "🙂I",
                    "🙂\u{fffd}",
                ] {
                    let text: Vec<_> = nfc.normalize(label).encode_utf16().collect();
                    let expected = text.windows(query_units.len()).any(|slice| {
                        !(0xdc00..=0xdfff).contains(&slice[0])
                            && !(0xd800..=0xdbff).contains(&slice[slice.len() - 1])
                            && collator
                                .as_borrowed()
                                .compare_utf16(&query_units, slice)
                                .is_eq()
                    });
                    assert_eq!(matcher(label), expected, "{locale} / {query:?} / {label:?}");
                }
            }
        }
    }

    #[cfg(feature = "menu-locale")]
    #[test]
    fn mixed_script_search_matches_uncached_utf16_windows() {
        let nfc = icu_normalizer::ComposingNormalizer::new_nfc();
        for locale in SIMPLE_SEARCH_LOCALES.iter().copied().chain([
            "tr-TR",
            "de-DE",
            "es-ES",
            "en-US-u-kn-true",
        ]) {
            let collator = search_collator(locale);
            for query in [
                "i",
                "\0",
                "a=",
                "报告",
                "文🙂",
                "项目记录",
                "éa🙂b",
                "I000001",
                "01234567",
                "\u{fffd}",
                "a\u{301}b",
                "\u{ffff}\u{efff}abc",
            ] {
                let needle: Vec<_> = nfc.normalize(query).encode_utf16().collect();
                let mut matches = contains_matcher(query, locale);
                for i in 0..32 {
                    for label in [
                        format!("\0{i}I000001!"),
                        format!("文件 {i:07} 合同副本.txt"),
                        format!("🙂{i}文🙂\u{ffff}\u{efff}abc"),
                        format!("=I{i}报告e\u{301}a🙂b"),
                        format!("x{query}x"),
                        format!("a\u{301}b{i}01234567"),
                    ] {
                        let text: Vec<_> = nfc.normalize(&label).encode_utf16().collect();
                        let expected = text.windows(needle.len()).any(|w| {
                            !(0xdc00..=0xdfff).contains(&w[0])
                                && !(0xd800..=0xdbff).contains(&w[w.len() - 1])
                                && collator.as_borrowed().compare_utf16(&needle, w).is_eq()
                        });
                        assert_eq!(
                            matches(&label),
                            expected,
                            "{locale} / {label:?} / {query:?}"
                        );
                    }
                }
            }
        }
    }

    #[cfg(feature = "menu-locale")]
    #[test]
    fn substring_cache_preserves_exact_windows_across_collisions() {
        // More distinct windows than slots, including NULs, the eight-byte
        // key boundary and the longer uncached path. Check hits after misses.
        for locale in ["en-US", "tr-TR"] {
            let collator = search_collator(locale);
            for query in ["\0", "i", "I07", "I0000256", "I0000256!", "0000000\0"] {
                let mut matcher = contains_matcher(query, locale);
                let units: Vec<_> = query.encode_utf16().collect();
                for i in 0..512 {
                    let label = format!("i{i:07}!\0{i:07}\0");
                    let encoded: Vec<_> = label.encode_utf16().collect();
                    let expected = encoded
                        .windows(units.len())
                        .any(|window| collator.as_borrowed().compare_utf16(&units, window).is_eq());
                    assert_eq!(matcher(&label), expected, "{locale} / {query:?} / {i}");
                    assert!(matcher(query));
                    assert_eq!(matcher(&label), expected);
                }
            }
        }
    }

    #[cfg(feature = "menu-locale")]
    #[test]
    fn search_collators_follow_locale_changes_and_keep_live_matchers_valid() {
        use std::rc::Rc;

        let en = search_collator("en-US");
        assert!(Rc::ptr_eq(&en, &search_collator("en-US")));
        let mut en_prefix = prefix_matcher("i", "en-US");
        let mut en_substring = contains_matcher("i", "en-US");
        let mut tr_prefix = prefix_matcher("i", "tr-TR");
        assert!(Rc::ptr_eq(&en, &search_collator("en-US")));
        let mut tr_substring = contains_matcher("i", "tr-TR");
        let mut invalid_prefix = prefix_matcher("i", "invalid locale");
        let mut invalid_substring = contains_matcher("i", "invalid locale");
        assert!(en_prefix("I") && en_substring(" I"));
        assert!(!tr_prefix("I") && !tr_substring(" I"));
        assert!(invalid_prefix("I") && invalid_substring(" I"));
        let en_again = search_collator("en-US");
        assert!(!Rc::ptr_eq(&en, &en_again));

        let long = format!("tr-TR-x-{}example", "example-".repeat(8));
        assert!(!prefix_matcher("i", &long)("I"));
        assert!(!contains_matcher("i", &long)(" I"));
        assert!(!Rc::ptr_eq(
            &search_collator(&long),
            &search_collator(&long)
        ));
        assert!(Rc::ptr_eq(&en_again, &search_collator("en-US")));
    }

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
    fn command_menu_prefixes_keep_plain_lowercase_matching() {
        let unnamed = [Row {
            label: "",
            ..row("item", true, Kind::Item)
        }];
        assert_eq!(
            navigate(&unnamed, "", Movement::Search(""), true),
            Some("item")
        );
        let rows = [
            row("École", true, Kind::Item),
            row("Echo", true, Kind::Item),
        ];
        assert_eq!(
            navigate(&rows, "", Movement::Search("e"), true),
            Some("Echo")
        );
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

    #[cfg(feature = "menu-locale")]
    #[test]
    fn localized_search_preserves_row_keys_and_search_text() {
        let mut tea = row("tea", false, Kind::Item);
        tea.search_text = "Cafe\u{0301}";
        let rows = [
            row("Drinks", false, Kind::Section),
            tea,
            row("Cities", false, Kind::Section),
            row("ISPARTA", true, Kind::Item),
            row("Åre", true, Kind::Item),
        ];
        assert_eq!(visible_rows(&rows, "", "cafe"), [0, 1]);
        assert!(visible_rows(&rows, "", "tea").is_empty());
        assert_eq!(visible_rows_in_locale(&rows, "", "ıs", "tr-TR"), [2, 3]);
        assert!(visible_rows_in_locale(&rows, "", "is", "tr-TR").is_empty());
        assert_eq!(
            visible_rows_in_locale(&rows, "", "is", "invalid tag"),
            [2, 3]
        );
        assert_eq!(visible_rows(&rows, "", "are"), [2, 4]);
        assert!(visible_rows_in_locale(&rows, "", "are", "sv-SE").is_empty());
        assert_eq!(
            visible_rows(&[row("Café Noir", true, Kind::Item)], "", "Cafe\u{0301}"),
            [0]
        );
    }

    #[cfg(feature = "menu-locale")]
    #[test]
    fn localized_search_uses_search_tailoring_and_keeps_punctuation() {
        for (locale, label, query, expected) in [
            ("en-US", "أ", "ا", true),
            ("en-US", "ا", "أ", true),
            ("ar", "ب", "ت", false),
            ("cs", "dž", "dz", true),
            ("cs", "dž", "tz", false),
            ("lt", "dž", "dz", true),
            ("th-TH", "A-B", "a b", false),
            ("th-TH", "A-B", "a-b", true),
            ("en-US", "🍎", "\u{fffd}", false),
            ("en-US", "🍎\u{fffd}", "\u{fffd}", true),
            ("en-US", "\u{fffd}", "🍎", false),
        ] {
            let rows = [row(label, true, Kind::Item)];
            let visible = visible_rows_in_locale(&rows, "", query, locale);
            assert_eq!(
                !visible.is_empty(),
                expected,
                "{locale}: {label:?} / {query:?}"
            );
        }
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
