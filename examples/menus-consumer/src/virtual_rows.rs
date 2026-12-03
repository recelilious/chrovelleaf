// SPDX-License-Identifier: Apache-2.0
use crate::{
    install_menu_logic,
    trigger_modes::{key, pointer, wait},
    AsyncLoadingWindow, MenuLogic, MenuRow, MenuRowKind,
};
use i_slint_core::{
    accessibility::AccessibleStringProperty,
    item_tree::{visit_items, ItemRc, ItemVisitorResult, TraversalOrder},
    items::{AccessibleRole, Flickable, ScrollBehavior, TextInput},
    lengths::LogicalPoint,
    window::WindowInner,
};
use serde_json::{json, Value};
use slint::{
    platform::{Key, PointerEventButton, WindowEvent},
    ComponentHandle, LogicalPosition, Model, ModelRc, ModelTracker, PlatformError, Window,
};
use std::{
    cell::{Cell, RefCell},
    fs,
    path::PathBuf,
    rc::Rc,
    time::Instant,
};

fn presented(item: &ItemRc) -> bool {
    item.is_visible()
        && item
            .accessible_string_property(AccessibleStringProperty::Enabled)
            .as_deref()
            != Some("false")
}

pub(crate) fn sample(window: &Window, start: Instant) -> Value {
    let frame = window.take_snapshot().expect("render a software frame");
    let frame_ms = start.elapsed().as_secs_f64() * 1000.0;
    let tree = WindowInner::from_pub(window).component();
    let mut rows = 0;
    let mut visible_rows = 0;
    let mut viewport = (0.0, 0.0);
    let mut viewport_origin = LogicalPoint::zero();
    let mut first_option: Option<usize> = None;
    let mut special = Value::Null;
    let mut first_enabled_mounted = false;
    let mut append_indicator = false;
    visit_items(
        &tree,
        TraversalOrder::BackToFront,
        |tree, _, index, &in_viewport| {
            let item = ItemRc::new(tree.clone(), index);
            let role = item.accessible_role();
            let name = item.accessible_string_property(AccessibleStringProperty::Label);
            let enters = role == AccessibleRole::List && name.as_deref() == Some("Async results");
            if enters {
                if !presented(&item) {
                    return ItemVisitorResult::SkipChildren;
                }
                let size = item.geometry().size;
                viewport = (size.width, size.height);
                viewport_origin = item.map_to_window(item.geometry().origin);
            }
            if in_viewport
                && role == AccessibleRole::ProgressIndicator
                && name.as_deref() == Some("Loading more…")
            {
                append_indicator = true;
            }
            if in_viewport && matches!(role, AccessibleRole::ListItem | AccessibleRole::Groupbox) {
                rows += 1;
                first_enabled_mounted |=
                    role == AccessibleRole::ListItem && name.as_deref() == Some("Result 1");
                let origin = item.map_to_window(item.geometry().origin);
                let size = item.geometry().size;
                let intersects = origin.y < viewport_origin.y + viewport.1
                    && origin.y + size.height > viewport_origin.y;
                visible_rows += usize::from(intersects);
                if role == AccessibleRole::ListItem && intersects {
                    let index = item
                        .accessible_string_property(AccessibleStringProperty::ItemIndex)
                        .and_then(|index| index.parse::<usize>().ok());
                    if let Some(index) = index {
                        first_option = Some(first_option.map_or(index, |first| first.min(index)));
                    }
                    if name.as_deref() == Some("Special result") {
                        special = json!({"index":index,"fullyVisible":origin.y >= viewport_origin.y && origin.y + size.height <= viewport_origin.y + viewport.1 + 1.0,
                            "x":origin.x + size.width / 2.0,"y":origin.y + size.height / 2.0});
                    }
                }
            }
            ItemVisitorResult::Continue(in_viewport || enters)
        },
        false,
    );
    json!({"realized":rows,"visible":visible_rows,"viewport":viewport,"frame":[frame.width(),frame.height()],
        "sampleMs":frame_ms,"firstOption":first_option,"special":special,"viewportOrigin":[viewport_origin.x,viewport_origin.y],
        "firstEnabledMounted":first_enabled_mounted,"appendIndicator":append_indicator})
}

fn scroll_viewport(window: &Window, offset: f32) {
    let tree = WindowInner::from_pub(window).component();
    let mut scrolled = false;
    visit_items(
        &tree,
        TraversalOrder::BackToFront,
        |tree, _, index, &inside| {
            let item = ItemRc::new(tree.clone(), index);
            let list = item.accessible_role() == AccessibleRole::List
                && item
                    .accessible_string_property(AccessibleStringProperty::Label)
                    .as_deref()
                    == Some("Async results");
            if list && !presented(&item) {
                return ItemVisitorResult::SkipChildren;
            }
            if inside {
                if let Some(viewport) = item.downcast::<Flickable>() {
                    viewport.as_pin_ref().scroll_to(
                        &item,
                        LogicalPosition::new(0.0, offset),
                        ScrollBehavior::Instant,
                    );
                    scrolled = true;
                    return ItemVisitorResult::Abort;
                }
            }
            ItemVisitorResult::Continue(inside || list)
        },
        false,
    );
    assert!(scrolled, "fixture list has a scrollable viewport");
}

struct CountedRows {
    rows: Vec<MenuRow>,
    reads: Cell<usize>,
}

impl Model for CountedRows {
    type Data = MenuRow;
    fn row_count(&self) -> usize {
        self.rows.len()
    }
    fn row_data(&self, index: usize) -> Option<MenuRow> {
        self.reads.set(self.reads.get() + 1);
        self.rows.get(index).cloned()
    }
    fn model_tracker(&self) -> &dyn ModelTracker {
        &()
    }
}

pub(crate) fn make_rows(count: usize) -> Vec<MenuRow> {
    let mut rows = Vec::with_capacity(count + count / 64);
    for index in 0..count {
        if index % 64 == 0 {
            rows.push(MenuRow {
                key: format!("section-{index}").into(),
                label: format!("Section {index}").into(),
                kind: MenuRowKind::Section,
                ..Default::default()
            });
        }
        rows.push(MenuRow {
            key: format!("row-{index}").into(),
            label: if index == count - 1 {
                "Special result".into()
            } else {
                format!("Result {index}").into()
            },
            enabled: index % 64 != 0,
            ..Default::default()
        });
    }
    rows
}

pub fn provider(directory: PathBuf) -> Result<(), PlatformError> {
    const SIZE: usize = 16_384;
    let ui = AsyncLoadingWindow::new()?;
    install_menu_logic(ui.global::<MenuLogic>());
    let rows = Rc::new(slint::VecModel::from(make_rows(SIZE)));
    ui.set_rows(ModelRc::from(rows.clone()));
    ui.set_frameless(true);
    let commits = Rc::new(RefCell::new(Vec::new()));
    ui.on_action({
        let commits = commits.clone();
        move |key| commits.borrow_mut().push(key.to_string())
    });
    ui.show()?;
    ui.invoke_focus_input();

    let command = directory.join("input");
    let response = directory.join("fixture.json");
    let busy = Rc::new(Cell::new(false));
    let weak = ui.as_weak();
    let input = slint::Timer::default();
    input.start(slint::TimerMode::Repeated, std::time::Duration::from_millis(20), move || {
        if busy.get() {
            return;
        }
        let Ok(request) = fs::read_to_string(&command) else { return };
        fs::remove_file(&command).expect("consume provider command");
        let Some(ui) = weak.upgrade() else { return };
        let request = request.trim().to_owned();
        match request.as_str() {
            "ready" => ui.invoke_focus_input(),
            "first" | "skip-gap" | "restore-by-key" => key(ui.window(), Key::DownArrow, None),
            "home" => key(ui.window(), Key::Home, None),
            "end" => key(ui.window(), Key::End, None),
            "before-gap" => {
                for _ in 0..62 { key(ui.window(), Key::DownArrow, None); }
            }
            "far" => key(ui.window(), Key::UpArrow, None),
            "close" => key(ui.window(), Key::Escape, None),
            "commit" => key(ui.window(), Key::Return, None),
            "wheel-away" | "wheel-back" => {
                let state = sample(ui.window(), Instant::now());
                let x = state["viewportOrigin"][0].as_f64().unwrap() as f32 + 60.0;
                let y = state["viewportOrigin"][1].as_f64().unwrap() as f32 + 80.0;
                ui.window().dispatch_event(WindowEvent::PointerScrolled {
                    position: LogicalPosition::new(x, y),
                    delta_x: 0.0,
                    delta_y: if request == "wheel-away" { 960.0 } else { -960.0 },
                });
            }
            "pointer-hover" => {
                let state = sample(ui.window(), Instant::now());
                let x = state["special"]["x"].as_f64().unwrap() as f32;
                let y = state["special"]["y"].as_f64().unwrap() as f32 - 32.0;
                ui.window().dispatch_event(WindowEvent::PointerMoved {
                    position: LogicalPosition::new(x, y),
                });
            }
            "rename" => {
                let index = rows.row_count() - 1;
                let mut row = rows.row_data(index).unwrap();
                row.label = "Renamed result".into();
                rows.set_row_data(index, row);
            }
            "replace" => {
                let mut replacement = make_rows(SIZE);
                let last = replacement.last_mut().unwrap();
                last.key = "replacement".into();
                last.label = "Replacement result".into();
                ui.set_rows(ModelRc::new(slint::VecModel::from(replacement)));
            }
            other => panic!("unknown provider fixture command {other}"),
        }
        busy.set(true);
        let (weak, commits, response, busy) = (weak.clone(), commits.clone(), response.clone(), busy.clone());
        slint::Timer::single_shot(std::time::Duration::from_millis(250), move || {
            let Some(ui) = weak.upgrade() else { return };
            let window = WindowInner::from_pub(ui.window());
            let editor_focused = window.focus_item.borrow().upgrade().is_some_and(|item| {
                item.downcast::<TextInput>().is_some()
                    && item.accessible_string_property(AccessibleStringProperty::Label).as_deref() == Some("Async results")
            });
            let result = json!({"step": request, "logicalKey": ui.get_focused_key().as_str(),
                "editorInput": editor_focused, "open": ui.get_popup_open(),
                "query": ui.get_query().as_str(), "selection": ui.get_selection().as_str(), "commits": *commits.borrow(),
                "layout": sample(ui.window(), Instant::now())});
            let temporary = response.with_extension("new");
            fs::write(&temporary, serde_json::to_vec(&result).unwrap()).expect("write fixture observation");
            fs::rename(&temporary, &response).expect("publish fixture observation");
            busy.set(false);
        });
    });
    slint::run_event_loop()
}

async fn case(ui: &AsyncLoadingWindow, size: usize, inline: bool, baseline: bool) -> Value {
    ui.set_inline_mode(inline);
    ui.invoke_reset_editable_state();
    ui.set_rows(ModelRc::default());
    ui.set_has_more(false);
    ui.set_load_state(crate::MenuLoadingState::Idle);
    wait(12).await;
    ui.invoke_focus_input();
    key(ui.window(), "a", Some(Key::Control));
    key(ui.window(), Key::Backspace, None);
    ui.invoke_set_popup_open(false);
    let rows = make_rows(size);
    let total = rows.len();
    let model = Rc::new(CountedRows {
        rows,
        reads: Cell::new(0),
    });
    let actions = Rc::new(RefCell::new(Vec::new()));
    ui.on_action({
        let actions = actions.clone();
        move |key| actions.borrow_mut().push(key.to_string())
    });
    let pages = Rc::new(Cell::new(0));
    ui.on_load_more({
        let pages = pages.clone();
        move || pages.set(pages.get() + 1)
    });
    ui.set_load_generation(size as i32);
    ui.set_has_more(true);
    let start = Instant::now();
    ui.set_rows(ModelRc::from(model.clone()));
    key(ui.window(), Key::DownArrow, None);
    wait(8).await;
    let mut open = sample(ui.window(), start);
    open["sourceReads"] = json!(model.reads.replace(0));
    assert!(
        open["visible"].as_u64().unwrap() > 0,
        "empty measurement {open}"
    );
    if baseline {
        return json!({"logicalRows":total,"options":size,"open":open});
    }
    assert_eq!(
        ui.get_focused_key(),
        "row-1",
        "navigation skips the heading and disabled option"
    );

    scroll_viewport(ui.window(), 896.0);
    let kept = sample(ui.window(), Instant::now());
    assert_eq!(
        kept["firstEnabledMounted"], true,
        "an active option remains realized while outside the viewport"
    );
    assert!(
        kept["firstOption"].as_u64().unwrap() > 1,
        "programmatic scroll: {kept}"
    );
    assert_eq!(ui.get_focused_key(), "row-1");
    scroll_viewport(ui.window(), 0.0);
    model.reads.set(0);

    let x = open["viewportOrigin"][0].as_f64().unwrap() as f32 + 60.0;
    let y = open["viewportOrigin"][1].as_f64().unwrap() as f32 + 80.0;
    let start = Instant::now();
    ui.window().dispatch_event(WindowEvent::PointerScrolled {
        position: LogicalPosition::new(x, y),
        delta_x: 0.0,
        delta_y: -960.0,
    });
    wait(205).await;
    let mut scroll = sample(ui.window(), start);
    scroll["sourceReads"] = json!(model.reads.replace(0));
    assert_eq!(
        scroll["sourceReads"], 0,
        "wheel scrolling should not refilter the source model"
    );
    assert!(
        scroll["firstOption"].as_u64().unwrap() > open["firstOption"].as_u64().unwrap(),
        "open {open}, scrolled {scroll}"
    );
    assert_eq!(pages.get(), 0);

    // Starting from a cleared virtual focus, Up wraps to the last enabled option.
    if !inline {
        ui.invoke_set_popup_open(false);
        wait(10).await;
    } else {
        // Reset inline focus without changing the model to exercise wrapping to the far end.
        ui.set_inline_mode(false);
        wait(8).await;
        ui.set_inline_mode(true);
    }
    ui.invoke_focus_input();
    key(ui.window(), Key::UpArrow, None);
    wait(20).await;
    let distant = sample(ui.window(), Instant::now());
    let last = format!("row-{}", size - 1);
    assert_eq!(ui.get_focused_key().as_str(), last);
    assert_eq!(distant["special"]["index"], total - 1);
    assert_eq!(distant["special"]["fullyVisible"], true);
    assert_eq!(
        pages.get(),
        1,
        "end sentinel uses the full logical collection"
    );
    ui.set_load_state(crate::MenuLoadingState::LoadingMore);
    assert_eq!(sample(ui.window(), Instant::now())["appendIndicator"], true);
    let start = Instant::now();
    if size >= 16384 {
        let x = distant["special"]["x"].as_f64().unwrap() as f32;
        let y = distant["special"]["y"].as_f64().unwrap() as f32;
        pointer(ui.window(), true, PointerEventButton::Left, x, y);
        pointer(ui.window(), false, PointerEventButton::Left, x, y);
    } else {
        key(ui.window(), Key::Return, None);
    }
    let select_ms = start.elapsed().as_secs_f64() * 1000.0;
    assert_eq!(*actions.borrow(), [last.clone()]);
    if !inline {
        assert_eq!(ui.get_selection().as_str(), last);
    }

    ui.invoke_focus_input();
    ui.set_has_more(false);
    ui.set_load_state(crate::MenuLoadingState::Idle);
    model.reads.set(0);
    let start = Instant::now();
    key(ui.window(), "a", Some(Key::Control));
    key(ui.window(), "special", None);
    let mut filter = sample(ui.window(), start);
    filter["sourceReads"] = json!(model.reads.replace(0));
    assert!(
        filter["realized"].as_u64().unwrap() <= 2 && filter["special"].is_object(),
        "expected only the matching option and heading: {filter}"
    );
    for result in [&open, &scroll, &distant] {
        assert!(
            result["realized"].as_u64().unwrap() < 64,
            "viewport must bound realization {result}"
        );
    }
    json!({"logicalRows":total,"options":size,"open":open,"scroll":scroll,"distant":distant,"selectedKey":last,"selectMs":select_ms,"filter":filter})
}

pub fn run(directory: PathBuf, frameless: bool, baseline: bool) -> Result<(), PlatformError> {
    fs::create_dir_all(&directory).unwrap();
    let ui = AsyncLoadingWindow::new()?;
    ui.set_frameless(frameless);
    install_menu_logic(ui.global::<MenuLogic>());
    let weak = ui.as_weak();
    slint::spawn_local(async move {
        let ui = weak.unwrap();
        let mut report = json!({"platform":std::env::consts::OS,"baseline":baseline,"controls":{}});
        wait(65).await;
        for (name, inline) in [("combo", false), ("autocomplete", true)] {
            let mut cases = Vec::new();
            let sizes: &[usize] = if baseline {
                &[512, 2048]
            } else {
                &[512, 2048, 16384]
            };
            for &size in sizes {
                let result = case(&ui, size, inline, baseline).await;
                println!(
                    "{name} {size} options: {} native rows",
                    result["open"]["realized"]
                );
                cases.push(result);
                report["controls"][name] = json!(cases);
                fs::write(
                    directory.join("observed.json"),
                    serde_json::to_vec_pretty(&report).unwrap(),
                )
                .unwrap();
            }
        }
        fs::write(
            directory.join("observed.json"),
            serde_json::to_vec_pretty(&report).unwrap(),
        )
        .unwrap();
        slint::quit_event_loop().unwrap();
    })
    .unwrap();
    ui.run()
}

fn offscreen_window() -> Result<AsyncLoadingWindow, PlatformError> {
    use slint::platform::software_renderer::{MinimalSoftwareWindow, RepaintBufferType};
    let surface = MinimalSoftwareWindow::new(RepaintBufferType::NewBuffer);
    slint::platform::set_platform(Box::new(crate::verify::Offscreen(surface.clone()))).unwrap();
    let ui = AsyncLoadingWindow::new()?;
    install_menu_logic(ui.global::<MenuLogic>());
    ui.show()?;
    surface.set_size(slint::PhysicalSize::new(640, 470));
    ui.window()
        .dispatch_event(WindowEvent::WindowActiveChanged(true));
    Ok(ui)
}

pub fn verify_offscreen(directory: PathBuf) -> Result<(), PlatformError> {
    use std::{
        future::Future,
        pin::pin,
        sync::{
            atomic::{AtomicBool, Ordering},
            Arc,
        },
        task::{Context, Poll, Wake, Waker},
        time::Duration,
    };
    struct Ready(AtomicBool);
    impl Wake for Ready {
        fn wake(self: Arc<Self>) {
            self.0.store(true, Ordering::Relaxed);
        }
    }
    let ui = offscreen_window()?;
    fs::create_dir_all(&directory).unwrap();
    let task = async {
        let mut report =
            json!({"platform":std::env::consts::OS,"backend":"minimal/software","controls":{}});
        for (kind, inline) in [("combo", false), ("autocomplete", true)] {
            let mut cases = Vec::new();
            for size in [512, 2048, 16384] {
                let result = case(&ui, size, inline, false).await;
                println!(
                    "{kind} {size} options: {} native rows",
                    result["open"]["realized"]
                );
                cases.push(result);
                report["controls"][kind] = json!(cases);
                fs::write(
                    directory.join("observed.json"),
                    serde_json::to_vec_pretty(&report).unwrap(),
                )
                .unwrap();
            }
        }
    };
    let mut task = pin!(task);
    let ready = Arc::new(Ready(AtomicBool::new(true)));
    let waker = Waker::from(ready.clone());
    let mut context = Context::from_waker(&waker);
    let start = Instant::now();
    while start.elapsed() < Duration::from_secs(30) {
        slint::platform::update_timers_and_animations();
        if ready.0.swap(false, Ordering::Relaxed)
            && task.as_mut().poll(&mut context) == Poll::Ready(())
        {
            return Ok(());
        }
        std::thread::sleep(Duration::from_millis(2));
    }
    panic!("virtual list software verification timed out");
}

pub fn baseline_offscreen(directory: PathBuf) -> Result<(), PlatformError> {
    let ui = offscreen_window()?;
    fs::create_dir_all(&directory).unwrap();
    let mut report =
        json!({"platform":std::env::consts::OS,"backend":"minimal/software","controls":{}});
    for (name, inline) in [("combo", false), ("autocomplete", true)] {
        ui.set_inline_mode(inline);
        let mut cases = Vec::new();
        for size in [512, 2048] {
            let rows = make_rows(size);
            let total = rows.len();
            ui.invoke_set_popup_open(false);
            let start = Instant::now();
            ui.set_rows(ModelRc::new(CountedRows {
                rows,
                reads: Cell::new(0),
            }));
            if !inline {
                ui.invoke_set_popup_open(true);
            }
            let open = sample(ui.window(), start);
            assert!(
                open["visible"].as_u64().unwrap() > 0,
                "empty measurement {open}"
            );
            println!("{name} {size} options: {} native rows", open["realized"]);
            cases.push(json!({"logicalRows":total,"options":size,"open":open}));
            report["controls"][name] = json!(cases);
            fs::write(
                directory.join("observed.json"),
                serde_json::to_vec_pretty(&report).unwrap(),
            )
            .unwrap();
        }
    }
    Ok(())
}
