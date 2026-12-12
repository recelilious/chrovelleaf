use super::*;
use chrovelleaf::cards::{MeasuredLayout, Reflow};
use slint::{SharedString, Weak};
use std::{
    collections::{BTreeMap, HashMap},
    time::Duration,
};

#[derive(Default)]
pub(super) struct Measurements {
    pub samples: HashMap<SharedString, CardMeasurement>,
    pub previous_indices: HashMap<SharedString, usize>,
    pub pending: BTreeMap<usize, Option<f32>>,
    refresh_pending: bool,
}

impl Measurements {
    pub fn layout(&self, state: &State, geometry: CardGeometry, viewport: &CardViewport) -> Layout {
        let kind = if viewport.layout == CardLayout::Waterfall {
            MeasuredLayout::Waterfall
        } else {
            MeasuredLayout::Grid
        };
        let previous_index =
            |index: usize| self.previous_indices.get(&state.rows.0[index].key).copied();
        let previous = state.layout.as_ref().map(|layout| Reflow {
            layout,
            viewport_bottom: viewport.scroll_top + viewport.height,
            previous_index: &previous_index,
        });
        Layout::measured_cached(geometry, kind, previous, |index, width, size| {
            let sample = self.samples.get(&state.rows.0[index].key)?;
            (sample.width == width && sample.size == render_size(size)).then_some(sample.height)
        })
    }
}

pub(super) fn queue_sample(
    window: &Weak<CardsExample>,
    state: &Rc<RefCell<State>>,
    sample: CardMeasurement,
) {
    {
        let mut state = state.borrow_mut();
        let index = sample.index as usize;
        let Some(layout) = &state.layout else { return };
        if state.scene != Scene::MeasuredCards
            || state
                .rows
                .0
                .get(index)
                .is_none_or(|row| row.key != sample.key)
            || layout
                .rect(index)
                .is_none_or(|rect| rect.width != sample.width)
            || render_size(layout.size()) != sample.size
            || state.measurements.samples.get(&sample.key) == Some(&sample)
        {
            return;
        }
        state
            .measurements
            .pending
            .insert(index, Some(sample.height));
        state
            .measurements
            .samples
            .insert(sample.key.clone(), sample);
        if state.measurements.refresh_pending {
            return;
        }
        state.measurements.refresh_pending = true;
    }
    // Apply a batch on the next event-loop turn, after delegate bindings settle.
    let (window, state) = (window.clone(), state.clone());
    slint::Timer::single_shot(Duration::ZERO, move || {
        state.borrow_mut().measurements.refresh_pending = false;
        if let Some(window) = window.upgrade() {
            window.invoke_refresh();
        }
    });
}

fn media(index: usize, height: u32, request_id: i32) -> CardImage {
    let (r, g, b) = COLORS[index % COLORS.len()];
    let mut pixels = SharedPixelBuffer::<Rgba8Pixel>::new(120, height);
    pixels.make_mut_slice().fill(Rgba8Pixel { r, g, b, a: 255 });
    CardImage {
        source: Image::from_rgba8(pixels),
        load_state: ImageLoadState::Loaded,
        aspect_ratio: 120. / height as f32,
        request_id,
        ..CardImage::default()
    }
}

pub(super) fn rows() -> Rows {
    let labels = LABELS.into_iter().chain([
        ("i", "Iris"),
        ("j", "Juniper"),
        ("k", "Kelp"),
        ("l", "Lotus"),
    ]);
    Rows(
        labels
            .enumerate()
            .map(|(index, (key, title))| {
                let initial_height = [60, 124, 44, 94][index % 4];
                CardRow {
                    key: key.into(),
                    accessible_label: title.into(),
                    title: if index % 2 == 1 {
                        format!("{title} and the summer collection along the harbor today").into()
                    } else {
                        title.into()
                    },
                    description: if index == 0 {
                        "A coastal collection".into()
                    } else {
                        Default::default()
                    },
                    footer: if index == 0 {
                        "Original artwork".into()
                    } else {
                        Default::default()
                    },
                    text_value: title.into(),
                    media: if index == 0 {
                        CardImage {
                            aspect_ratio: 120. / initial_height as f32,
                            ..CardImage::default()
                        }
                    } else {
                        media(index, initial_height, 1)
                    },
                    ..CardRow::default()
                }
            })
            .collect(),
    )
}

pub(super) fn load_first_image(state: &RefCell<State>) {
    let mut state = state.borrow_mut();
    let row = &mut state.rows.0[0];
    if row.media.load_state != ImageLoadState::Loaded {
        state.measurements.samples.remove("a");
        state.rows.0[0].media = media(0, 168, 2);
        state.measurements.pending.insert(0, None);
    }
}

/// Replay the browser's measured item heights through both generations of Rust layout.
/// The rendered application separately exercises native text and preview measurement.
pub(super) fn compare_layout(
    input: &std::path::Path,
    output: &std::path::Path,
) -> Result<(), Box<dyn Error>> {
    use serde_json::{json, Map, Value};
    use std::fs;

    let browser: Value = serde_json::from_slice(&fs::read(input)?)?;
    let keys = "abcdefghijkl";
    let mut report = Map::new();
    for (name, kind) in [
        ("grid", MeasuredLayout::Grid),
        ("waterfall", MeasuredLayout::Waterfall),
    ] {
        let mut previous = None;
        let mut stages = Map::new();
        for step in [
            "initial",
            "narrow",
            "arrow",
            "beforeImage",
            "afterImage",
            "wide",
            "wideArrow",
        ] {
            let reference = &browser[name][step];
            let measured_rows = &browser["waterfall"][step]["rows"];
            // A grid row can be realized without its waterfall counterpart. Recover
            // its natural height from the inner sample and the same Card chrome.
            let chrome = measured_rows["a"]["height"]
                .as_f64()
                .ok_or("missing waterfall measurement")?
                - measured_rows["a"]["natural"]
                    .as_f64()
                    .ok_or("missing waterfall content measurement")?;
            let geometry = CardGeometry {
                count: keys.len(),
                viewport_width: reference["width"]
                    .as_f64()
                    .ok_or("missing browser viewport width")?
                    as f32,
                ..CardGeometry::default()
            };
            let baseline = match kind {
                MeasuredLayout::Grid => Layout::grid(geometry, None),
                MeasuredLayout::Waterfall => Layout::waterfall(geometry, |index, width, _| {
                    let key = &keys[index..=index];
                    let image_height = measured_rows[key]["imageHeight"]
                        .as_f64()
                        .unwrap_or([60., 124., 44., 94.][index % 4])
                        as f32;
                    width * image_height / 120. + 60.
                }),
            };
            let same_key_index = |index| Some(index);
            let layout = Layout::measured(
                geometry,
                kind,
                previous.as_ref().map(|layout| Reflow {
                    layout,
                    viewport_bottom: (reference["scroll"].as_f64().unwrap()
                        + reference["height"].as_f64().unwrap())
                        as f32,
                    previous_index: &same_key_index,
                }),
                |index, _, _| {
                    let key = &keys[index..=index];
                    measured_rows[key]["height"]
                        .as_f64()
                        .or_else(|| {
                            reference["rows"][key]["natural"]
                                .as_f64()
                                .map(|height| height + chrome)
                        })
                        .map(|height| height as f32)
                },
            );
            let encode = |layout: &Layout| {
                keys.chars().enumerate().map(|(index, key)| {
                    let rect = layout.rect(index).unwrap();
                    (key.to_string(), json!({"x": rect.x, "y": rect.y, "width": rect.width, "height": rect.height}))
                }).collect::<Map<_, _>>()
            };
            stages.insert(
                step.into(),
                json!({"before": encode(&baseline), "after": encode(&layout)}),
            );
            previous = Some(layout);
        }
        report.insert(name.into(), Value::Object(stages));
    }
    fs::write(output, serde_json::to_vec_pretty(&report)?)?;
    Ok(())
}
