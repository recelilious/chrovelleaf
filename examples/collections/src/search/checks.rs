use super::*;
use i_slint_backend_testing::{AccessibleRole, ElementQuery};
use slint::{
    platform::{
        software_renderer::{MinimalSoftwareWindow, RepaintBufferType},
        PointerEventButton, WindowEvent,
    },
    ComponentHandle, LogicalPosition, PhysicalSize, Rgba8Pixel, SharedPixelBuffer,
};

struct Surface(Rc<MinimalSoftwareWindow>);

impl slint::platform::Platform for Surface {
    fn create_window_adapter(
        &self,
    ) -> Result<Rc<dyn slint::platform::WindowAdapter>, slint::PlatformError> {
        Ok(self.0.clone())
    }
}

struct Results(Cell<usize>);

impl SlintModel for Results {
    type Data = ListViewRow;
    fn row_count(&self) -> usize {
        1_000_000
    }
    fn row_data(&self, i: usize) -> Option<Self::Data> {
        self.0.set(self.0.get() + 1);
        Some(ListViewRow {
            key: i.to_string().into(),
            label: format!("Result {i}").into(),
            description: format!("File {i} · theme").into(),
            ..Default::default()
        })
    }
    fn model_tracker(&self) -> &dyn slint::ModelTracker {
        &()
    }
}

type Image = SharedPixelBuffer<Rgba8Pixel>;

fn draw(app: &CollectionsExample) -> Image {
    slint::platform::update_timers_and_animations();
    app.window().take_snapshot().unwrap()
}

fn marked_pixels(img: &Image, y: usize) -> usize {
    img.as_slice()[y * 520..(y + 56) * 520]
        .iter()
        .filter(|p| p.b.saturating_sub(p.r) > 45)
        .count()
}

fn thumb(app: &CollectionsExample) -> (usize, usize) {
    app.set_show_hint(false);
    let plain = draw(app);
    app.set_show_hint(true);
    let painted = draw(app);
    let mut changed = plain
        .as_slice()
        .iter()
        .zip(painted.as_slice())
        .enumerate()
        .filter_map(|(i, (a, b))| (a != b && i % 520 == 495).then_some(i / 520));
    (changed.next().unwrap(), changed.next_back().unwrap())
}

#[test]
fn search_rows_and_scroll_hints() -> Result<(), Box<dyn Error>> {
    let surface = MinimalSoftwareWindow::new(RepaintBufferType::NewBuffer);
    slint::platform::set_platform(Box::new(Surface(surface.clone())))?;
    let app = CollectionsExample::new()?;
    let state = connect(&app);
    setup(&app, &state);
    app.show()?;
    surface.set_size(PhysicalSize::new(520, 450));
    app.window()
        .dispatch_event(WindowEvent::WindowActiveChanged(true));
    let marked = draw(&app);
    for y in [87, 143, 199, 255, 311] {
        assert!(marked_pixels(&marked, y) > 0, "missing match at {y}");
    }
    let rows = ElementQuery::from_root(&app)
        .match_accessible_role(AccessibleRole::ListItem)
        .match_accessible_label("settings.rs")
        .find_all();
    assert_eq!(rows.len(), 1);
    assert_eq!(
        rows[0].accessible_description().as_deref(),
        Some("let theme = load_theme(&settings);")
    );
    app.set_query("missing".into());
    let missing = draw(&app);
    app.set_query("".into());
    let plain = draw(&app);
    assert_eq!(marked_pixels(&plain, 87), 0);
    assert!(
        plain.as_slice()[87 * 520..400 * 520] == missing.as_slice()[87 * 520..400 * 520],
        "unmatched descriptions should use ordinary text"
    );
    app.set_query("theme".into());
    // Check the trailing ellipsis and the preserved accessible text after
    // clipping the second hit in a narrow result. The RTL suffix is mirrored.
    app.set_show_hint(false);
    app.set_list_width(164.);
    for rtl in [false, true] {
        app.set_right_to_left(rtl);
        let narrow = draw(&app);
        let edge = if rtl { 27..39 } else { 165..177 };
        let dots = (118..134).any(|y| {
            edge.clone()
                .filter(|x| narrow.as_slice()[520 * y + x].r < 210)
                .count()
                >= 3
        });
        assert!(dots, "missing ellipsis, rtl={rtl}");
        assert_eq!(
            rows[0].accessible_description().as_deref(),
            Some("let theme = load_theme(&settings);")
        );
    }
    app.set_right_to_left(false);
    app.set_list_width(480.);
    assert_eq!(thumb(&app), (91, 281));
    set_row_offsets(
        &app,
        &state,
        RowOffsets::from_heights((0..9).map(|i| if i == 8 { 112. } else { 56. })).unwrap(),
    );
    let measured = thumb(&app);
    assert_eq!(measured.0, 91);
    assert!(measured.1 < 281);
    app.set_loading_more(true);
    let appended = thumb(&app);
    assert!(appended.1 < measured.1);
    app.set_bottom_inset(46.);
    assert!(thumb(&app).1 < appended.1);
    app.set_loading_more(false);
    app.set_bottom_inset(0.);

    let position = LogicalPosition::new(64., 124.);
    let button = PointerEventButton::Left;
    app.window()
        .dispatch_event(WindowEvent::PointerMoved { position });
    app.window()
        .dispatch_event(WindowEvent::PointerPressed { position, button });
    app.window()
        .dispatch_event(WindowEvent::PointerReleased { position, button });
    assert!(state
        .borrow()
        .controller
        .selection()
        .contains("settings.rs"));
    let down = slint::platform::Key::DownArrow;
    app.window()
        .dispatch_event(WindowEvent::KeyPressed { text: down.into() });
    app.window()
        .dispatch_event(WindowEvent::KeyReleased { text: down.into() });
    assert_eq!(app.get_focused_index(), 1);

    let results = Rc::new(Results(Cell::new(0)));
    let calls = Rc::new(RefCell::new(Vec::new()));
    let trace = calls.clone();
    app.on_mark(move |key, text, query, color| {
        trace.borrow_mut().push(key.to_string());
        format_hits(key, text, query, color)
    });
    app.set_row_layout_count(-1);
    app.set_focused_index(-1);
    app.set_query("".into());
    app.set_collection(Collection {
        rows: results.clone().into(),
    });
    draw(&app);
    assert!(calls.borrow().is_empty());
    app.set_query("theme".into());
    draw(&app);
    let count = app.get_realized_count() as usize;
    assert!(calls.borrow().len() <= count);
    calls.borrow_mut().clear();
    results.0.set(0);
    app.invoke_scroll_to_row(100_008);
    draw(&app);
    let trace = calls.borrow();
    assert!(
        !trace.is_empty() && trace.len() <= count,
        "format calls {trace:?}"
    );
    assert!(trace
        .iter()
        .all(|key| key.parse::<usize>().unwrap() >= 100_000));
    assert!(
        results.0.get() <= count * 2,
        "{} reads for {count} delegates",
        results.0.get()
    );
    drop(trace);
    let calls_before = calls.borrow().len();
    app.set_show_hint(false);
    draw(&app);
    assert_eq!(calls.borrow().len(), calls_before);
    Ok(())
}
