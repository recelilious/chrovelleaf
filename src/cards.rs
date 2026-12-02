//! Viewport geometry and spatial navigation for native card and SelectBox collections.

use crate::{
    cards_tokens::{CARD_GAPS, CARD_WIDTHS, OPTION_GAP, OPTION_WIDTHS},
    collection::{Change, Collection, Direction, Input, Model, Modifiers},
};
use std::time::Instant;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, PartialOrd, Ord)]
pub enum Size {
    Xs,
    S,
    #[default]
    M,
    L,
    Xl,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum Density {
    Compact,
    #[default]
    Regular,
    Spacious,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum Orientation {
    #[default]
    Vertical,
    Horizontal,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Arrow {
    Start,
    End,
    Up,
    Down,
}

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Rect {
    pub x: f32,
    pub y: f32,
    pub width: f32,
    pub height: f32,
}

impl Rect {
    fn right(self) -> f32 {
        self.x + self.width
    }

    fn bottom(self) -> f32 {
        self.y + self.height
    }

    /// Find a scroll position that brings the item into view.
    pub fn reveal(self, scroll: f32, viewport_height: f32, padding: f32) -> f32 {
        if self.y - padding < scroll || self.height + 2. * padding > viewport_height {
            (self.y - padding).max(0.)
        } else {
            scroll.max(self.bottom() + padding - viewport_height)
        }
    }
}

#[derive(Clone, Copy, Debug, Default)]
pub struct CardGeometry {
    pub count: usize,
    pub viewport_width: f32,
    pub requested_size: Size,
    pub density: Density,
}

/// Cache placement until the model or geometry changes. Scrolling queries only the
/// visible range of a regular grid, or performs a binary search in each waterfall column.
pub struct Layout {
    size: Size,
    count: usize,
    columns: usize,
    inset: f32,
    top: f32,
    width: f32,
    x_gap: f32,
    y_gap: f32,
    content_height: f32,
    orientation: Option<Orientation>,
    placement: Placement,
}

enum Placement {
    Uniform(f32),
    Waterfall {
        rects: Vec<Rect>,
        members: Vec<Vec<usize>>,
    },
}

impl Layout {
    fn card_columns(options: CardGeometry) -> Self {
        let width = options.viewport_width.max(0.).floor();
        let bounds = |size: Size| {
            let (min, max) = CARD_WIDTHS[size as usize];
            let gap = CARD_GAPS[size as usize][options.density as usize];
            (min as f32, max as f32, gap as f32)
        };
        let size = [Size::Xl, Size::L, Size::M, Size::S]
            .into_iter()
            .find(|&size| {
                let (min, _, gap) = bounds(size);
                size <= options.requested_size && width >= 2. * min + 3. * gap
            })
            .unwrap_or(Size::Xs);
        let (min, max, y_gap) = bounds(size);
        let columns = ((width / (min + y_gap)).floor() as usize).max(1);
        let n = columns as f32;
        let item_width = ((width - y_gap * n) / n)
            .floor()
            .clamp(min.min(width), max.min(width));
        let unused = width - n * item_width;
        let x_gap = (unused / (n + 1.)).floor();
        let inset = x_gap + ((unused - x_gap * (n + 1.)) / 2.).floor();
        Self {
            size,
            count: options.count,
            columns,
            inset,
            top: y_gap,
            width: item_width,
            x_gap,
            y_gap,
            content_height: 0.,
            orientation: None,
            placement: Placement::Uniform(1.),
        }
    }

    /// A regular grid with a common height. Use `None` for the upstream size estimate.
    pub fn grid(options: CardGeometry, row_height: Option<f32>) -> Self {
        let mut layout = Self::card_columns(options);
        layout.set_uniform(row_height.unwrap_or(layout.width));
        layout
    }

    /// Place each variable-height item in the shortest column. The callback receives
    /// its index, actual width and effective size. Rebuild when the measurements change.
    pub fn waterfall(options: CardGeometry, measure: impl Fn(usize, f32, Size) -> f32) -> Self {
        let mut layout = Self::card_columns(options);
        let mut rects = Vec::with_capacity(layout.count);
        let mut ends = vec![layout.top; layout.columns];
        let mut members = vec![Vec::new(); layout.columns];
        for index in 0..layout.count {
            let col = (0..layout.columns)
                .min_by(|&a, &b| ends[a].total_cmp(&ends[b]))
                .unwrap();
            let rect = Rect {
                x: layout.x(col),
                y: ends[col],
                width: layout.width,
                height: measure(index, layout.width, layout.size).max(1.),
            };
            rects.push(rect);
            members[col].push(index);
            ends[col] = rect.bottom() + layout.y_gap;
        }
        if layout.count > 0 {
            layout.content_height = ends.into_iter().fold(0., f32::max);
        }
        layout.placement = Placement::Waterfall { rects, members };
        layout
    }

    /// Center equal-width options in wrapping rows for the selected orientation.
    pub fn options(
        count: usize,
        width: f32,
        orientation: Orientation,
        height: f32,
        coarse: bool,
    ) -> Self {
        let gap = OPTION_GAP as f32 * scale(coarse);
        let width = width.max(0.);
        let item_width = (OPTION_WIDTHS[orientation as usize] as f32 * scale(coarse)).min(width);
        let columns =
            (((width + gap) / (item_width + gap)).floor() as usize).clamp(1, count.max(1));
        let used = columns as f32 * item_width + (columns - 1) as f32 * gap;
        let mut layout = Self {
            size: Size::M,
            count,
            columns,
            inset: ((width - used) / 2.).floor(),
            top: 0.,
            width: item_width,
            x_gap: gap,
            y_gap: gap,
            content_height: 0.,
            orientation: Some(orientation),
            placement: Placement::Uniform(1.),
        };
        layout.set_uniform(height);
        layout
    }

    fn set_uniform(&mut self, height: f32) {
        let height = height.max(1.);
        let rows = self.count.div_ceil(self.columns);
        self.placement = Placement::Uniform(height);
        self.content_height = if rows == 0 {
            0.
        } else {
            rows as f32 * (height + self.y_gap) - self.y_gap + 2. * self.top
        };
    }

    pub fn size(&self) -> Size {
        self.size
    }
    pub fn columns(&self) -> usize {
        self.columns
    }
    pub fn content_height(&self) -> f32 {
        self.content_height
    }

    pub fn rect(&self, index: usize) -> Option<Rect> {
        if index >= self.count {
            return None;
        }
        Some(match &self.placement {
            Placement::Uniform(height) => Rect {
                x: self.x(index % self.columns),
                y: self.top + (index / self.columns) as f32 * (height + self.y_gap),
                width: self.width,
                height: *height,
            },
            Placement::Waterfall { rects, .. } => rects[index],
        })
    }

    pub fn visible(&self, scroll: f32, viewport_height: f32, overscan: f32) -> Vec<usize> {
        let top = (scroll - overscan).max(0.);
        let bottom = scroll + viewport_height + overscan;
        if bottom <= top {
            return Vec::new();
        }
        match &self.placement {
            Placement::Uniform(height) => {
                let stride = height + self.y_gap;
                let first = ((top - self.top + self.y_gap) / stride).floor() as usize;
                let last = ((bottom - self.top) / stride).ceil() as usize;
                let bound = |row: usize| row.saturating_mul(self.columns).min(self.count);
                (bound(first)..bound(last)).collect()
            }
            Placement::Waterfall { rects, members } => {
                let mut visible = Vec::new();
                for column in members {
                    let start = column.partition_point(|&index| rects[index].bottom() <= top);
                    visible.extend(
                        column[start..]
                            .iter()
                            .copied()
                            .take_while(|&i| rects[i].y < bottom),
                    );
                }
                visible.sort_unstable();
                visible
            }
        }
    }

    /// Apply an input with this layout's range selection policy. Use this for keyboard
    /// and pointer selection so both share the same anchor and previous range.
    pub fn apply(
        &self,
        state: &mut Collection,
        model: &impl Model,
        input: Input<'_>,
        now: Instant,
    ) -> Change {
        state.apply_with_range(model, input, now, |from, to| {
            let Placement::Waterfall { rects, .. } = &self.placement else {
                return None;
            };
            let (from, to) = (*rects.get(from)?, *rects.get(to)?);
            let left = from.x.min(to.x);
            let right = from.right().max(to.right());
            let top = from.y.min(to.y);
            let bottom = from.bottom().max(to.bottom());
            Some(
                self.visible(top, bottom - top, 0.)
                    .into_iter()
                    .filter(|&index| {
                        let rect = rects[index];
                        let width = (right.min(rect.right()) - left.max(rect.x)).max(0.);
                        let height = (bottom.min(rect.bottom()) - top.max(rect.y)).max(0.);
                        width * height > rect.width * rect.height / 2.
                    })
                    .collect(),
            )
        })
    }

    fn waterfall_side(
        &self,
        rects: &[Rect],
        mut index: usize,
        forward: bool,
        enabled: impl Fn(usize) -> bool,
    ) -> Option<usize> {
        loop {
            let origin = rects[index];
            let (target, _) = self
                .visible(origin.y, origin.height, 0.)
                .into_iter()
                .filter_map(|candidate| {
                    if candidate == index {
                        return None;
                    }
                    let rect = rects[candidate];
                    let distance = if forward {
                        rect.x - origin.right()
                    } else {
                        origin.x - rect.right()
                    };
                    let overlap = origin.bottom().min(rect.bottom()) - origin.y.max(rect.y);
                    (distance >= 0.).then_some((candidate, distance - overlap))
                })
                .min_by(|(a, distance_a), (b, distance_b)| {
                    distance_a.total_cmp(distance_b).then(a.cmp(b))
                })?;
            if enabled(target) {
                return Some(target);
            }
            // Continue from a disabled neighbor in the same direction, as the list delegate does.
            index = target;
        }
    }

    /// Apply a spatial arrow through ListView's shared focus and selection policy.
    /// Mirror start/end in the Slint presenter for right-to-left content.
    pub fn navigate(
        &self,
        state: &mut Collection,
        model: &impl Model,
        arrow: Arrow,
        modifiers: Modifiers,
        now: Instant,
    ) -> Change {
        let enabled = |index| model.row(index).is_some_and(|row| !row.disabled);
        let Some(index) = state.focused_index().filter(|&i| i < self.count) else {
            return self.apply(
                state,
                model,
                Input::Navigate(Direction::First, modifiers),
                now,
            );
        };
        let forward = matches!(arrow, Arrow::End | Arrow::Down);
        let adjacent = || {
            if forward {
                (index + 1..self.count).find(|&i| enabled(i))
            } else {
                (0..index).rev().find(|&i| enabled(i))
            }
        };
        let target = match (&self.placement, arrow, self.orientation) {
            (_, Arrow::Up | Arrow::Down, Some(Orientation::Horizontal)) => adjacent(),
            (_, Arrow::Start | Arrow::End, Some(Orientation::Horizontal)) => {
                adjacent().filter(|&i| i / self.columns == index / self.columns)
            }
            (Placement::Waterfall { rects, .. }, Arrow::Start | Arrow::End, _) => {
                self.waterfall_side(rects, index, forward, enabled)
            }
            (_, Arrow::Start | Arrow::End, _) => adjacent(),
            (Placement::Uniform(_), _, _) => {
                let row = index / self.columns;
                let column = index % self.columns;
                let rows = self.count.div_ceil(self.columns);
                let candidates =
                    |range: std::ops::Range<usize>| range.map(|r| r * self.columns + column);
                if forward {
                    candidates(row + 1..rows).find(|&i| i < self.count && enabled(i))
                } else {
                    candidates(0..row).rev().find(|&i| enabled(i))
                }
            }
            (Placement::Waterfall { members, .. }, _, _) => {
                let (column, at) = members
                    .iter()
                    .find_map(|column| column.binary_search(&index).ok().map(|at| (column, at)))
                    .unwrap();
                if forward {
                    column[at + 1..].iter().copied().find(|&i| enabled(i))
                } else {
                    column[..at].iter().rev().copied().find(|&i| enabled(i))
                }
            }
        };
        let Some(target) = target else {
            return Change {
                handled: true,
                ..Change::default()
            };
        };
        let distance = target.abs_diff(index);
        let direction = if target < index {
            Direction::PageUp(distance)
        } else {
            Direction::PageDown(distance)
        };
        self.apply(state, model, Input::Navigate(direction, modifiers), now)
    }

    fn x(&self, column: usize) -> f32 {
        self.inset + column as f32 * (self.width + self.x_gap)
    }
}

fn scale(coarse: bool) -> f32 {
    if coarse {
        1.25
    } else {
        1.
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::collection::{Mode, Options, Row};

    fn geometry(count: usize, width: f32) -> CardGeometry {
        CardGeometry {
            count,
            viewport_width: width,
            ..CardGeometry::default()
        }
    }

    #[test]
    fn regular_grid_resizes_and_realizes_only_the_visible_rows() {
        let wide = Layout::grid(geometry(1_000_000, 620.), None);
        assert_eq!((wide.size(), wide.columns()), (Size::M, 2));
        assert_eq!(
            wide.rect(0),
            Some(Rect {
                x: 20.,
                y: 16.,
                width: 280.,
                height: 280.
            })
        );
        let last = 999_999;
        let tail = wide.rect(last).unwrap();
        let visible = wide.visible(tail.y - 239., 355., 32.);
        assert!(visible.contains(&last));
        assert!(visible.len() <= 6);
        let narrow = Layout::grid(geometry(1_000_000, 384.), None);
        assert_eq!(narrow.size(), Size::S);
        assert_eq!(narrow.rect(0).unwrap().width, 180.);
        let small = Layout::grid(geometry(1, 70.), None);
        assert_eq!(small.rect(0).unwrap().width, 70.);
    }

    #[test]
    fn waterfall_places_shortest_first_and_restricts_the_query() {
        let layout = Layout::waterfall(geometry(1000, 620.), |index, _, _| {
            if index % 2 == 0 {
                100.
            } else {
                260.
            }
        });
        let a = layout.rect(0).unwrap();
        let b = layout.rect(1).unwrap();
        assert!(a.x < b.x);
        assert_eq!(a.y, b.y);
        let c = layout.rect(2).unwrap();
        assert_eq!(c.x, a.x);
        assert_eq!(c.y, a.bottom() + 16.);
        let visible = layout.visible(300., 200., 0.);
        assert!(!visible.contains(&0));
        assert!(visible.len() <= 6);
        assert!(visible.iter().all(|&i| {
            let r = layout.rect(i).unwrap();
            r.y < 500. && r.bottom() > 300.
        }));
    }

    struct Rows(Vec<&'static str>, Option<&'static str>);

    impl Model for Rows {
        fn len(&self) -> usize {
            self.0.len()
        }
        fn row(&self, index: usize) -> Option<Row> {
            let key = self.0.get(index)?.to_string();
            Some(Row {
                disabled: Some(key.as_str()) == self.1,
                search_text: key.clone(),
                key,
                has_action: false,
            })
        }
    }

    #[test]
    fn arrows_and_range_share_the_collection_key_state() {
        let now = Instant::now();
        let mut rows = Rows(vec!["a", "b", "c", "d", "e", "f"], Some("b"));
        let layout = Layout::grid(geometry(rows.len(), 620.), None);
        let mut state = Collection::new(Options {
            mode: Mode::Multiple,
            ..Options::default()
        });
        let plain = Modifiers::default();
        state.apply(&rows, Input::EnterView, now);
        state.apply(&rows, Input::SelectKey(plain), now);
        layout.navigate(&mut state, &rows, Arrow::End, plain, now);
        assert_eq!(state.focused_key(), Some("c"));
        layout.navigate(
            &mut state,
            &rows,
            Arrow::Down,
            Modifiers {
                extend: true,
                toggle: false,
            },
            now,
        );
        assert_eq!(state.focused_key(), Some("e"));
        assert!(["a", "c", "d", "e"]
            .iter()
            .all(|key| state.selection().contains(key)));
        assert!(!state.selection().contains("b"));
        rows.0.swap(0, 4);
        state.reconcile(&rows);
        assert_eq!(state.focused_index(), Some(0));
        assert!(state.selection().contains("a"));
    }

    #[test]
    fn waterfall_arrows_and_range_follow_rectangles() {
        use crate::collection::Selection;

        let now = Instant::now();
        let rows = Rows(vec!["a", "b", "c", "d"], None);
        let layout = Layout::waterfall(geometry(4, 620.), |index, _, _| {
            [100., 300., 100., 100.][index]
        });
        let mut state = Collection::new(Options {
            mode: Mode::Multiple,
            ..Options::default()
        });
        let plain = Modifiers::default();
        let shift = Modifiers {
            extend: true,
            ..plain
        };
        let keys =
            |keys: &[&str]| Selection::Keys(keys.iter().map(|key| key.to_string()).collect());

        assert_eq!(layout.rect(2).unwrap().x, layout.rect(3).unwrap().x);
        assert!(state.focus_key(&rows, "a"));
        layout.apply(&mut state, &rows, Input::SelectKey(plain), now);
        layout.navigate(&mut state, &rows, Arrow::Down, shift, now);
        assert_eq!(state.focused_key(), Some("c"));
        assert_eq!(*state.selection(), keys(&["a", "c"]));
        layout.navigate(&mut state, &rows, Arrow::Up, shift, now);
        assert_eq!(*state.selection(), keys(&["a"]));
        layout.navigate(&mut state, &rows, Arrow::Down, shift, now);
        layout.navigate(&mut state, &rows, Arrow::End, plain, now);
        assert_eq!(state.focused_key(), Some("b"));
        assert_eq!(*state.selection(), keys(&["a", "c"]));
    }
}
