use super::picker_bounds::{shown as shown_bound, time};
use super::picker_clock_feedback::{use_editor_locale, use_validation_locale};
use super::popup_times::timestamp;
use super::{
    bounds_json, capture, center, chord, geometry, key, pointer, settle, ElementHandle, Key,
    OverlayAnchor, Results, Value, ISOLATED,
};
use crate::{
    DateGranularity, DatePickerValidationMode, DateRange, DateValueKind, OverlayPlacement,
    PickerViewportExample,
};
use serde_json::json;
use slint::platform::WindowEvent;
use slint::{ComponentHandle, LogicalPosition, LogicalSize};
use std::{
    cell::Cell,
    fs,
    future::poll_fn,
    path::{Path, PathBuf},
    rc::Rc,
    task::Poll,
    time::Duration,
};

const CASES: [(&str, bool, f32, f32, bool); 6] = [
    ("range-room-below", true, 650.0, 48.0, true),
    ("range-room-above", true, 650.0, 530.0, true),
    ("range-no-flip", true, 650.0, 530.0, false),
    ("range-overflow-below", true, 360.0, 145.0, true),
    ("range-overflow-above", true, 375.0, 210.0, true),
    ("single-overflow", false, 360.0, 145.0, true),
];

fn element(app: &PickerViewportExample, name: &str) -> Option<OverlayAnchor> {
    ElementHandle::find_by_accessible_label(app, name)
        .next()
        .map(|item| geometry(&item))
}

fn within(rect: &OverlayAnchor, clip: &OverlayAnchor) -> bool {
    rect.x >= clip.x
        && rect.y >= clip.y
        && rect.x + rect.width <= clip.x + clip.width
        && rect.y + rect.height <= clip.y + clip.height
}

fn names(app: &PickerViewportExample) -> &[&'static str] {
    if app.get_range() {
        &["Start time", "End time"]
    } else {
        &["Time"]
    }
}

fn snap(app: &PickerViewportExample) -> Value {
    let image = app.window().take_snapshot().unwrap();
    let surface = app.get_surface();
    let mut clocks = Vec::new();
    if app.get_open() {
        for name in names(app) {
            let field = element(app, name);
            let hour = element(app, &format!("{name}, Hour"));
            let minute = element(app, &format!("{name}, Minute"));
            let mut focus = 0;
            let mut letters = 0;
            for piece in [&hour, &minute].into_iter().flatten() {
                if within(piece, &surface) {
                    for y in piece.y.ceil() as usize..(piece.y + piece.height).floor() as usize {
                        for x in piece.x.ceil() as usize..(piece.x + piece.width).floor() as usize {
                            let index = (y * image.width() as usize + x) * 4;
                            let pixel = &image.as_bytes()[index..index + 3];
                            focus += usize::from(pixel == [75, 117, 255]);
                            letters += usize::from(pixel.iter().all(|&channel| channel < 128));
                        }
                    }
                }
            }
            clocks.push(
                json!({"name": name, "rect": field.as_ref().map(bounds_json), "hour": hour.as_ref().map(bounds_json),
                "minute": minute.as_ref().map(bounds_json), "focusPixels": focus, "darkPixels": letters,
                "visible": field.as_ref().is_some_and(|rect| within(rect, &surface))}),
            );
        }
    }
    let range = app.get_range_value();
    json!({"viewport": [image.width(), image.height()], "anchor": bounds_json(&app.get_anchor()),
        "panel": bounds_json(&surface), "open": app.get_open(), "contentHeight": app.get_content_height(),
        "placement": match app.get_placement() { OverlayPlacement::Top => "top", OverlayPlacement::Bottom => "bottom", _ => "other" },
        "calendarError": app.get_calendar_error(), "clocks": clocks,
        "value": if app.get_range() { json!([timestamp(&range.start), timestamp(&range.end)]) } else { json!(timestamp(&app.get_single_value())) }})
}

fn traverse(app: &PickerViewportExample, clock: usize, backwards: bool) -> Option<Value> {
    for _ in 0..15 {
        if backwards {
            chord(app.window(), Key::Shift, Key::Tab);
        } else {
            key(app.window(), Key::Tab);
        }
        let current = snap(app);
        if current["clocks"][clock]["focusPixels"]
            .as_u64()
            .unwrap_or(0)
            > 15
        {
            return Some(current);
        }
    }
    None
}

fn show(app: &PickerViewportExample) {
    app.invoke_focus_trigger();
    key(app.window(), Key::Return);
    assert!(app.get_open());
}

fn set_values(app: &PickerViewportExample, valid: bool) {
    let start = if valid {
        time(2, 28, 9, 30, 0)
    } else {
        time(2, 28, 9, 29, 0)
    };
    app.set_single_value(start.clone());
    app.set_range_value(DateRange {
        start,
        end: time(2, 29, 17, 45, 0),
    });
    app.set_invalid(!valid);
    settle();
}

fn verify_bound_error_reveal(app: &PickerViewportExample, output: &Path, profile: &str) {
    set_values(app, true);
    app.set_validation_mode(DatePickerValidationMode::Aria);
    show(app);
    let height = app.get_content_height();
    for (index, label) in names(app).iter().enumerate() {
        traverse(app, index, false).expect("Tab reaches each clock");
        let name = format!("{label}, Minute");
        let segment = ElementHandle::find_by_accessible_label(app, &name)
            .next()
            .expect("each clock has a minute segment");
        let press = |key_value| {
            let bounds = geometry(&segment);
            assert!(
                within(&bounds, &app.get_surface()),
                "{profile} {name} is reachable"
            );
            let at = center(bounds);
            pointer(app.window(), at, true);
            pointer(app.window(), at, false);
            key(app.window(), key_value);
        };
        let (bad, repair, message) = if index == 0 {
            (Key::DownArrow, Key::UpArrow, "Value must be 9:30 or later.")
        } else {
            (
                Key::UpArrow,
                Key::DownArrow,
                "Value must be 17:45 or earlier.",
            )
        };
        press(bad);
        assert_eq!(
            segment.accessible_description().unwrap_or_default(),
            message
        );
        assert!(
            app.get_content_height() > height,
            "{profile} error contributes to scroll height"
        );
        capture(
            app.window(),
            output,
            &format!("{profile}-bound-clock-{index}"),
            app.get_surface(),
        );
        press(repair);
        assert!(segment
            .accessible_description()
            .unwrap_or_default()
            .is_empty());
        assert_eq!(
            app.get_content_height(),
            height,
            "{profile} repair restores scroll height"
        );
    }
    key(app.window(), Key::Escape);
}

fn verify_bound_formats(app: &PickerViewportExample, output: &Path) {
    assert!(!app.get_range());
    app.set_validation_mode(DatePickerValidationMode::Aria);
    app.set_precision(DateGranularity::Second);
    app.set_upper(Default::default());
    let mut results = Results::new();
    let mut hidden = Default::default();
    for (editor, validation, zone, winter, summer) in [
        ("en-US", "en-US", "America/New_York", -300, -240),
        ("en-GB", "en-GB", "America/New_York", -300, -240),
        ("fr-FR", "fr-FR", "America/New_York", -300, -240),
        ("ja-JP", "ja-JP", "America/New_York", -300, -240),
        ("ar-EG", "ar-EG", "America/New_York", -300, -240),
        ("hi-IN", "hi-IN", "America/New_York", -300, -240),
        ("th-TH", "th-TH", "America/New_York", -300, -240),
        ("en-GB", "fr-FR", "America/New_York", -300, -240),
        ("ar-EG", "en-US", "America/New_York", -300, -240),
        ("en-GB", "en-GB", "Europe/London", 0, 60),
        ("fr-FR", "fr-FR", "Europe/Paris", 60, 120),
        ("ja-JP", "ja-JP", "Asia/Tokyo", 540, 540),
        ("hi-IN", "hi-IN", "Asia/Kolkata", 330, 330),
        ("en-US", "en-US", "America/Havana", -300, -240),
        ("th-TH", "th-TH", "Asia/Bangkok", 420, 420),
        ("ar-EG", "ar-EG", "Africa/Cairo", 120, 180),
        ("ar-EG", "ar-EG", "UTC", 0, 0),
        ("en-US", "en-US", "Australia/Adelaide", 630, 570),
    ] {
        use_editor_locale(app, editor);
        use_validation_locale(app, validation);
        for (season, month, offset) in [("winter", 2, winter), ("summer", 7, summer)] {
            let case = format!("{editor}.{validation}.{season}.{zone}");
            let mut bound = time(month, 28, 9, 30, 20);
            bound.kind = DateValueKind::Zoned;
            bound.time_zone = zone.into();
            bound.offset_minutes = offset;
            app.set_lower(bound.clone());
            app.set_single_value(bound.clone());
            show(app);
            traverse(app, 0, false).expect("Tab reaches the one-digit clock");
            let name = "Time, Second";
            let segment = ElementHandle::find_by_accessible_label(app, name)
                .next()
                .expect(name);
            let at = center(geometry(&segment));
            pointer(app.window(), at, true);
            pointer(app.window(), at, false);
            let initial = shown_bound(&app.get_single_value());
            assert!(
                segment
                    .accessible_description()
                    .unwrap_or_default()
                    .is_empty(),
                "{case}"
            );
            key(app.window(), Key::DownArrow);
            assert_eq!(app.get_single_value().time.second, 19, "{case}");
            let invalid = shown_bound(&app.get_single_value());
            let message = segment.accessible_description().unwrap_or_default();
            assert!(!message.is_empty(), "{case}");
            if editor == "en-US" && season == "winter" && zone == "America/New_York" {
                app.set_hide_clock_zone(true);
                settle();
                hidden = segment.accessible_description().unwrap_or_default();
                assert_eq!(hidden, "Value must be 9:30:20 AM or later.");
                app.set_hide_clock_zone(false);
            }
            key(app.window(), Key::UpArrow);
            let repaired = shown_bound(&app.get_single_value());
            assert!(
                segment
                    .accessible_description()
                    .unwrap_or_default()
                    .is_empty(),
                "{case}"
            );
            results.insert(case, json!({"initial": initial, "invalid": invalid, "message": message.as_str(), "repaired": repaired}));
            key(app.window(), Key::Escape);
        }
    }
    fs::write(
        output.join("picker-clock-format.json"),
        serde_json::to_vec(&json!({"cases": results, "hidden-zone": hidden.as_str()})).unwrap(),
    )
    .unwrap();
}

fn verify_case(app: &PickerViewportExample, output: &Path, name: &str, range: bool) -> Value {
    let window = app.window();
    set_values(app, true);
    show(app);
    let mut trace = Results::new();
    trace.insert("opened".into(), snap(app));
    set_values(app, false);
    trace.insert("error".into(), snap(app));
    capture(window, output, &format!("{name}-error"), app.get_surface());
    set_values(app, true);
    trace.insert("repair".into(), snap(app));
    trace.insert("firstTab".into(), json!(traverse(app, 0, false)));
    if range {
        trace.insert("secondTab".into(), json!(traverse(app, 1, false)));
        trace.insert("firstBacktab".into(), json!(traverse(app, 0, true)));
    }
    app.set_invalid(true);
    settle();
    trace.insert("focusedError".into(), snap(app));
    app.set_invalid(false);
    settle();
    trace.insert("focusedRepair".into(), snap(app));
    key(window, Key::Escape);
    trace.insert("closed".into(), snap(app));
    key(window, Key::Return);
    let reopened = snap(app);
    assert!(app.get_open(), "Escape restores the trigger");
    trace.insert("reopened".into(), reopened);
    let surface = app.get_surface();
    window.dispatch_event(WindowEvent::PointerScrolled {
        position: LogicalPosition::new(
            surface.x + surface.width - 24.0,
            surface.y + 60.0_f32.min(surface.height / 2.0),
        ),
        delta_x: 0.0,
        delta_y: -800.0,
    });
    settle();
    trace.insert("wheel".into(), snap(app));
    capture(window, output, &format!("{name}-wheel"), app.get_surface());
    let mut hits = Vec::new();
    for (index, label) in names(app).iter().enumerate() {
        let Some(target) =
            element(app, &format!("{label}, Hour")).filter(|rect| within(rect, &app.get_surface()))
        else {
            hits.push(Value::Null);
            continue;
        };
        let at = center(target);
        pointer(window, at, true);
        pointer(window, at, false);
        key(
            window,
            if index == 0 {
                Key::UpArrow
            } else {
                Key::DownArrow
            },
        );
        hits.push(snap(app));
    }
    trace.insert("pointer".into(), json!(hits));
    window.dispatch_event(WindowEvent::PointerScrolled {
        position: LogicalPosition::new(
            surface.x + surface.width - 24.0,
            surface.y + 60.0_f32.min(surface.height / 2.0),
        ),
        delta_x: 0.0,
        delta_y: 800.0,
    });
    settle();
    trace.insert("wheelUp".into(), snap(app));
    key(window, Key::Escape);
    verify_bound_error_reveal(app, output, name);
    if name == "single-overflow" {
        verify_bound_formats(app, output);
    }
    json!(trace)
}

fn write_results(output: &Path, traces: Results, isolated: bool, scale: f32) {
    fs::write(output.join("picker-clock-viewport.json"), serde_json::to_vec_pretty(&json!({"platform": std::env::consts::OS,
        "backend": if isolated { "testing-software" } else { "winit-software" }, "scale": scale, "traces": traces})).unwrap()).unwrap();
}

fn make_case(
    range: bool,
    height: f32,
    anchor: f32,
    flip: bool,
) -> Result<PickerViewportExample, slint::PlatformError> {
    let app = PickerViewportExample::new()?;
    app.set_viewport_height(height);
    app.set_range(range);
    app.set_anchor_top(anchor);
    app.set_flip(flip);
    app.set_lower(time(2, 28, 9, 30, 0));
    app.set_upper(time(2, 29, 17, 45, 0));
    app.show()?;
    Ok(app)
}

async fn wait_for_window(app: &PickerViewportExample, logical: LogicalSize) {
    // Wait for the compositor to apply the actual window size before testing
    // that viewport. A synthetic resize only changes Slint's layout.
    app.window().set_size(logical);
    for attempt in 0..50 {
        let ready = Rc::new(Cell::new(false));
        let mut started = false;
        poll_fn(|context| {
            if ready.get() {
                return Poll::Ready(());
            }
            if !started {
                started = true;
                let ready = ready.clone();
                let wake = context.waker().clone();
                slint::Timer::single_shot(
                    Duration::from_millis(if attempt == 0 { 120 } else { 20 }),
                    move || {
                        ready.set(true);
                        wake.wake();
                    },
                );
            }
            Poll::Pending
        })
        .await;
        if app.window().size().to_logical(app.window().scale_factor()) == logical {
            return;
        }
    }
    panic!(
        "window did not resize to {logical:?}, actual size {:?}",
        app.window().size()
    );
}

pub fn run(
    output: PathBuf,
    isolated: bool,
    profile: Option<&str>,
) -> Result<(), slint::PlatformError> {
    fs::create_dir_all(&output).unwrap();
    let cases: Vec<_> = CASES
        .into_iter()
        .filter(|(name, ..)| profile.is_none_or(|profile| profile == *name))
        .collect();
    assert!(!cases.is_empty(), "unknown viewport profile");
    if isolated {
        slint::platform::set_platform(Box::new(i_slint_backend_testing::TestingBackend::new(
            i_slint_backend_testing::TestingBackendOptions {
                mock_time: true,
                renderer_name: Some("software".into()),
                ..Default::default()
            },
        )))
        .unwrap();
    }
    if isolated {
        ISOLATED.set(true);
        let mut traces = Results::new();
        for (name, range, height, anchor, flip) in cases {
            let app = make_case(range, height, anchor, flip)?;
            app.window().dispatch_event(WindowEvent::Resized {
                size: LogicalSize::new(720.0, height),
            });
            traces.insert(name.into(), verify_case(&app, &output, name, range));
            app.hide()?;
        }
        write_results(&output, traces, true, 1.0);
        return Ok(());
    }
    slint::spawn_local(async move {
        let mut traces = Results::new();
        for (name, range, height, anchor, flip) in cases {
            let app = make_case(range, height, anchor, flip).unwrap();
            wait_for_window(&app, LogicalSize::new(720.0, height)).await;
            assert_eq!(app.window().scale_factor(), 1.0);
            traces.insert(name.into(), verify_case(&app, &output, name, range));
            app.hide().unwrap();
        }
        write_results(&output, traces, false, 1.0);
        slint::quit_event_loop().unwrap();
    })
    .map_err(|error| error.to_string())?;
    slint::run_event_loop_until_quit()
}
