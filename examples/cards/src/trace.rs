use super::*;
use serde_json::{json, Map, Value};
use slint::platform::{Key, PointerEventButton, WindowEvent};
use slint::{LogicalPosition, Model as _, SharedString};
use std::{cell::Cell, fs, future::poll_fn, path::PathBuf, task::Poll, time::Duration};

const WIDTH: u32 = 1280;
const HEIGHT: u32 = 920;

struct Trace {
    window: CardsExample,
    state: Rc<RefCell<State>>,
    output: PathBuf,
    theme: &'static str,
}

impl Trace {
    fn send(&self, event: WindowEvent) {
        self.window.window().dispatch_event(event);
    }

    fn down(&self, key: impl Into<SharedString>) {
        self.send(WindowEvent::KeyPressed { text: key.into() });
    }
    fn up(&self, key: impl Into<SharedString>) {
        self.send(WindowEvent::KeyReleased { text: key.into() });
    }
    fn key(&self, key: impl Into<SharedString>) {
        let key = key.into();
        self.down(key.clone());
        self.up(key);
    }
    fn with(&self, modifier: Key, key: impl Into<SharedString>) {
        self.down(modifier);
        self.key(key);
        self.up(modifier);
    }
    fn move_to(&self, x: f32, y: f32) {
        self.send(WindowEvent::PointerMoved {
            position: LogicalPosition::new(x, y),
        });
    }
    fn mouse_down(&self, x: f32, y: f32) {
        self.move_to(x, y);
        self.send(WindowEvent::PointerPressed {
            position: LogicalPosition::new(x, y),
            button: PointerEventButton::Left,
        });
    }
    fn mouse_up(&self, x: f32, y: f32) {
        self.send(WindowEvent::PointerReleased {
            position: LogicalPosition::new(x, y),
            button: PointerEventButton::Left,
        });
    }
    fn click(&self, x: f32, y: f32) {
        self.mouse_down(x, y);
        self.mouse_up(x, y);
    }
    fn tab_in(&self) {
        self.window.invoke_focus_before();
        self.key(Key::Tab);
    }

    fn reset(
        &self,
        scene: Scene,
        orientation: SelectBoxOrientation,
        mode: CollectionSelectionMode,
    ) {
        self.window.invoke_focus_before();
        self.move_to(800., 30.);
        self.window.set_loading(false);
        self.window.set_loading_more(false);
        self.window.set_has_more(false);
        self.window.set_layout(CardLayout::Grid);
        self.window.set_view_width(620.);
        self.window.set_orientation(orientation);
        self.window.set_mode(mode);
        self.window.set_scene(scene);
        self.window.invoke_scroll_to(0.);
        self.window.invoke_refresh();
        let mut state = self.state.borrow_mut();
        state.events.clear();
        state.controller = Collection::new(Options {
            mode: state.mode,
            style: state.style,
            disallow_empty: false,
        });
        drop(state);
        self.window.set_focused_index(-1);
        self.window
            .set_selection_revision(self.window.get_selection_revision().wrapping_add(1));
    }

    fn snapshot(&self, name: &str) -> Result<slint::SharedPixelBuffer<Rgba8Pixel>, Box<dyn Error>> {
        let image = self.window.window().take_snapshot()?;
        if (image.width(), image.height()) != (WIDTH, HEIGHT) {
            return Err(format!(
                "Use SLINT_SCALE_FACTOR=1, got {}x{}",
                image.width(),
                image.height()
            )
            .into());
        }
        fs::write(
            self.output.join(format!("{}-{name}.rgba", self.theme)),
            image.as_bytes(),
        )?;
        Ok(image)
    }

    fn record(&self, states: &mut Map<String, Value>, name: &str, item: &str) -> Value {
        let state = self.state.borrow();
        let rect = state
            .rows
            .index_of(item)
            .and_then(|index| state.layout.as_ref()?.rect(index));
        let result = json!({
            "focus": if self.window.get_view_focused() { state.controller.focused_key().unwrap_or("") } else { "" },
            "logicalFocus": state.controller.focused_key().unwrap_or(""),
            "selected": selected_keys(&state), "events": state.events,
            "scroll": self.window.get_scroll_offset(), "realized": self.window.get_realized_count(),
            "visual": rect.map(|rect| json!({"x": rect.x + 8., "y": rect.y + 29. - self.window.get_scroll_offset(),
                "width": rect.width, "height": rect.height})),
        });
        states.insert(name.into(), result.clone());
        result
    }

    fn capture(
        &self,
        states: &mut Map<String, Value>,
        group: &str,
        name: &str,
        item: &str,
    ) -> Result<(), Box<dyn Error>> {
        let data = self.record(states, name, item);
        let image = self.snapshot(&format!("{group}-{name}"))?;
        let x = data["visual"]["x"].as_f64().unwrap().round() as isize;
        let y = data["visual"]["y"].as_f64().unwrap().round() as isize;
        let width = data["visual"]["width"].as_f64().unwrap() as isize;
        let sample = |dx, dy| {
            let index = ((y + dy) * WIDTH as isize + x + dx) as usize;
            let color = image.as_slice()[index];
            format!("#{:02x}{:02x}{:02x}", color.r, color.g, color.b)
        };
        states[name]["sample"] = json!(sample(12, 40));
        states[name]["edge"] = json!(sample(width / 2, 1));
        states[name]["ring"] = json!(sample(-3, 56));
        Ok(())
    }

    async fn scenario(&self) -> Result<Value, Box<dyn Error>> {
        self.window.set_scene(Scene::Matrix);
        wait(70).await;
        let matrix = self.snapshot("matrix")?;
        let preview: Vec<_> = (0..5)
            .map(|i| self.window.get_previews().row_data(i).unwrap())
            .collect();
        let emblems: Vec<_> = (0..2)
            .map(|i| self.window.get_supporting_images().row_data(i).unwrap())
            .collect();
        let recipe_pixels: Vec<_> = [100, 350, 600, 850, 1100]
            .into_iter()
            .map(|x| {
                let color = matrix.as_slice()[56 * WIDTH as usize + x];
                format!("#{:02x}{:02x}{:02x}", color.r, color.g, color.b)
            })
            .collect();

        let mut options = Map::new();
        self.reset(
            Scene::Options,
            SelectBoxOrientation::Vertical,
            CollectionSelectionMode::Multiple,
        );
        wait(80).await;
        self.capture(&mut options, "boxes", "idle", "a")?;
        self.move_to(124., 100.);
        wait(180).await;
        self.capture(&mut options, "boxes", "hover", "a")?;
        self.mouse_down(124., 100.);
        wait(180).await;
        self.capture(&mut options, "boxes", "pressed", "a")?;
        self.move_to(800., 40.);
        self.mouse_up(800., 40.);
        self.record(&mut options, "cancelled", "a");
        self.tab_in();
        wait(180).await;
        self.capture(&mut options, "boxes", "tab", "a")?;
        self.key(Key::RightArrow);
        self.record(&mut options, "right", "");
        self.key(Key::Space);
        wait(180).await;
        self.capture(&mut options, "boxes", "space", "c")?;
        self.with(Key::Shift, Key::DownArrow);
        self.record(&mut options, "range", "");
        self.key(Key::Home);
        self.key("e");
        self.record(&mut options, "typeahead", "");
        self.with(Key::Control, "a");
        self.record(&mut options, "all", "");
        self.capture(&mut options, "boxes", "disabled", "b")?;

        let mut single = Map::new();
        self.reset(
            Scene::Options,
            SelectBoxOrientation::Horizontal,
            CollectionSelectionMode::Single,
        );
        wait(80).await;
        self.capture(&mut single, "horizontal", "idle", "a")?;
        self.tab_in();
        self.key(Key::Return);
        self.record(&mut single, "enter", "");
        self.key(Key::DownArrow);
        self.record(&mut single, "down", "");
        self.key(Key::Space);
        self.record(&mut single, "space", "");
        self.click(300., 278.);
        self.record(&mut single, "reclick", "");

        let mut cards = Map::new();
        self.reset(
            Scene::Cards,
            SelectBoxOrientation::Vertical,
            CollectionSelectionMode::Multiple,
        );
        wait(80).await;
        self.capture(&mut cards, "grid", "idle", "a")?;
        self.click(245., 258.);
        self.record(&mut cards, "nested", "a");
        self.click(118., 125.);
        self.record(&mut cards, "primary", "a");
        self.click(53., 71.);
        wait(180).await;
        self.capture(&mut cards, "grid", "checkbox", "a")?;
        self.tab_in();
        self.key(Key::Home);
        wait(150).await;
        self.capture(&mut cards, "grid", "focus", "a")?;
        self.key(Key::RightArrow);
        self.record(&mut cards, "right", "");
        self.with(Key::Shift, Key::DownArrow);
        self.record(&mut cards, "range", "");
        {
            let mut state = self.state.borrow_mut();
            let State {
                rows,
                controller,
                layout,
                ..
            } = &mut *state;
            rows.0.swap(0, 1);
            controller.reconcile(rows);
            *layout = None;
        }
        self.window.invoke_refresh();
        self.record(&mut cards, "reorder", "");
        self.window.set_view_width(384.);
        self.window.invoke_scroll_to(0.);
        self.window.invoke_refresh();
        self.record(&mut cards, "narrow", "a");

        let mut highlight = Map::new();
        self.window
            .set_selection_style(CollectionSelectionStyle::Highlight);
        self.reset(
            Scene::Cards,
            SelectBoxOrientation::Vertical,
            CollectionSelectionMode::Multiple,
        );
        // The checkbox scenario reordered its model. Reset this independent reference scene.
        {
            let mut state = self.state.borrow_mut();
            state.rows = rows(&state.source, Scene::Cards);
            state.layout = None;
        }
        self.window.invoke_refresh();
        self.tab_in();
        wait(180).await;
        self.capture(&mut highlight, "highlight", "tab", "a")?;
        self.key(Key::RightArrow);
        self.record(&mut highlight, "right", "");
        wait(30).await;
        let (x, y) = {
            let state = self.state.borrow();
            let rect = state.layout.as_ref().unwrap().rect(2).unwrap();
            (
                rect.x + 98.,
                rect.y + 109. - self.window.get_scroll_offset(),
            )
        };
        self.click(x, y);
        self.click(x, y);
        self.record(&mut highlight, "double", "");
        self.key(Key::Escape);
        self.record(&mut highlight, "escape", "");
        self.window
            .set_selection_style(CollectionSelectionStyle::Checkbox);

        let mut waterfalls = Map::new();
        self.reset(
            Scene::Cards,
            SelectBoxOrientation::Vertical,
            CollectionSelectionMode::Multiple,
        );
        self.window.set_layout(CardLayout::Waterfall);
        self.window.invoke_refresh();
        wait(60).await;
        self.capture(&mut waterfalls, "waterfall", "first", "a")?;
        self.record(&mut waterfalls, "second", "b");
        self.tab_in();
        self.key(Key::End);
        self.record(&mut waterfalls, "end", "h");

        let mut waterfall_spatial = Map::new();
        self.reset(
            Scene::Cards,
            SelectBoxOrientation::Vertical,
            CollectionSelectionMode::Multiple,
        );
        {
            let mut state = self.state.borrow_mut();
            state.rows.0.truncate(4);
            for row in &mut state.rows.0 {
                row.disabled = false;
                row.has_action = false;
                row.action_label = "".into();
            }
            state.layout = None;
            state.waterfall_heights = Some([100., 300., 100., 100.]);
        }
        self.window.set_layout(CardLayout::Waterfall);
        self.window.invoke_refresh();
        wait(40).await;
        for id in ["a", "b", "c", "d"] {
            self.record(&mut waterfall_spatial, id, id);
        }
        self.tab_in();
        self.key(Key::Space);
        self.record(&mut waterfall_spatial, "anchor", "");
        self.with(Key::Shift, Key::DownArrow);
        self.record(&mut waterfall_spatial, "range", "");
        self.with(Key::Shift, Key::UpArrow);
        self.record(&mut waterfall_spatial, "contract", "");
        self.with(Key::Shift, Key::DownArrow);
        self.key(Key::RightArrow);
        self.record(&mut waterfall_spatial, "right", "");
        self.key(Key::LeftArrow);
        self.record(&mut waterfall_spatial, "left", "");
        self.state.borrow_mut().waterfall_heights = None;

        let mut reduced = Map::new();
        self.window.set_reduced_motion(true);
        self.reset(
            Scene::Options,
            SelectBoxOrientation::Vertical,
            CollectionSelectionMode::Multiple,
        );
        wait(60).await;
        self.capture(&mut reduced, "reduced", "idle", "a")?;
        self.mouse_down(124., 100.);
        self.capture(&mut reduced, "reduced", "press", "a")?;
        self.mouse_up(124., 100.);
        self.window.set_reduced_motion(false);
        Ok(
            json!({"previews": preview, "supporting": emblems, "recipePixels": recipe_pixels,
            "options": options, "single": single, "cards": cards, "highlight": highlight,
            "waterfalls": waterfalls, "waterfallSpatial": waterfall_spatial, "reduced": reduced}),
        )
    }

    async fn check_additional(&self) -> Result<(), Box<dyn Error>> {
        self.window.set_scene(Scene::Matrix);
        let before = self.window.get_detached_height();
        let mut photo = self.state.borrow().source[0].clone();
        photo.request_id += 1;
        photo.load_state = ImageLoadState::Loading;
        self.window.set_changing_preview(photo.clone());
        wait(30).await;
        self.snapshot("image-loading")?;
        assert_eq!(self.window.get_detached_height(), before);
        photo.load_state = ImageLoadState::Failed;
        self.window.set_changing_preview(photo);
        wait(30).await;
        assert!(self.window.get_detached_failed());
        assert_eq!(self.window.get_detached_height(), before);
        self.snapshot("image-failed")?;
        for count in [3, 5] {
            self.window.set_picture_count(count);
            let height = self.window.get_previews().row_data(4).unwrap();
            assert!(height < 170.);
        }
        self.reset(
            Scene::Cards,
            SelectBoxOrientation::Vertical,
            CollectionSelectionMode::Multiple,
        );
        self.window.set_layout(CardLayout::Waterfall);
        self.window.set_variant(CardVariant::Quiet);
        self.window.invoke_refresh();
        self.window.set_has_more(true);
        self.tab_in();
        self.key(Key::End);
        wait(150).await;
        assert_eq!(self.state.borrow().controller.focused_key(), Some("h"));
        assert!(self.window.get_scroll_offset() > 200.);
        assert!(self.state.borrow().load_requests > 0);
        let previous = self.state.borrow().load_requests;
        self.window.invoke_refresh();
        assert_eq!(self.state.borrow().load_requests, previous);
        self.window.set_load_generation(1);
        wait(20).await;
        assert_eq!(self.state.borrow().load_requests, previous + 1);
        self.snapshot("waterfall-load")?;
        Ok(())
    }

    async fn capture_reflow(&self, renderer: &str) -> Result<(), Box<dyn Error>> {
        let mut results = Map::new();
        for (kind, layout) in [
            ("grid", CardLayout::Grid),
            ("waterfall", CardLayout::Waterfall),
        ] {
            let mut modes = Map::new();
            for (name, measured) in [("before", false), ("after", true)] {
                self.window.set_scene(Scene::Options);
                self.window.invoke_refresh();
                self.window.set_measure_cards(measured);
                self.reset(
                    Scene::MeasuredCards,
                    SelectBoxOrientation::Vertical,
                    CollectionSelectionMode::Multiple,
                );
                self.window.set_layout(layout);
                self.window.invoke_refresh();
                self.settle_reflow().await?;
                self.tab_in();
                self.key(Key::Space);
                let initial = self.record_reflow();
                if measured {
                    self.snapshot(&format!("reflow-{kind}-initial"))?;
                }

                self.window.set_view_width(508.);
                self.settle_reflow().await?;
                let narrow = self.record_reflow();
                self.key(Key::DownArrow);
                self.settle_reflow().await?;
                let arrow = self.record_reflow();
                self.window.invoke_scroll_to(88.);
                self.settle_reflow().await?;
                let before_image = self.record_reflow();
                self.window.invoke_load_image();
                self.settle_reflow().await?;
                let after_image = self.record_reflow();
                if measured {
                    self.snapshot(&format!("reflow-{kind}-after-image"))?;
                }

                self.window.invoke_scroll_to(0.);
                self.window.set_view_width(688.);
                self.settle_reflow().await?;
                let wide = self.record_reflow();
                self.key(Key::DownArrow);
                self.settle_reflow().await?;
                let wide_arrow = self.record_reflow();
                modes.insert(name.into(), json!({"initial": initial, "narrow": narrow, "arrow": arrow,
                    "beforeImage": before_image, "afterImage": after_image, "wide": wide, "wideArrow": wide_arrow}));
            }
            results.insert(kind.into(), Value::Object(modes));
        }
        fs::write(
            self.output.join("cards-reflow-native.json"),
            serde_json::to_vec_pretty(&json!({
                "renderer": renderer, "slint": "1.19.1", "viewport": [WIDTH, HEIGHT], "layouts": results,
            }))?,
        )?;
        Ok(())
    }

    async fn settle_reflow(&self) -> Result<(), Box<dyn Error>> {
        for _ in 0..5 {
            // The minimal renderer only realizes delegates when it draws a frame.
            self.window.window().take_snapshot()?;
            wait(12).await;
        }
        Ok(())
    }

    fn record_reflow(&self) -> Value {
        let state = self.state.borrow();
        let layout = state.layout.as_ref().unwrap();
        let rows: Map<_, _> = state.rows.0.iter().enumerate().map(|(index, row)| {
            let rect = layout.rect(index).unwrap();
            let sample = state.measurements.samples.get(&row.key)
                .filter(|sample| sample.width == rect.width && sample.size == render_size(layout.size()));
            (row.key.to_string(), json!({"x": rect.x, "y": rect.y, "width": rect.width,
                "height": rect.height, "natural": sample.map(|sample| sample.height),
                "imageHeight": row.media.source.size().height,
                "metadataHeight": sample.map(|sample| sample.height - if row.media.source.size().height > 0 {
                    if self.window.get_layout() == CardLayout::Waterfall { rect.width / row.media.aspect_ratio }
                    else { rect.width / 1.5 }
                } else { 0. })}))
        }).collect();
        json!({"scroll": self.window.get_scroll_offset(), "extent": layout.content_height(),
            "width": self.window.get_view_width(), "height": 360, "eventCount": state.events.len(),
            "focus": state.controller.focused_key().unwrap_or(""), "focusVisible": self.window.get_view_focused(),
            "selected": selected_keys(&state), "realized": self.window.get_realized_count(), "rows": rows})
    }

    async fn capture_all(&mut self, renderer: &str, reflow: bool) -> Result<(), Box<dyn Error>> {
        fs::create_dir_all(&self.output)?;
        wait(100).await;
        if reflow {
            return self.capture_reflow(renderer).await;
        }
        let mut themes = Map::new();
        for (theme, dark) in [("light", false), ("dark", true)] {
            self.theme = theme;
            self.window.set_dark(dark);
            themes.insert(theme.into(), self.scenario().await?);
        }
        fs::write(
            self.output.join("cards-native.json"),
            serde_json::to_vec_pretty(&json!({
                "renderer": renderer, "slint": "1.19.1", "viewport": [WIDTH, HEIGHT], "themes": themes,
            }))?,
        )?;
        self.check_additional().await
    }
}

async fn wait(milliseconds: u64) {
    let fired = Rc::new(Cell::new(false));
    let mut scheduled = false;
    poll_fn(|cx| {
        if fired.get() {
            return Poll::Ready(());
        }
        if !scheduled {
            let fired = fired.clone();
            let waker = cx.waker().clone();
            slint::Timer::single_shot(Duration::from_millis(milliseconds), move || {
                fired.set(true);
                waker.wake();
            });
            scheduled = true;
        }
        Poll::Pending
    })
    .await;
}

pub(super) fn run(
    window: CardsExample,
    state: Rc<RefCell<State>>,
    output: PathBuf,
    reflow: bool,
) -> Result<(), Box<dyn Error>> {
    let mut trace = Trace {
        window: window.clone_strong(),
        state,
        output,
        theme: "light",
    };
    let (sender, receiver) = std::sync::mpsc::channel();
    slint::spawn_local(async move {
        sender
            .send(trace.capture_all("winit-software", reflow).await)
            .unwrap();
        slint::quit_event_loop().unwrap();
    })?;
    window.run()?;
    receiver.recv()?
}

pub(super) fn run_headless(output: PathBuf, reflow: bool) -> Result<(), Box<dyn Error>> {
    use slint::platform::software_renderer::{MinimalSoftwareWindow, RepaintBufferType};
    use slint::platform::{Platform, WindowAdapter};
    use std::{
        future::Future,
        pin::pin,
        task::{Context, Waker},
    };

    struct SnapshotPlatform(Rc<MinimalSoftwareWindow>);
    impl Platform for SnapshotPlatform {
        fn create_window_adapter(&self) -> Result<Rc<dyn WindowAdapter>, slint::PlatformError> {
            Ok(self.0.clone())
        }
    }

    let adapter = MinimalSoftwareWindow::new(RepaintBufferType::NewBuffer);
    slint::platform::set_platform(Box::new(SnapshotPlatform(adapter.clone())))?;
    let window = CardsExample::new()?;
    let state = setup(&window);
    window.show()?;
    adapter.set_size(slint::PhysicalSize::new(WIDTH, HEIGHT));
    window
        .window()
        .dispatch_event(WindowEvent::WindowActiveChanged(true));
    let mut trace = Trace {
        window,
        state,
        output,
        theme: "light",
    };
    let mut capture = pin!(trace.capture_all("minimal-software", reflow));
    let mut context = Context::from_waker(Waker::noop());
    let start = Instant::now();
    while start.elapsed() < Duration::from_secs(20) {
        slint::platform::update_timers_and_animations();
        if let Poll::Ready(result) = capture.as_mut().poll(&mut context) {
            return result;
        }
        std::thread::sleep(Duration::from_millis(4));
    }
    Err("The headless Cards trace timed out".into())
}
