use chrovelleaf::cards::{self, CardGeometry, Layout};
use chrovelleaf::collection::{
    Collection, Direction, Input, Mode, Model, Modifiers, Options, Row, Style,
};
use slint::{ComponentHandle, Image, ModelRc, Rgba8Pixel, SharedPixelBuffer, VecModel};
use std::{cell::RefCell, error::Error, rc::Rc, time::Instant};

slint::include_modules!();
mod reflow;
mod trace;

const LABELS: [(&str, &str); 8] = [
    ("a", "Amber"),
    ("b", "Berth"),
    ("c", "Cedar"),
    ("d", "Dune"),
    ("e", "Elm"),
    ("f", "Fern"),
    ("g", "Grove"),
    ("h", "Harbor"),
];
const COLORS: [(u8, u8, u8); 5] = [
    (0x26, 0x70, 0x60),
    (0x76, 0x5e, 0xb2),
    (0xd9, 0x98, 0x44),
    (0x2d, 0x75, 0xb3),
    (0xac, 0x52, 0x4d),
];

struct Rows(Vec<CardRow>);

impl Model for Rows {
    fn len(&self) -> usize {
        self.0.len()
    }

    fn row(&self, index: usize) -> Option<Row> {
        self.0.get(index).map(|row| Row {
            key: row.key.to_string(),
            search_text: if row.text_value.is_empty() {
                &row.title
            } else {
                &row.text_value
            }
            .to_string(),
            disabled: row.disabled || row.skeleton,
            has_action: row.has_action,
        })
    }
}

struct State {
    source: Vec<CardImage>,
    rows: Rows,
    controller: Collection,
    scene: Scene,
    style: Style,
    mode: Mode,
    layout: Option<Layout>,
    measured: bool,
    measurements: reflow::Measurements,
    waterfall_heights: Option<[f32; 4]>,
    viewport: Option<CardViewport>,
    events: Vec<serde_json::Value>,
    load_requests: usize,
}

fn images() -> Vec<CardImage> {
    COLORS
        .into_iter()
        .map(|(r, g, b)| {
            let mut pixels = SharedPixelBuffer::<Rgba8Pixel>::new(120, 80);
            pixels.make_mut_slice().fill(Rgba8Pixel { r, g, b, a: 255 });
            CardImage {
                source: Image::from_rgba8(pixels),
                load_state: ImageLoadState::Loaded,
                aspect_ratio: 1.5,
                ..CardImage::default()
            }
        })
        .collect()
}

fn rows(pictures: &[CardImage], scene: Scene) -> Rows {
    let is_option = scene == Scene::Options;
    let limit = if is_option { 5 } else { LABELS.len() };
    Rows(
        LABELS[..limit]
            .iter()
            .enumerate()
            .map(|(index, &(key, title))| {
                let image = &pictures[index % pictures.len()];
                CardRow {
                    key: key.into(),
                    title: title.into(),
                    text_value: title.into(),
                    description: if is_option {
                        "Additional detail".into()
                    } else {
                        Default::default()
                    },
                    media: CardImage {
                        aspect_ratio: 120. / (56 + (index % 3) * 36) as f32,
                        ..image.clone()
                    },
                    illustration: if is_option {
                        image.source.clone()
                    } else {
                        Image::default()
                    },
                    disabled: key == "b",
                    has_action: !is_option,
                    action_label: if key == "a" && !is_option {
                        "Card details".into()
                    } else {
                        Default::default()
                    },
                    ..CardRow::default()
                }
            })
            .collect(),
    )
}

fn request_size(size: CardSize) -> cards::Size {
    match size {
        CardSize::Xs => cards::Size::Xs,
        CardSize::S => cards::Size::S,
        CardSize::M => cards::Size::M,
        CardSize::L => cards::Size::L,
        CardSize::Xl => cards::Size::Xl,
    }
}

fn render_size(size: cards::Size) -> CardSize {
    match size {
        cards::Size::Xs => CardSize::Xs,
        cards::Size::S => CardSize::S,
        cards::Size::M => CardSize::M,
        cards::Size::L => CardSize::L,
        cards::Size::Xl => CardSize::Xl,
    }
}

fn placements(state: &State, layout: &Layout, scroll: f32, height: f32) -> Vec<CardPlacement> {
    layout
        .visible(scroll, height, 32.)
        .into_iter()
        .filter_map(|index| {
            let rect = layout.rect(index)?;
            Some(CardPlacement {
                row: state.rows.0[index].clone(),
                index: index as i32,
                x: rect.x,
                y: rect.y,
                width: rect.width,
                height: rect.height,
            })
        })
        .collect()
}

fn make_layout(state: &State, viewport: &CardViewport, measured: bool) -> Layout {
    let count = state.rows.len();
    if state.scene == Scene::Options {
        let horizontal = viewport.orientation == SelectBoxOrientation::Horizontal;
        let scale = if viewport.coarse_input { 1.25 } else { 1. };
        return Layout::options(
            count,
            viewport.width,
            if horizontal {
                cards::Orientation::Horizontal
            } else {
                cards::Orientation::Vertical
            },
            if horizontal {
                84. * scale
            } else {
                170. * scale
            },
            viewport.coarse_input,
        );
    }
    let geometry = CardGeometry {
        count,
        viewport_width: viewport.width,
        requested_size: request_size(viewport.requested_size),
        density: match viewport.density {
            CardDensity::Compact => cards::Density::Compact,
            CardDensity::Regular => cards::Density::Regular,
            CardDensity::Spacious => cards::Density::Spacious,
        },
    };
    if measured {
        return state.measurements.layout(state, geometry, viewport);
    }
    if viewport.layout == CardLayout::Waterfall {
        Layout::waterfall(geometry, |index, width, _| {
            state
                .waterfall_heights
                .as_ref()
                .and_then(|heights| heights.get(index))
                .copied()
                .unwrap_or_else(|| width / state.rows.0[index].media.aspect_ratio + 60.)
        })
    } else {
        Layout::grid(geometry, None)
    }
}

fn configure(window: &CardsExample, state: &RefCell<State>, view: CardViewport) {
    let (cells, content_height, count, size, focus, page) = {
        let mut state = state.borrow_mut();
        let scene = window.get_scene();
        let mode = match window.get_mode() {
            CollectionSelectionMode::None => Mode::None,
            CollectionSelectionMode::Single => Mode::Single,
            CollectionSelectionMode::Multiple => Mode::Multiple,
        };
        let measured = scene == Scene::MeasuredCards && window.get_measure_cards();
        let style = if matches!(scene, Scene::Cards | Scene::MeasuredCards)
            && window.get_selection_style() == CollectionSelectionStyle::Highlight
        {
            Style::Highlight
        } else {
            Style::Checkbox
        };
        if state.scene != scene {
            state.rows = if scene == Scene::MeasuredCards {
                reflow::rows()
            } else {
                rows(&state.source, scene)
            };
            state.scene = scene;
            state.controller = Collection::default();
            state.layout = None;
            state.viewport = None;
            state.measurements = reflow::Measurements::default();
        }
        if state.mode != mode || state.style != style {
            let State {
                controller, rows, ..
            } = &mut *state;
            controller.set_options(
                rows,
                Options {
                    mode,
                    style,
                    disallow_empty: false,
                },
            );
            state.mode = mode;
            state.style = style;
        }
        if measured
            && state.viewport.as_ref().is_some_and(|previous| {
                previous.layout != view.layout
                    || previous.density != view.density
                    || previous.coarse_input != view.coarse_input
            })
        {
            state.measurements.samples.clear();
        }
        let geometry_changed = state.layout.is_none()
            || state.measured != measured
            || state.viewport.as_ref().is_none_or(|previous| {
                previous.width != view.width
                    || previous.layout != view.layout
                    || previous.requested_size != view.requested_size
                    || previous.density != view.density
                    || previous.orientation != view.orientation
                    || previous.coarse_input != view.coarse_input
            });
        if geometry_changed || (!measured && !state.measurements.pending.is_empty()) {
            state.layout = Some(make_layout(&state, &view, measured));
            state.measurements.pending.clear();
            if measured {
                state.measurements.previous_indices = state
                    .rows
                    .0
                    .iter()
                    .enumerate()
                    .map(|(index, row)| (row.key.clone(), index))
                    .collect();
            }
        } else if measured && !state.measurements.pending.is_empty() {
            let changes: Vec<_> = std::mem::take(&mut state.measurements.pending)
                .into_iter()
                .collect();
            let updated = state
                .layout
                .as_mut()
                .unwrap()
                .update_measurements(view.scroll_top + view.height, &changes);
            debug_assert!(
                updated,
                "measurement indices must match the published layout"
            );
        }
        state.measured = measured;
        state.viewport = Some(view.clone());
        let layout = state.layout.as_ref().unwrap();
        let focus = state
            .controller
            .focused_index()
            .map_or(-1, |index| index as i32);
        let page = layout
            .rect(0)
            .map_or(1, |rect| (view.height / rect.height).floor().max(1.) as i32)
            * layout.columns() as i32;
        (
            placements(&state, layout, view.scroll_top, view.height),
            layout.content_height(),
            state.rows.len() as i32,
            render_size(layout.size()),
            focus,
            page,
        )
    };
    window.set_effective_size(size);
    window.set_visible_items(ModelRc::from(Rc::new(VecModel::from(cells))));
    window.set_content_height(content_height);
    window.set_item_count(count);
    window.set_focused_index(focus);
    window.set_page_size(page);
}

fn handle(window: &CardsExample, state: &RefCell<State>, event: CardViewEvent) -> bool {
    let (handled, focus, scroll, revision) = {
        let mut state = state.borrow_mut();
        let State {
            rows,
            controller,
            layout,
            viewport,
            ..
        } = &mut *state;
        let (Some(layout), Some(viewport)) = (layout.as_ref(), viewport.as_ref()) else {
            return false;
        };
        let now = Instant::now();
        let mods = Modifiers {
            extend: event.extend,
            toggle: event.toggle,
        };
        let index = event.index.max(0) as usize;
        let page = event.page_size.max(1) as usize;
        let arrow = match event.arrow {
            CardArrow::Start => Some(cards::Arrow::Start),
            CardArrow::End => Some(cards::Arrow::End),
            CardArrow::Up => Some(cards::Arrow::Up),
            CardArrow::Down => Some(cards::Arrow::Down),
            CardArrow::NoArrow => None,
        };
        let change = if let Some(arrow) = arrow {
            layout.navigate(controller, rows, arrow, mods, now)
        } else {
            let input = match event.intent {
                CollectionIntent::EnterView => Input::EnterView,
                CollectionIntent::LeaveView => Input::LeaveView,
                CollectionIntent::Previous => Input::Navigate(Direction::Previous, mods),
                CollectionIntent::Next => Input::Navigate(Direction::Next, mods),
                CollectionIntent::First => Input::Navigate(Direction::First, mods),
                CollectionIntent::Last => Input::Navigate(Direction::Last, mods),
                CollectionIntent::PageUp => Input::Navigate(Direction::PageUp(page), mods),
                CollectionIntent::PageDown => Input::Navigate(Direction::PageDown(page), mods),
                CollectionIntent::Search => Input::Search(&event.text),
                CollectionIntent::SelectAll => Input::SelectAll,
                CollectionIntent::Clear => Input::Clear,
                CollectionIntent::Space => Input::SelectKey(mods),
                CollectionIntent::EnterDown => Input::EnterDown(mods),
                CollectionIntent::EnterUp => Input::EnterUp,
                CollectionIntent::PointerDown => Input::PointerDown(index, &event.key, mods),
                CollectionIntent::PointerUp => Input::PointerUp(&event.key),
                CollectionIntent::PointerCancel => Input::PointerCancel,
                CollectionIntent::Checkbox => Input::Checkbox(index, &event.key),
                CollectionIntent::DoubleClick => Input::DoubleClick(index, &event.key),
                CollectionIntent::AccessibleDefault => Input::AccessibleDefault(index, &event.key),
            };
            layout.apply(controller, rows, input, now)
        };
        let focus = controller.focused_index();
        let scroll = (arrow.is_some()
            || matches!(
                event.intent,
                CollectionIntent::EnterView
                    | CollectionIntent::First
                    | CollectionIntent::Last
                    | CollectionIntent::Search
                    | CollectionIntent::PageUp
                    | CollectionIntent::PageDown
            ))
        .then(|| {
            focus
                .and_then(|index| layout.rect(index))
                .map(|rect| rect.reveal(viewport.scroll_top, viewport.height, 0.))
        })
        .flatten();
        let selected = change.selection_changed.then(|| selected_keys(&state));
        if let Some(keys) = selected {
            state.events.push(serde_json::json!(["selection", keys]));
        }
        if let Some(key) = change.action {
            state.events.push(serde_json::json!(["primary", key]));
        }
        (change.handled, focus, scroll, change.selection_changed)
    };
    window.set_focused_index(focus.map_or(-1, |index| index as i32));
    if revision {
        window.set_selection_revision(window.get_selection_revision().wrapping_add(1));
    }
    if let Some(scroll) = scroll {
        window.invoke_scroll_to(scroll);
    }
    handled
}

fn selected_keys(state: &State) -> Vec<String> {
    let mut result: Vec<_> = state
        .rows
        .0
        .iter()
        .filter(|row| {
            !row.disabled && !row.skeleton && state.controller.selection().contains(&row.key)
        })
        .map(|row| row.key.to_string())
        .collect();
    result.sort_unstable();
    result
}

fn setup(window: &CardsExample) -> Rc<RefCell<State>> {
    let source = images();
    window.set_pictures(ModelRc::from(Rc::new(VecModel::from(source.clone()))));
    window.set_use_meta_key(cfg!(target_os = "macos"));
    let state = Rc::new(RefCell::new(State {
        rows: rows(&source, Scene::Cards),
        source,
        controller: Collection::default(),
        scene: Scene::Matrix,
        style: Style::Checkbox,
        mode: Mode::None,
        layout: None,
        measured: false,
        measurements: reflow::Measurements::default(),
        waterfall_heights: None,
        viewport: None,
        events: Vec::new(),
        load_requests: 0,
    }));
    let weak = window.as_weak();
    let shared = state.clone();
    window.on_viewport(move |view| {
        if let Some(window) = weak.upgrade() {
            configure(&window, &shared, view);
        }
    });
    let weak = window.as_weak();
    let shared = state.clone();
    window.on_measured(move |sample| reflow::queue_sample(&weak, &shared, sample));
    let weak = window.as_weak();
    let shared = state.clone();
    window.on_load_image(move || {
        if let Some(window) = weak.upgrade() {
            reflow::load_first_image(&shared);
            window.invoke_refresh();
        }
    });
    let weak = window.as_weak();
    let shared = state.clone();
    window.on_item_event(move |event| {
        weak.upgrade()
            .is_some_and(|window| handle(&window, &shared, event))
    });
    let shared = state.clone();
    window.on_selected(move |key, _| shared.borrow().controller.selection().contains(&key));
    let shared = state.clone();
    window.on_details(move |key| {
        shared
            .borrow_mut()
            .events
            .push(serde_json::json!(["details", key.as_str()]))
    });
    let shared = state.clone();
    window.on_load_more(move || shared.borrow_mut().load_requests += 1);
    let weak = window.as_weak();
    window.on_open_sample(move || {
        if let Some(window) = weak.upgrade() {
            window.set_dark(!window.get_dark());
        }
    });
    state
}

fn main() -> Result<(), Box<dyn Error>> {
    let mut args: Vec<_> = std::env::args_os().skip(1).collect();
    let frameless = args.first().is_some_and(|arg| arg == "--frameless");
    if frameless {
        args.remove(0);
    }
    if args.first().is_some_and(|arg| arg == "--reflow-layout") {
        let browser = args.get(1).ok_or("missing browser capture path")?;
        let output = args.get(2).ok_or("missing layout capture path")?;
        return reflow::compare_layout(browser.as_ref(), output.as_ref());
    }
    if args
        .first()
        .is_some_and(|arg| arg == "--headless-trace" || arg == "--headless-reflow")
    {
        let output = args.get(1).ok_or("missing trace output directory")?;
        return trace::run_headless(output.into(), args[0] == "--headless-reflow");
    }
    slint::BackendSelector::new()
        .backend_name("winit".into())
        .renderer_name("software".into())
        .select()?;
    let window = CardsExample::new()?;
    window.set_frameless(frameless);
    let state = setup(&window);
    if args
        .first()
        .is_some_and(|arg| arg == "--trace" || arg == "--reflow-trace")
    {
        let output = args.get(1).ok_or("missing trace output directory")?;
        return trace::run(window, state, output.into(), args[0] == "--reflow-trace");
    }
    if args.first().is_some_and(|arg| arg == "--uia") {
        let scene = if args.get(1).is_some_and(|name| name == "boxes") {
            Scene::Options
        } else {
            Scene::Cards
        };
        window.set_scene(scene);
        window.invoke_refresh();
        let mut state = state.borrow_mut();
        let State {
            controller, rows, ..
        } = &mut *state;
        controller.set_selection(
            rows,
            chrovelleaf::collection::Selection::Keys(["a".into()].into()),
        );
        drop(state);
        window.set_selection_revision(1);
    }
    if args.first().is_some_and(|arg| arg == "--probe") {
        slint::Timer::single_shot(std::time::Duration::from_secs(3), || {
            slint::quit_event_loop().unwrap();
        });
    }
    window.run()?;
    Ok(())
}
