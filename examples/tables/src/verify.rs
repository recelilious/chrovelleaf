use super::*;
use serde_json::{json, Value};
use slint::{
    platform::{Key, PointerEventButton, WindowEvent},
    LogicalPosition, PhysicalSize,
};
use std::{
    cell::Cell,
    fs,
    path::{Path, PathBuf},
    time::Duration,
};

struct Lazy<T> {
    count: usize,
    reads: Cell<usize>,
    item: fn(usize) -> T,
}

impl<T: Clone + 'static> SlintModel for Lazy<T> {
    type Data = T;
    fn row_count(&self) -> usize {
        self.count
    }
    fn row_data(&self, index: usize) -> Option<T> {
        self.reads.set(self.reads.get() + 1);
        (index < self.count).then(|| (self.item)(index))
    }
    fn model_tracker(&self) -> &dyn slint::ModelTracker {
        &()
    }
}

fn key(window: &TablesDemo, text: impl Into<SharedString>) {
    let text = text.into();
    key_event(window, true, text.clone());
    key_event(window, false, text);
}

fn key_event(window: &TablesDemo, down: bool, text: impl Into<SharedString>) {
    let text = text.into();
    window.window().dispatch_event(if down {
        WindowEvent::KeyPressed { text }
    } else {
        WindowEvent::KeyReleased { text }
    });
}

fn move_to(window: &TablesDemo, x: f32, y: f32) {
    window.window().dispatch_event(WindowEvent::PointerMoved {
        position: LogicalPosition::new(x, y),
    });
}

fn pointer(window: &TablesDemo, down: bool, x: f32, y: f32) {
    let position = LogicalPosition::new(x, y);
    let button = PointerEventButton::Left;
    window.window().dispatch_event(if down {
        WindowEvent::PointerPressed { position, button }
    } else {
        WindowEvent::PointerReleased { position, button }
    });
}

fn click(window: &TablesDemo, x: f32, y: f32) {
    move_to(window, x, y);
    pointer(window, true, x, y);
    pointer(window, false, x, y);
}

fn capture(window: &TablesDemo, output: &Path, name: &str) -> Result<Value, Box<dyn Error>> {
    let start = Instant::now();
    let pixels = window.window().take_snapshot()?;
    let snapshot_us = start.elapsed().as_micros();
    assert_eq!((pixels.width(), pixels.height()), (740, 470));
    let file = fs::File::create(output.join(format!("{name}.png")))?;
    let mut encoder = png::Encoder::new(file, pixels.width(), pixels.height());
    encoder.set_color(png::ColorType::Rgba);
    encoder.set_depth(png::BitDepth::Eight);
    encoder
        .write_header()?
        .write_image_data(pixels.as_bytes())?;
    let samples = [
        ("table-frame", 150, 20),
        ("table-header", 140, 30),
        ("table-row0", 140, if window.get_coarse() { 78 } else { 60 }),
        (
            "table-row1",
            140,
            if window.get_coarse() { 128 } else { 100 },
        ),
        ("tree-row0", 700, 22),
        ("tree-row1", 700, if window.get_coarse() { 72 } else { 62 }),
    ];
    let colors: serde_json::Map<String, Value> = samples
        .into_iter()
        .map(|(key, x, y)| {
            let pixel = pixels.as_slice()[y * 740 + x];
            (
                key.to_owned(),
                json!(format!("#{:02x}{:02x}{:02x}", pixel.r, pixel.g, pixel.b)),
            )
        })
        .collect();
    Ok(
        json!({ "samples": colors, "snapshotUs": snapshot_us, "rowDelegates": window.get_realized_table_rows(),
        "columnDelegates": window.get_realized_columns(), "treeDelegates": window.get_realized_tree_items(),
        "geometry": {"headerHeight": window.get_header_size(), "rowHeight": window.get_table_row_size(),
            "treeRowHeight": window.get_tree_row_size()} }),
    )
}

fn profile(
    window: &TablesDemo,
    shared: &Rc<RefCell<State>>,
    output: &Path,
    dark: bool,
    coarse: bool,
) -> Result<Value, Box<dyn Error>> {
    configure(window, shared);
    window.set_dark(dark);
    window.set_coarse(coarse);
    window.set_rtl(false);
    window.set_drag_enabled(false);
    window.set_has_more(false);
    window.set_sorting(TableSort::default());
    window.invoke_table_jump(0, 0);
    window.invoke_tree_jump(0);
    move_to(window, 726.0, 299.0);
    let name = format!(
        "{}-{}",
        if dark { "dark" } else { "light" },
        if coarse { "coarse" } else { "fine" }
    );
    let idle = capture(window, output, &format!("{name}-idle"))?;
    let row_y = if coarse { 81.0 } else { 71.0 };
    let check_x = if coarse { 47.0 } else { 41.0 };
    move_to(window, 125.0, row_y);
    let hovered = capture(window, output, &format!("{name}-hovered"))?;
    pointer(window, true, 125.0, row_y);
    let pressed = capture(window, output, &format!("{name}-pressed"))?;
    move_to(window, 726.0, 299.0);
    pointer(window, false, 726.0, 299.0);
    assert!(!shared.borrow().table.selection().contains("r0"));
    click(window, check_x, row_y);
    assert!(shared.borrow().table.selection().contains("r0"));
    move_to(window, 726.0, 299.0);
    let selected = capture(window, output, &format!("{name}-selected"))?;
    window.invoke_focus_tree();
    key(window, Key::RightArrow);
    assert_eq!(window.get_tree_items().row_data(1).unwrap().key, "reports");
    key(window, Key::DownArrow);
    assert_eq!(shared.borrow().tree.focused_key(), Some("reports"));
    key(window, Key::RightArrow);
    key(window, Key::DownArrow);
    assert_eq!(shared.borrow().tree.focused_key(), Some("year"));
    let expanded = capture(window, output, &format!("{name}-expanded"))?;
    key(window, Key::Space);
    assert!(shared.borrow().tree.selection().contains("year"));
    key(window, Key::LeftArrow);
    assert_eq!(shared.borrow().tree.focused_key(), Some("reports"));
    key(window, Key::LeftArrow);
    assert!(!shared.borrow().expanded.contains("reports"));
    assert!(shared.borrow().hidden_selection.contains("year"));
    key(window, Key::RightArrow);
    assert!(shared.borrow().tree.selection().contains("year"));
    key(window, Key::LeftArrow);
    key(window, Key::LeftArrow);
    assert_eq!(shared.borrow().tree.focused_key(), Some("docs"));
    Ok(
        json!({"idle": idle, "hovered": hovered, "pressed": pressed, "selected": selected, "expanded": expanded}),
    )
}

fn interaction(
    window: &TablesDemo,
    shared: &Rc<RefCell<State>>,
    output: &Path,
) -> Result<Value, Box<dyn Error>> {
    window.set_dark(false);
    window.set_coarse(false);
    window.set_rtl(false);
    window.set_drag_enabled(true);
    configure(window, shared);
    window.invoke_table_jump(0, 0);
    click(window, 54.0, 70.0);
    click(window, 130.0, 34.0);
    key(window, Key::End);
    key(window, Key::UpArrow);
    key(window, Key::Return);
    assert_eq!(window.get_rows().row_data(0).unwrap().key, "r7");
    assert!(shared.borrow().table.selection().contains("r0"));
    let sorted = capture(window, output, "sorted")?;

    move_to(window, 217.0, 36.0);
    pointer(window, true, 217.0, 36.0);
    move_to(window, 390.0, 36.0);
    pointer(window, false, 390.0, 36.0);
    assert_eq!(shared.borrow().columns[0].width, 220.0);
    let resized = capture(window, output, "resized")?;
    key(window, Key::F2);
    key(window, Key::LeftArrow);
    key(window, Key::Escape);
    assert_eq!(shared.borrow().columns[0].width, 210.0);

    window.invoke_open_editor(0, 1);
    assert!(window.get_editing());
    let editing = capture(window, output, "editing")?;
    key(window, "9");
    key(window, Key::Escape);
    assert!(!window.get_editing());
    assert_eq!(
        window
            .get_rows()
            .row_data(0)
            .unwrap()
            .cells
            .row_data(1)
            .unwrap()
            .text,
        "80 units"
    );

    window.invoke_open_editor(0, 1);
    shared.borrow_mut().records.swap(0, 1);
    publish_table(window, shared);
    assert!(window.get_editing());
    key(window, "9");
    key(window, Key::Return);
    assert!(!window.get_editing());
    assert_eq!(
        window
            .get_rows()
            .row_data(1)
            .unwrap()
            .cells
            .row_data(1)
            .unwrap()
            .text,
        "9"
    );
    shared.borrow_mut().records.swap(0, 1);
    publish_table(window, shared);

    window.invoke_begin_table_drag("r7".into());
    assert!(window.get_table_dragging());
    key(window, Key::Escape);
    assert!(!window.get_table_dragging());

    window.invoke_focus_tree();
    window.set_rtl(true);
    key(window, Key::LeftArrow);
    assert!(shared.borrow().expanded.contains("docs"));
    key(window, Key::RightArrow);
    assert!(!shared.borrow().expanded.contains("docs"));
    window.set_rtl(false);
    window.invoke_begin_tree_drag("docs".into());
    key(window, Key::End);
    key(window, Key::RightArrow);
    let drop_target = capture(window, output, "drop-target")?;
    key(window, Key::Return);
    assert!(!window.get_tree_dragging());
    assert_eq!(
        shared
            .borrow()
            .tree_nodes
            .iter()
            .find(|node| node.key == "docs")
            .unwrap()
            .parent_key,
        "photos"
    );

    window.set_has_more(true);
    window.invoke_table_jump(8, 0);
    let footer = capture(window, output, "footer")?;
    window.set_sample_footer(true);
    let footer_bounds: Vec<_> = window.get_footer_sample_bounds().iter().collect();
    let footer_part =
        json!({"text": window.get_footer_sample_text().as_str(), "bounds": footer_bounds});
    capture(window, output, "table-footer-part")?;
    window.set_footer_text("".into());
    assert_eq!(
        window.get_footer_sample_bounds().iter().collect::<Vec<_>>(),
        footer_bounds,
        "clearing the footer label must preserve cell bounds"
    );
    capture(window, output, "table-footer-empty")?;
    window.set_footer_text("Summary".into());
    window.set_sample_footer(false);
    assert!(shared.borrow().events.contains(&json!(["table-load"])));
    shared.borrow_mut().tree_nodes.insert(
        0,
        TreeRowData {
            key: "root-loader".into(),
            loader: true,
            loading: true,
            load_generation: 2,
            ..TreeRowData::default()
        },
    );
    publish_tree(window, shared, None);
    window.invoke_tree_jump(0);
    let loader = capture(window, output, "tree-loading")?;
    let pending_requests = shared
        .borrow()
        .events
        .iter()
        .filter(|event| event[0] == "tree-load")
        .count();
    assert_eq!(pending_requests, 0);
    shared.borrow_mut().tree_nodes[0].loading = false;
    publish_tree(window, shared, None);
    capture(window, output, "tree-load-request")?;
    let requests = shared
        .borrow()
        .events
        .iter()
        .filter(|event| **event == json!(["tree-load", "root-loader", 2]))
        .count();
    assert_eq!(requests, 1);
    publish_tree(window, shared, None);
    let loaded = window
        .get_tree_items()
        .iter()
        .find(|item| item.key == "loaded")
        .expect("the loader was replaced by its returned child");
    let (events, first_row) = {
        let state = shared.borrow();
        (
            state.events.clone(),
            state.records.first().unwrap().key.to_string(),
        )
    };
    assert_eq!(first_row, "r7");
    Ok(
        json!({"sorted":sorted, "resized": resized, "editing": editing, "dropTarget": drop_target, "footer": footer,
        "treeLoading": loader, "events":events, "parts": {
            "footer": footer_part, "treeLoader": {
                "pendingRequests": pending_requests, "requests": requests, "loaded": loaded.label.as_str()
            }
        }}),
    )
}

fn column_resize(window: &TablesDemo, shared: &Rc<RefCell<State>>) -> Value {
    let width = || shared.borrow().columns[0].width;
    let mut directions = serde_json::Map::new();
    for rtl in [false, true] {
        configure(window, shared);
        window.set_coarse(false);
        window.set_drag_enabled(false);
        window.set_rtl(rtl);
        window.set_sorting(TableSort::default());
        window.invoke_table_jump(0, 0);
        let name_x = if rtl { 355.0 } else { 115.0 };
        let edge = |width| if rtl { 419.0 - width } else { 61.0 + width };
        let mut steps = Vec::new();
        let mut record = |label, expected| {
            assert_eq!(width(), expected, "{label} (RTL {rtl})");
            steps.push(json!([label, expected]));
        };
        let choose_resize = |activation: SharedString| {
            key(window, Key::Return);
            key(window, Key::End);
            let count = shared.borrow().events.len();
            key_event(window, true, activation.clone());
            assert_eq!(shared.borrow().events.len(), count + 1);
            key_event(window, false, activation);
            assert_eq!(shared.borrow().events.len(), count + 1);
        };

        click(window, name_x, 36.0);
        key(window, Key::Escape);
        assert!(
            shared.borrow().events.is_empty(),
            "closing the menu has no action"
        );
        key(window, Key::Space);
        key(window, Key::End);
        key_event(window, true, Key::Return);
        assert_eq!(
            shared.borrow().events,
            [json!(["resize-start", "c0", 144.0])]
        );
        key_event(window, false, Key::Return);
        assert_eq!(
            shared.borrow().events,
            [json!(["resize-start", "c0", 144.0])]
        );
        record("start", 144.0);
        key_event(window, true, Key::RightArrow);
        record("ArrowRight", if rtl { 134.0 } else { 154.0 });
        key_event(window, false, Key::RightArrow);
        key(window, Key::LeftArrow);
        record("ArrowLeft", 144.0);
        key(window, Key::UpArrow);
        record("ArrowUp", 154.0);
        key(window, Key::DownArrow);
        record("ArrowDown", 144.0);
        key(window, Key::UpArrow);
        record("ArrowUp", 154.0);
        key_event(window, true, Key::Escape);
        record("Escape", 154.0);
        assert_eq!(
            shared.borrow().events.last(),
            Some(&json!(["resize-end", "c0", 154.0, false]))
        );
        key_event(window, false, Key::Escape);

        for (finish, label, expected) in [
            (Key::Return, "Enter", 164.0),
            (Key::Space, "Space", 174.0),
            (Key::Tab, "Tab", 184.0),
        ] {
            // The next opening proves completion returned focus to the same header.
            choose_resize(if finish == Key::Space {
                Key::Space.into()
            } else {
                Key::Return.into()
            });
            key(window, Key::UpArrow);
            key(window, finish);
            record(label, expected);
        }
        choose_resize(Key::Return.into());
        for _ in 0..20 {
            key(window, Key::UpArrow);
        }
        record("maximum", 220.0);
        key(window, Key::DownArrow);
        record("reverse at maximum", 210.0);
        for _ in 0..20 {
            key(window, Key::DownArrow);
        }
        record("minimum", 96.0);
        key(window, Key::UpArrow);
        record("reverse at minimum", 106.0);
        key(window, Key::Return);
        record("finish", 106.0);

        let x = edge(width());
        move_to(window, x, 36.0);
        pointer(window, true, x, 36.0);
        record("pointer press", 106.0);
        let release = x + if rtl { -36.0 } else { 36.0 };
        move_to(window, release, 101.0);
        record("pointer drag", 142.0);
        pointer(window, false, release, 101.0);
        record("pointer release outside header", 142.0);

        let events = shared.borrow().events.clone();
        let boundaries: Vec<_> = events
            .iter()
            .filter(|event| event[0] != "resize-change")
            .cloned()
            .collect();
        let expected: Vec<_> = [
            (144, 154),
            (154, 164),
            (164, 174),
            (174, 184),
            (184, 106),
            (106, 142),
        ]
        .into_iter()
        .flat_map(|(start, end)| {
            [
                json!(["resize-start", "c0", start as f32]),
                json!(["resize-end", "c0", end as f32, false]),
            ]
        })
        .collect();
        assert_eq!(
            boundaries, expected,
            "resize session boundaries in RTL {rtl}"
        );
        assert!(
            events.windows(2).all(|pair| pair[0] != pair[1]),
            "duplicate native change"
        );

        // The menu has explicit sort actions even when one direction is already committed.
        for (position, direction) in [
            (Key::Home, TableSortDirection::Ascending),
            (Key::Home, TableSortDirection::Descending),
        ] {
            key(window, Key::Return);
            key(window, position);
            if direction == TableSortDirection::Descending {
                key(window, Key::DownArrow);
            }
            key(window, Key::Return);
            assert_eq!(window.get_sorting().direction, direction);
        }
        directions.insert(
            if rtl { "rtl" } else { "ltr" }.into(),
            json!({"steps": steps, "events": events}),
        );
    }

    configure(window, shared);
    window.set_rtl(false);
    window.set_sorting(TableSort::default());
    window.invoke_table_jump(0, 0);
    let read_events = || shared.borrow().events.clone();
    click(window, 240.0, 36.0);
    assert_eq!(window.get_sorting().key, "c1");
    key(window, Key::F2);
    assert_eq!(read_events(), [json!(["sort", "c1", "Ascending"])]);

    shared.borrow_mut().columns[0].sortable = false;
    window.set_columns(model(shared.borrow().columns.clone()));
    shared.borrow_mut().events.clear();
    click(window, 115.0, 36.0);
    key(window, Key::Home);
    key(window, Key::Return);
    key(window, Key::UpArrow);
    window.set_table_enabled(false);
    slint::platform::update_timers_and_animations();
    let canceled = read_events();
    assert_eq!(width(), 144.0);
    assert_eq!(
        canceled,
        [
            json!(["resize-start", "c0", 144.0]),
            json!(["resize-change", "c0", 154.0]),
            json!(["resize-change", "c0", 144.0]),
            json!(["resize-end", "c0", 144.0, true]),
        ]
    );
    window.set_table_enabled(true);

    let start_x = 205.0;
    move_to(window, start_x, 36.0);
    pointer(window, true, start_x, 36.0);
    move_to(window, start_x + 36.0, 101.0);
    window.set_table_enabled(false);
    slint::platform::update_timers_and_animations();
    pointer(window, false, start_x + 36.0, 101.0);
    let interrupted = read_events().split_off(canceled.len());
    assert_eq!(
        interrupted,
        [
            json!(["resize-start", "c0", 144.0]),
            json!(["resize-change", "c0", 180.0]),
            json!(["resize-change", "c0", 144.0]),
            json!(["resize-end", "c0", 144.0, true]),
        ]
    );
    window.set_table_enabled(true);
    click(window, 115.0, 36.0);
    key(window, Key::Home);
    key(window, Key::Return);
    key(window, Key::DownArrow);
    {
        let mut model_state = shared.borrow_mut();
        model_state.columns.remove(0);
        let mut offset = 0.0;
        for column in &mut model_state.columns {
            column.offset = offset;
            offset += column.width;
        }
    }
    window.set_columns(model(shared.borrow().columns.clone()));
    slint::platform::update_timers_and_animations();
    key(window, Key::Escape);
    let removed = read_events().split_off(canceled.len() + interrupted.len());
    assert_eq!(
        removed,
        [
            json!(["resize-start", "c0", 144.0]),
            json!(["resize-change", "c0", 134.0]),
            json!(["resize-end", "c0", 144.0, true]),
        ]
    );
    json!({"directions": directions, "disabled": canceled, "interrupted": interrupted, "removed": removed})
}

fn dynamic_column_resize(window: &TablesDemo, shared: &Rc<RefCell<State>>) -> Value {
    let mut results = serde_json::Map::new();
    for rtl in [false, true] {
        configure(window, shared);
        window.set_rtl(rtl);
        window.set_coarse(false);
        window.set_drag_enabled(false);
        window.set_sorting(TableSort::default());
        window.invoke_table_jump(0, 0);
        let name_x = if rtl { 355.0 } else { 115.0 };
        let grow = if rtl { Key::LeftArrow } else { Key::RightArrow };
        let shrink = if rtl { Key::RightArrow } else { Key::LeftArrow };
        let events = || shared.borrow().events.clone();
        let mutate = |update: fn(&mut TableColumnData)| {
            let count = events().len();
            update_first_column(window, shared, update);
            slint::platform::update_timers_and_animations();
            assert_eq!(events().len(), count, "model updates emit no user callback");
        };

        click(window, name_x, 36.0);
        key(window, Key::Escape);
        key(window, Key::F2);
        mutate(|column| column.max_width = 150.0);
        key(window, grow);
        mutate(|column| column.max_width = 220.0);
        key(window, grow);
        mutate(|column| column.min_width = 164.0);
        key(window, shrink);
        mutate(|column| column.min_width = 96.0);
        key(window, shrink);
        mutate(|column| column.width = 144.0);
        key(window, grow);
        key(window, Key::Escape);
        let bounds = events();
        assert_eq!(
            bounds,
            [
                json!(["resize-start", "c0", 144.0]),
                json!(["resize-change", "c0", 150.0]),
                json!(["resize-change", "c0", 160.0]),
                json!(["resize-change", "c0", 164.0]),
                json!(["resize-change", "c0", 154.0]),
                json!(["resize-change", "c0", 154.0]),
                json!(["resize-end", "c0", 154.0, false]),
            ],
            "live bounds and host width in RTL {rtl}"
        );

        let activate_resize = || {
            let before = events().len();
            key(window, Key::Return);
            key(window, Key::Escape);
            assert_eq!(
                &events()[before..],
                &[
                    json!(["resize-start", "c0", 154.0]),
                    json!(["resize-end", "c0", 154.0, false]),
                ]
            );
        };
        key(window, Key::Return);
        key(window, Key::End);
        mutate(|column| column.sortable = false);
        activate_resize();
        key(window, Key::Return);
        mutate(|column| column.sortable = true);
        activate_resize();

        key(window, Key::Return);
        key(window, Key::Home);
        mutate(|column| column.sortable = false);
        let before = events().len();
        key(window, Key::Return);
        assert_eq!(
            events().len(),
            before,
            "removed sort command never activates Resize"
        );
        key(window, Key::DownArrow);
        activate_resize();

        mutate(|column| column.sortable = true);
        key(window, Key::Return);
        key(window, Key::End);
        mutate(|column| column.resizable = false);
        key(window, Key::Return);
        assert_eq!(events().last(), Some(&json!(["sort", "c0", "Ascending"])));

        mutate(|column| column.resizable = true);
        let live = Rc::new(VecModel::from(shared.borrow().columns.clone()));
        window.set_columns(ModelRc::from(live.clone()));
        key(window, Key::Return);
        key(window, Key::End);
        let before = events().len();
        let remaining = {
            let mut state = shared.borrow_mut();
            let removed_width = state.columns.remove(0).width;
            for column in &mut state.columns {
                column.offset -= removed_width;
            }
            state.columns.clone()
        };
        live.set_vec(remaining);
        slint::platform::update_timers_and_animations();
        assert_eq!(
            events().len(),
            before,
            "removing the open column invokes no command"
        );
        key(window, Key::Return);
        assert_eq!(&events()[before..], &[json!(["sort", "c1", "Ascending"])]);
        results.insert(
            if rtl { "rtl" } else { "ltr" }.into(),
            json!({"bounds": bounds, "events": events()}),
        );
    }
    json!(results)
}

fn header_selection(window: &TablesDemo, shared: &Rc<RefCell<State>>) -> Value {
    configure(window, shared);
    window.set_coarse(false);
    window.set_rtl(false);
    window.set_drag_enabled(false);
    shared.borrow_mut().records.truncate(3);
    publish_table(window, shared);
    window.invoke_table_jump(0, 0);

    let mut trace = Vec::new();
    let mut check = |step: &str, expected| {
        let flags = (window.get_all_selected(), window.get_partial_selection());
        assert_eq!(flags, expected, "{step}");
        trace.push(json!([step, flags.0, flags.1]));
    };
    let off = (false, false);
    let mixed = (false, true);
    let on = (true, false);
    let check_x = 41.0;
    let header_y = 36.0;

    check("initial", off);
    click(window, check_x, 113.0);
    check("disabled row ignored", off);
    click(window, check_x, 73.0);
    check("first explicit selection", mixed);
    shared.borrow_mut().records[0].disabled = true;
    publish_table(window, shared);
    check("disabled explicit selection does not count", off);
    shared.borrow_mut().records[0].disabled = false;
    publish_table(window, shared);
    check("re-enabled explicit selection restores mixed state", mixed);
    click(window, check_x, 153.0);
    check("all enabled rows selected individually", on);
    click(window, check_x, header_y);
    check("header clears explicit full selection", off);
    click(window, check_x, header_y);
    check("header selects all", on);
    click(window, check_x, 73.0);
    check("first exclusion", mixed);
    click(window, check_x, 153.0);
    check("all enabled rows excluded individually", off);
    click(window, check_x, header_y);
    check("header restores full selection", on);

    click(window, check_x, 73.0);
    shared.borrow_mut().records[0].disabled = true;
    publish_table(window, shared);
    check("disabled exclusion does not affect full selection", on);
    shared.borrow_mut().records[0].disabled = false;
    publish_table(window, shared);
    check("re-enabled exclusion restores mixed state", mixed);
    shared.borrow_mut().records.remove(0);
    publish_table(window, shared);
    check("permanently removed exclusion does not count", on);
    for row in &mut shared.borrow_mut().records {
        row.disabled = true;
    }
    publish_table(window, shared);
    click(window, check_x, header_y);
    check("all rows disabled", off);
    shared.borrow_mut().records.clear();
    publish_table(window, shared);
    click(window, check_x, header_y);
    check("empty model", off);
    json!(trace)
}

fn large(
    window: &TablesDemo,
    shared: &Rc<RefCell<State>>,
    output: &Path,
) -> Result<Value, Box<dyn Error>> {
    let rows = Rc::new(Lazy {
        count: 1_000_000,
        reads: Cell::new(0),
        item: |i| table_record(i, 512),
    });
    let nodes = Rc::new(Lazy {
        count: 1_000_000,
        reads: Cell::new(0),
        item: |i| {
            let mut item = node(
                &format!("node{i}"),
                "",
                &format!("Node {i}"),
                false,
                i % 10_000 == 0,
            );
            item.level = if i % 12 == 0 { 15 } else { 1 };
            item
        },
    });
    let (columns, table, tree) = {
        let mut state = shared.borrow_mut();
        state.columns = columns(512);
        state.table_model = Rows {
            items: ModelRc::from(rows.clone()),
            lazy_prefix: Some("r"),
            disabled_keys: Some(HashSet::from([format!("r{DISABLED_TABLE_INDEX}")])),
        };
        state.tree_model = Rows {
            items: ModelRc::from(nodes.clone()),
            lazy_prefix: Some("node"),
            disabled_keys: None,
        };
        (
            model(state.columns.clone()),
            state.table_model.items.clone(),
            state.tree_model.items.clone(),
        )
    };
    window.set_columns(columns);
    window.set_rows(table);
    window.set_tree_items(tree);
    update_table_selection(window, shared);
    window.invoke_table_jump(100_002, 450);
    window.invoke_tree_jump(100_008);
    let captured = capture(window, output, "large")?;
    assert!((1..=10).contains(&window.get_realized_table_rows()));
    assert!((1..=8).contains(&window.get_realized_columns()));
    assert!((1..=10).contains(&window.get_realized_tree_items()));
    assert!(window.get_table_scroll_x() > 57_000.0);
    assert!(window.get_table_scroll_y() > 3_999_000.0);
    assert!(window.get_tree_scroll() > 3_999_000.0);
    assert!(
        rows.reads.get() < 600 && nodes.reads.get() < 300,
        "row reads {} / {}",
        rows.reads.get(),
        nodes.reads.get()
    );
    let table_reads = rows.reads.get();
    for (event, expected) in [
        (Input::Checkbox(0, "r0"), (false, true)),
        (Input::SelectAll, (true, false)),
        (Input::Checkbox(0, "r0"), (false, true)),
    ] {
        let mut state = shared.borrow_mut();
        let State {
            table, table_model, ..
        } = &mut *state;
        assert!(
            table
                .apply(table_model, event, Instant::now())
                .selection_changed
        );
        let reads_before_header = rows.reads.get();
        assert_eq!(state.table_header_selection(), expected);
        assert_eq!(
            rows.reads.get(),
            reads_before_header,
            "header visited a lazy table row"
        );
    }
    Ok(
        json!({"capture": captured, "tableReads": table_reads, "treeReads": nodes.reads.get(),
        "headerSelectionRowReads": 0,
        "scroll": [window.get_table_scroll_x(), window.get_table_scroll_y(), window.get_tree_scroll()]}),
    )
}

fn pointer_drag(window: &TablesDemo, shared: &Rc<RefCell<State>>) -> Value {
    configure(window, shared);
    window.set_drag_enabled(true);
    window.invoke_table_jump(0, 0);
    window.invoke_tree_jump(0);

    move_to(window, 28.0, 71.0);
    pointer(window, true, 28.0, 71.0);
    move_to(window, 200.0, 208.0);
    assert!(window.get_table_dragging());
    pointer(window, false, 200.0, 208.0);
    assert!(!window.get_table_dragging());
    assert_eq!(window.get_rows().row_data(3).unwrap().key, "r0");

    move_to(window, 28.0, 115.0);
    pointer(window, true, 28.0, 115.0);
    move_to(window, 730.0, 350.0);
    assert!(window.get_table_dragging());
    pointer(window, false, 730.0, 350.0);
    assert!(!window.get_table_dragging());
    assert_eq!(window.get_rows().row_data(1).unwrap().key, "r2");

    move_to(window, 489.0, 40.0);
    pointer(window, true, 489.0, 40.0);
    move_to(window, 600.0, 120.0);
    assert!(window.get_tree_dragging());
    pointer(window, false, 600.0, 120.0);
    assert!(!window.get_tree_dragging());
    let state = shared.borrow();
    let documents = state
        .tree_nodes
        .iter()
        .find(|node| node.key == "docs")
        .unwrap();
    assert_eq!(documents.parent_key, "photos");
    json!({"events": state.events})
}

fn measured_rows(
    window: &TablesDemo,
    shared: &Rc<RefCell<State>>,
    output: &Path,
) -> Result<Value, Box<dyn Error>> {
    configure(window, shared);
    for (index, row) in shared.borrow_mut().records.iter_mut().enumerate() {
        row.offset = index as f32 * 60.0;
        row.height = 60.0;
    }
    publish_table(window, shared);
    window.set_measured_rows(true);
    window.invoke_table_jump(0, 0);
    window.invoke_table_jump(7, 0);
    assert_eq!(window.get_table_scroll_y(), 254.0);
    let result = capture(window, output, "wrap")?;
    assert!(window.get_realized_table_rows() <= 6);
    window.set_measured_rows(false);
    Ok(result)
}

fn work(
    window: &TablesDemo,
    shared: &Rc<RefCell<State>>,
    output: &Path,
) -> Result<(), Box<dyn Error>> {
    let mut report = serde_json::Map::new();
    for (dark, coarse) in [(false, false), (false, true), (true, false), (true, true)] {
        report.insert(
            format!(
                "{}-{}",
                if dark { "dark" } else { "light" },
                if coarse { "coarse" } else { "fine" }
            ),
            profile(window, shared, output, dark, coarse)?,
        );
    }
    report.insert("interaction".into(), interaction(window, shared, output)?);
    report.insert("columnResize".into(), column_resize(window, shared));
    report.insert(
        "columnResizeModelUpdates".into(),
        dynamic_column_resize(window, shared),
    );
    report.insert("headerSelection".into(), header_selection(window, shared));
    report.insert("pointerDrag".into(), pointer_drag(window, shared));
    report.insert("wrap".into(), measured_rows(window, shared, output)?);
    report.insert("large".into(), large(window, shared, output)?);
    fs::write(
        output.join("native.json"),
        serde_json::to_vec_pretty(&report)?,
    )?;
    println!("Table and tree verification passed");
    Ok(())
}

pub fn run(
    window: TablesDemo,
    shared: Rc<RefCell<State>>,
    output: PathBuf,
) -> Result<(), Box<dyn Error>> {
    fs::create_dir_all(&output)?;
    window.set_fixture(true);
    if cfg!(target_os = "linux") {
        window.set_fixture_font("Liberation Sans".into());
    }
    window.show()?;
    window.window().set_size(PhysicalSize::new(740, 470));
    let result = Rc::new(RefCell::new(None));
    let saved = result.clone();
    slint::Timer::single_shot(Duration::from_millis(150), move || {
        *saved.borrow_mut() = Some(work(&window, &shared, &output));
        slint::quit_event_loop().unwrap();
    });
    slint::run_event_loop()?;
    let outcome = result.borrow_mut().take().ok_or("fixture did not run")?;
    outcome
}

#[cfg(all(test, feature = "fixture"))]
mod tree_decoration;

#[cfg(test)]
fn offscreen_window() -> Result<TablesDemo, Box<dyn Error>> {
    use slint::platform::software_renderer::{MinimalSoftwareWindow, RepaintBufferType};

    struct Offscreen(Rc<MinimalSoftwareWindow>);

    impl slint::platform::Platform for Offscreen {
        fn create_window_adapter(
            &self,
        ) -> Result<Rc<dyn slint::platform::WindowAdapter>, slint::PlatformError> {
            Ok(self.0.clone())
        }
    }

    let surface = MinimalSoftwareWindow::new(RepaintBufferType::NewBuffer);
    slint::platform::set_platform(Box::new(Offscreen(surface.clone())))?;
    let window = TablesDemo::new()?;
    window.set_fixture(true);
    window.show()?;
    surface.set_size(PhysicalSize::new(740, 470));
    window
        .window()
        .dispatch_event(WindowEvent::WindowActiveChanged(true));
    Ok(window)
}

#[cfg(test)]
mod editor_cancel {
    use super::*;

    #[test]
    fn table_editor_escape_policy() -> Result<(), Box<dyn Error>> {
        let window = offscreen_window()?;
        let state = connect(&window);
        configure(&window, &state);

        let events = || state.borrow().events.clone();
        let canceled = json!(["edit-cancel", "r0", "c1"]);
        let opened = json!(["edit-open", "r0", "c1"]);
        let committed = || {
            window
                .get_rows()
                .row_data(2)
                .unwrap()
                .cells
                .row_data(1)
                .unwrap()
                .text
        };

        window.invoke_open_editor(0, 1);
        assert!(window.get_editing());
        key(&window, "9");
        state.borrow_mut().records.swap(0, 2);
        publish_table(&window, &state);
        let before = events().len();
        key(&window, Key::Escape);
        assert!(!window.get_editing());
        assert_eq!(&events()[before..], &[] as &[Value]);
        assert_eq!(committed(), "10 units");
        assert_eq!(state.borrow().table.focused_key(), Some("r0"));
        assert_eq!(window.get_focused_column(), 1);

        key(&window, Key::F2);
        assert!(window.get_editing());
        assert_eq!(events().last(), Some(&opened));
        key(&window, Key::Return);
        assert!(!window.get_editing());
        assert_eq!(
            events().last(),
            Some(&json!(["edit-submit", "r0", "c1", "10 units"]))
        );

        key(&window, Key::F2);
        assert!(window.get_editing());
        key(&window, "8");
        let before = events().len();
        key(&window, Key::Tab);
        key(&window, Key::Space);
        assert!(!window.get_editing());
        assert_eq!(committed(), "10 units");
        assert_eq!(&events()[before..], std::slice::from_ref(&canceled));
        assert_eq!(state.borrow().table.focused_key(), Some("r0"));

        for (coarse, notify) in [(false, true), (true, false)] {
            window.set_coarse(coarse);
            window.set_notify_on_fine_escape(notify);
            window.invoke_open_editor(2, 1);
            assert!(window.get_editing());
            let before = events().len();
            key(&window, Key::Escape);
            assert!(!window.get_editing());
            assert_eq!(&events()[before..], std::slice::from_ref(&canceled));
        }

        window.set_coarse(false);
        window.invoke_open_editor(2, 1);
        assert!(window.get_editing());
        let before = events().len();
        window.set_table_enabled(false);
        slint::platform::update_timers_and_animations();
        assert!(!window.get_editing());
        assert_eq!(&events()[before..], std::slice::from_ref(&canceled));
        window.set_table_enabled(true);

        window.invoke_open_editor(2, 1);
        assert!(window.get_editing());
        let before = events().len();
        state.borrow_mut().records.remove(2);
        publish_table(&window, &state);
        slint::platform::update_timers_and_animations();
        assert!(!window.get_editing());
        assert_eq!(&events()[before..], std::slice::from_ref(&canceled));
        Ok(())
    }
}
