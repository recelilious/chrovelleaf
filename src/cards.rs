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

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum MeasuredLayout {
    Grid,
    Waterfall,
}

/// Geometry and key mapping from the last published layout.
pub struct Reflow<'a> {
    pub layout: &'a Layout,
    /// The lower viewport edge in content coordinates, excluding overscan.
    pub viewport_bottom: f32,
    /// Map each current index to the previous index of the same key.
    pub previous_index: &'a dyn Fn(usize) -> Option<usize>,
}

/// Cache placement until the model or geometry changes. Scrolling queries only the
/// visible range of a grid or performs a binary search in each waterfall column.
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
    measurements: Option<MeasuredCache>,
}

struct MeasuredCache {
    samples: Vec<Option<f32>>,
    // Per-column indices which were assigned to a column other than the shortest.
    // Once outside the retained band they can change an otherwise unaffected prefix.
    retained: Vec<Vec<usize>>,
}

enum Placement {
    Uniform(f32),
    MeasuredGrid(Vec<Rect>),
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
            measurements: None,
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
        Self::card_columns(options).place_waterfall(None, |index, width, size| {
            (measure(index, width, size).max(1.), None)
        })
    }

    /// Reflow after geometry or intrinsic height changes. Supply samples for the
    /// requested width and size. Unmeasured items reuse the prior keyed geometry
    /// as an estimate or start at the card width. Cache the result between changes.
    pub fn measured(
        options: CardGeometry,
        kind: MeasuredLayout,
        previous: Option<Reflow<'_>>,
        measure: impl Fn(usize, f32, Size) -> Option<f32>,
    ) -> Self {
        Self::build_measured(options, kind, previous, measure, None)
    }

    /// Build a measured layout that can accept batches of changed samples by index.
    /// Use a full rebuild with the keyed `Reflow` map when geometry or model order changes.
    pub fn measured_cached(
        options: CardGeometry,
        kind: MeasuredLayout,
        previous: Option<Reflow<'_>>,
        measure: impl Fn(usize, f32, Size) -> Option<f32>,
    ) -> Self {
        let mut cache = MeasuredCache {
            samples: Vec::with_capacity(options.count),
            retained: Vec::new(),
        };
        let mut layout = Self::build_measured(options, kind, previous, measure, Some(&mut cache));
        layout.measurements = Some(cache);
        layout
    }

    fn build_measured(
        options: CardGeometry,
        kind: MeasuredLayout,
        previous: Option<Reflow<'_>>,
        measure: impl Fn(usize, f32, Size) -> Option<f32>,
        cache: Option<&mut MeasuredCache>,
    ) -> Self {
        let mut layout = Self::card_columns(options);
        let previous = previous.filter(|previous| {
            let old = previous.layout;
            old.orientation.is_none()
                && matches!(old.placement, Placement::Waterfall { .. })
                    == (kind == MeasuredLayout::Waterfall)
        });
        let old_item = |index| {
            let previous = previous.as_ref()?;
            let old_index = (previous.previous_index)(index)?;
            Some((previous, old_index, previous.layout.rect(old_index)?))
        };
        let (mut samples, retained) = match cache {
            Some(cache) => (Some(&mut cache.samples), Some(&mut cache.retained)),
            None => (None, None),
        };
        let mut height = |index, width, size, estimate: Option<f32>| {
            let sample = valid_sample(measure(index, width, size));
            if let Some(samples) = samples.as_mut() {
                samples.push(sample);
            }
            sample.or(estimate).unwrap_or(width).max(1.)
        };
        let columns = layout.columns;
        if kind == MeasuredLayout::Waterfall {
            return layout.place_waterfall(retained, |index, width, size| {
                let old = old_item(index);
                let estimate = old.map(|(_, _, rect)| {
                    if rect.width > 0. {
                        rect.height * (width / rect.width)
                    } else {
                        rect.height
                    }
                });
                let column = old.and_then(|(previous, old_index, rect)| {
                    (columns == previous.layout.columns
                        && old_index == index
                        && rect.y < previous.viewport_bottom)
                        .then(|| previous.layout.column_at(rect.x))
                });
                (height(index, width, size, estimate), column)
            });
        }

        let mut rows = Vec::with_capacity(layout.count.div_ceil(columns));
        let mut y = layout.top;
        for first in (0..layout.count).step_by(columns) {
            let row_height = (first..first.saturating_add(columns).min(layout.count))
                .map(|index| {
                    height(
                        index,
                        layout.width,
                        layout.size,
                        old_item(index).map(|(_, _, rect)| rect.height),
                    )
                })
                .fold(0., f32::max);
            rows.push(Rect {
                y,
                height: row_height,
                ..Rect::default()
            });
            y += row_height + layout.y_gap;
        }
        if !rows.is_empty() {
            layout.content_height = y;
        }
        layout.placement = Placement::MeasuredGrid(rows);
        layout
    }

    fn place_waterfall(
        mut self,
        mut retained: Option<&mut Vec<Vec<usize>>>,
        mut place: impl FnMut(usize, f32, Size) -> (f32, Option<usize>),
    ) -> Self {
        let mut rects = Vec::with_capacity(self.count);
        let mut ends = vec![self.top; self.columns];
        let mut members = vec![Vec::new(); self.columns];
        if let Some(retained) = &mut retained {
            retained.resize_with(self.columns, Vec::new);
        }
        for index in 0..self.count {
            let (height, previous_column) = place(index, self.width, self.size);
            let col = previous_column.unwrap_or_else(|| shortest_column(&ends));
            if let Some(retained) = &mut retained {
                if previous_column.is_some() && col != shortest_column(&ends) {
                    retained[col].push(index);
                }
            }
            let rect = Rect {
                x: self.x(col),
                y: ends[col],
                width: self.width,
                height,
            };
            rects.push(rect);
            members[col].push(index);
            ends[col] = rect.bottom() + self.y_gap;
        }
        if self.count > 0 {
            self.content_height = ends.into_iter().fold(0., f32::max);
        }
        self.placement = Placement::Waterfall { rects, members };
        self
    }

    /// Update samples at the original geometry and model order. Returns false for
    /// a non-cached layout or an out-of-range index, leaving the layout unchanged.
    pub fn update_measurements(
        &mut self,
        viewport_bottom: f32,
        changes: &[(usize, Option<f32>)],
    ) -> bool {
        if changes.iter().any(|&(index, _)| index >= self.count) {
            return false;
        }
        let Some(mut cache) = self.measurements.take() else {
            return false;
        };
        if !changes.is_empty() {
            for &(index, sample) in changes {
                cache.samples[index] = valid_sample(sample);
            }
            match &self.placement {
                Placement::MeasuredGrid(_) => self.update_grid(&cache.samples, changes),
                Placement::Waterfall { .. } => {
                    let first = changes.iter().map(|&(index, _)| index).min().unwrap();
                    self.update_waterfall(&mut cache, viewport_bottom, first);
                }
                Placement::Uniform(_) => unreachable!(),
            }
        }
        self.measurements = Some(cache);
        true
    }

    fn update_grid(&mut self, samples: &[Option<f32>], changes: &[(usize, Option<f32>)]) {
        let Placement::MeasuredGrid(rows) = &mut self.placement else {
            unreachable!()
        };
        let mut changed_rows: Vec<_> = changes
            .iter()
            .map(|&(index, _)| index / self.columns)
            .collect();
        changed_rows.sort_unstable();
        changed_rows.dedup();
        for &row in &changed_rows {
            let first = row * self.columns;
            let previous_height = rows[row].height;
            rows[row].height = samples[first..(first + self.columns).min(self.count)]
                .iter()
                .map(|sample| sample.unwrap_or(previous_height).max(1.))
                .fold(0., f32::max);
        }
        let first = changed_rows[0];
        let last = *changed_rows.last().unwrap();
        let mut y = rows[first].y;
        for (index, row) in rows.iter_mut().enumerate().skip(first) {
            if index > last && row.y == y {
                return;
            }
            row.y = y;
            y += row.height + self.y_gap;
        }
        self.content_height = y;
    }

    fn update_waterfall(
        &mut self,
        cache: &mut MeasuredCache,
        viewport_bottom: f32,
        mut first: usize,
    ) {
        let column_x: Vec<_> = (0..self.columns).map(|col| self.x(col)).collect();
        let Placement::Waterfall { rects, members } = &mut self.placement else {
            unreachable!()
        };
        for members in &cache.retained {
            let retained = members.partition_point(|&i| rects[i].y < viewport_bottom);
            if let Some(&index) = members.get(retained) {
                first = first.min(index);
            }
        }
        let mut ends = vec![self.top; self.columns];
        for (col, indices) in members.iter_mut().enumerate() {
            indices.truncate(indices.partition_point(|&i| i < first));
            if let Some(&index) = indices.last() {
                ends[col] = rects[index].bottom() + self.y_gap;
            }
            let retained = &mut cache.retained[col];
            retained.truncate(retained.partition_point(|&i| i < first));
        }
        for (index, rect) in rects.iter_mut().enumerate().skip(first) {
            let shortest = shortest_column(&ends);
            let col = if rect.y < viewport_bottom {
                column_x.binary_search_by(|x| x.total_cmp(&rect.x)).unwrap()
            } else {
                shortest
            };
            if col != shortest {
                cache.retained[col].push(index);
            }
            rect.x = column_x[col];
            rect.y = ends[col];
            rect.height = cache.samples[index].unwrap_or(rect.height).max(1.);
            ends[col] = rect.bottom() + self.y_gap;
            members[col].push(index);
        }
        self.content_height = ends.into_iter().fold(0., f32::max);
    }

    fn column_at(&self, x: f32) -> usize {
        let stride = self.width + self.x_gap;
        if stride > 0. {
            (((x - self.inset) / stride).round() as usize).min(self.columns - 1)
        } else {
            0
        }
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
            measurements: None,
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
            Placement::MeasuredGrid(rows) => Rect {
                x: self.x(index % self.columns),
                width: self.width,
                ..rows[index / self.columns]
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
            Placement::MeasuredGrid(rows) => {
                let first = rows.partition_point(|row| row.bottom() <= top);
                let end = rows.partition_point(|row| row.y < bottom);
                (first * self.columns..end.saturating_mul(self.columns).min(self.count)).collect()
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
            (Placement::Uniform(_) | Placement::MeasuredGrid(_), _, _) => {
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

fn valid_sample(sample: Option<f32>) -> Option<f32> {
    sample.filter(|height| height.is_finite() && *height > 0.)
}

fn shortest_column(ends: &[f32]) -> usize {
    (0..ends.len())
        .min_by(|&a, &b| ends[a].total_cmp(&ends[b]))
        .unwrap()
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

    fn assert_same_layout(cached: &Layout, full: &Layout, count: usize, bottom: f32) {
        assert_eq!(cached.content_height(), full.content_height());
        for i in 0..count {
            assert_eq!(cached.rect(i), full.rect(i), "rectangle {i} at {bottom}");
        }
        let height = 360.;
        let scroll = (bottom - height).max(0.);
        let expected: Vec<_> = (0..count)
            .filter(|&i| {
                let rect = full.rect(i).unwrap();
                rect.bottom() > (scroll - 32.).max(0.) && rect.y < scroll + height + 32.
            })
            .collect();
        assert_eq!(cached.visible(scroll, height, 32.), expected);
    }

    #[test]
    fn cached_batches_match_full_passes_across_scroll_resize_and_reorder() {
        let count = 997;
        for kind in [MeasuredLayout::Grid, MeasuredLayout::Waterfall] {
            let mut samples: Vec<_> = (0..count)
                .map(|i| (i % 7 != 0).then_some(12.1 + (i % 14) as f32 * 13.1))
                .collect();
            let mut options = geometry(count, 620.);
            let mut full = Layout::measured(options, kind, None, |i, _, _| samples[i]);
            let mut cached = Layout::measured_cached(options, kind, None, |i, _, _| samples[i]);
            let identity = Some;
            for step in 0..96 {
                let bottom = [360., 24_800., 1100., 75_000.][step % 4];
                if step % 13 == 0 {
                    options.viewport_width = [508., 688., 620.][step / 13 % 3];
                    // Cross a width/column threshold and change one key's position.
                    samples.swap(1, 4);
                    let previous_index = |i| {
                        Some(match i {
                            1 => 4,
                            4 => 1,
                            _ => i,
                        })
                    };
                    full = Layout::measured(
                        options,
                        kind,
                        Some(Reflow {
                            layout: &full,
                            viewport_bottom: bottom,
                            previous_index: &previous_index,
                        }),
                        |i, _, _| samples[i],
                    );
                    cached = Layout::measured_cached(
                        options,
                        kind,
                        Some(Reflow {
                            layout: &cached,
                            viewport_bottom: bottom,
                            previous_index: &previous_index,
                        }),
                        |i, _, _| samples[i],
                    );
                } else {
                    let index = step * 169 % count;
                    let changes = [
                        (index, Some(222.3)),
                        (index / 2, None),
                        (index, Some(step as f32 + 1.3)),
                    ];
                    for (i, v) in changes {
                        samples[i] = v;
                    }
                    let previous = Reflow {
                        layout: &full,
                        viewport_bottom: bottom,
                        previous_index: &identity,
                    };
                    full = Layout::measured(options, kind, Some(previous), |i, _, _| samples[i]);
                    assert!(cached.update_measurements(bottom, &changes));
                }
                assert_same_layout(&cached, &full, count, bottom);
            }
            assert!(!cached.update_measurements(360., &[(0, Some(5.)), (count, None)]));
            assert_same_layout(&cached, &full, count, 360.);
            assert!(cached.update_measurements(360., &[]));
            assert!(!full.update_measurements(360., &[(0, Some(50.))]));
            assert_same_layout(&cached, &full, count, 360.);
        }
    }

    #[test]
    fn a_previously_retained_column_can_change_before_the_first_dirty_index() {
        let options = geometry(6, 508.);
        let kind = MeasuredLayout::Waterfall;
        let mut samples = [134., 216., 118., 186., 134., 216.];
        let mut cached = Layout::measured_cached(options, kind, None, |i, _, _| Some(samples[i]));
        samples[0] = 242.;
        assert!(cached.update_measurements(448., &[(0, Some(samples[0]))]));
        assert_eq!(cached.rect(2).unwrap().x, 11.);
        samples[5] = 190.;
        let full = Layout::measured(
            options,
            kind,
            Some(Reflow {
                layout: &cached,
                viewport_bottom: 166.,
                previous_index: &Some,
            }),
            |i, _, _| Some(samples[i]),
        );
        assert!(cached.update_measurements(166., &[(5, Some(samples[5]))]));
        assert_same_layout(&cached, &full, 6, 166.);
        assert_eq!(cached.rect(2).unwrap().x, 259.);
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

    #[test]
    fn measured_grid_equalizes_rows_and_reuses_only_keyed_estimates() {
        let prior = Layout::measured(geometry(5, 620.), MeasuredLayout::Grid, None, |i, _, _| {
            Some([134., 216., 118., 186., 110.][i])
        });
        assert_eq!(prior.rect(0).unwrap().height, 216.);
        assert_eq!(prior.rect(2).unwrap().y, 248.);
        let previous_index = |index| [Some(0), Some(1), Some(2), Some(3), None][index];
        let resized = Layout::measured(
            geometry(5, 508.),
            MeasuredLayout::Grid,
            Some(Reflow {
                layout: &prior,
                viewport_bottom: 448.,
                previous_index: &previous_index,
            }),
            |i, width, size| {
                assert_eq!((width, size), (238., Size::M));
                [Some(242.), Some(216.), Some(118.), None, Some(f32::NAN)][i]
            },
        );
        assert_eq!(resized.rect(0).unwrap().height, 242.);
        assert_eq!(resized.rect(1).unwrap().height, 242.);
        assert_eq!(resized.rect(2).unwrap().y, 274.);
        assert_eq!(resized.rect(3).unwrap().height, 186.);
        assert_eq!(resized.rect(4).unwrap().height, 238.);
        assert_eq!(resized.visible(258., 16., 0.), Vec::<usize>::new());
        assert_eq!(resized.visible(258., 17., 0.), vec![2, 3]);
        assert_eq!(resized.visible(475., 3., 0.), vec![4]);
        assert_eq!(resized.content_height(), 730.);
        let fixed = Layout::grid(geometry(5, 620.), Some(110.));
        let measured =
            Layout::measured(geometry(5, 620.), MeasuredLayout::Grid, None, |_, _, _| {
                Some(110.)
            });
        for index in 0..5 {
            assert_eq!(fixed.rect(index), measured.rect(index));
        }
        assert_eq!(fixed.content_height(), measured.content_height());
    }

    #[test]
    fn measured_waterfall_retains_only_same_index_columns_above_viewport_bottom() {
        fn build(width: f32, previous: Option<Reflow<'_>>, first: f32) -> Layout {
            Layout::measured(
                geometry(6, width),
                MeasuredLayout::Waterfall,
                previous,
                |i, _, _| Some([first, 216., 118., 186., 134., 216.][i]),
            )
        }
        let prior = build(508., None, 134.);
        let reflow = |width, viewport_bottom, previous_index: &dyn Fn(usize) -> Option<usize>| {
            build(
                width,
                Some(Reflow {
                    layout: &prior,
                    viewport_bottom,
                    previous_index,
                }),
                242.,
            )
        };
        let identity = |index| Some(index);
        let stayed = reflow(508., 448., &identity);
        assert_eq!(
            (stayed.rect(2).unwrap().x, stayed.rect(2).unwrap().y),
            (11., 274.)
        );
        assert_eq!(
            (stayed.rect(3).unwrap().x, stayed.rect(3).unwrap().y),
            (259., 248.)
        );
        assert_eq!(prior.rect(5).unwrap().x, 11.);
        assert_eq!(stayed.rect(5).unwrap().x, 259.);
        let outside = reflow(508., 166., &identity);
        assert_eq!(outside.rect(2).unwrap().x, 259.);
        let reordered = reflow(508., 448., &|i| Some([0, 1, 3, 2, 4, 5][i]));
        assert_eq!(reordered.rect(2).unwrap().x, 259.);
        let wider = reflow(688., 448., &identity);
        assert_eq!(wider.columns(), 3);
        assert_eq!(
            (wider.rect(2).unwrap().x, wider.rect(2).unwrap().y),
            (462., 16.)
        );
        let estimated = Layout::measured(
            geometry(6, 620.),
            MeasuredLayout::Waterfall,
            Some(Reflow {
                layout: &prior,
                viewport_bottom: 448.,
                previous_index: &identity,
            }),
            |_, _, _| None,
        );
        assert_eq!(estimated.rect(0).unwrap().height, 134. * (280. / 238.));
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
