use crate::{
    CalendarDate, ClockTime, ControlSize, DateCalendar, DateGranularity, DateHourCycle, DateLocale,
    DateOrder, DateValue, DateValueKind, DatesExample, OverlayAnchor,
};
use i_slint_backend_testing::{AccessibleRole, ElementHandle};
use serde_json::{json, Map, Value};
use slint::platform::{Key, PointerEventButton, WindowEvent};
use slint::{ComponentHandle, LogicalPosition, SharedString, Window};
use std::cell::{Cell, RefCell};
use std::fs::{self, File};
use std::path::{Path, PathBuf};
use std::rc::Rc;
use std::time::Duration;

pub mod picker_bounds;
pub mod picker_clock_feedback;
pub mod picker_clock_viewport;
pub mod picker_validation_timing;
pub mod popup_times;

type Results = Map<String, Value>;

thread_local! {
    static ISOLATED: Cell<bool> = const { Cell::new(false) };
}

pub fn run_windowed(
    app: DatesExample,
    output: PathBuf,
    verify: fn(&DatesExample, Option<&Path>, bool),
) -> Result<(), slint::PlatformError> {
    app.show()?;
    slint::Timer::single_shot(Duration::from_millis(120), {
        let weak = app.as_weak();
        move || {
            // Overlay initial focus uses a timer. Run the fixture outside the timer dispatch
            // so settling a directed input event can deliver that timer.
            slint::invoke_from_event_loop(move || {
                verify(&weak.unwrap(), Some(&output), false);
                slint::quit_event_loop().unwrap();
            })
            .unwrap();
        }
    });
    slint::run_event_loop()
}

pub fn verify(app: &DatesExample, output: Option<&Path>, isolated: bool) {
    ISOLATED.set(isolated);
    let event_log = Rc::new(RefCell::new(Vec::<String>::new()));
    let target = Rc::clone(&event_log);
    app.on_trace(move |event| target.borrow_mut().push(event.to_string()));
    let mut results = Map::new();
    let window = app.window();
    // Start the idle matrix with a known pointer position inside the fixture's blank margin.
    // Native window creation may deliver an initial hover beneath the system pointer.
    window.dispatch_event(WindowEvent::PointerMoved {
        position: LogicalPosition::new(698.0, 638.0),
    });
    settle();
    let mut cases = Results::new();
    if let Some(output) = output {
        fs::create_dir_all(output).unwrap();
        for (theme, dark) in [("light", false), ("dark", true)] {
            app.set_dark(dark);
            settle();
            for (id, label) in [
                ("calendar", "One date, February 2024"),
                ("range-calendar", "Date range, February 2024"),
                ("date-field", "Date"),
                ("time-field", "Time"),
                ("date-picker", "Pick a date"),
                ("date-range-picker", "Pick a range"),
            ] {
                let bounds = geometry(&node(app, label));
                let name = format!("{theme}-{id}");
                cases.insert(name.clone(), bounds_json(&bounds));
                capture(window, output, &name, bounds);
            }
        }
        app.set_dark(false);
        settle();
    }

    app.invoke_focus_calendar();
    key(window, Key::RightArrow);
    assert_eq!(app.get_calendar_focus(), date(2024, 2, 29));
    key(window, Key::Return);
    assert_eq!(app.get_calendar_value().date, date(2024, 2, 28));
    assert!(event_log.borrow().is_empty());
    results.insert("unavailable".into(), date_json(app.get_calendar_focus()));
    record(
        app,
        output,
        "light-calendar-focus",
        "One date, February 2024",
    );
    key(window, Key::RightArrow);
    key(window, Key::Return);
    assert_eq!(app.get_calendar_value().date, date(2024, 3, 1));
    results.insert("calendar".into(), date_json(app.get_calendar_value().date));

    // A grabbed pointer released outside the original date leaves the selection unchanged.
    let march_four = geometry(&node(app, "March 2024, 4"));
    let inside = center(march_four);
    pointer(window, inside, true);
    window.dispatch_event(WindowEvent::PointerMoved {
        position: LogicalPosition::new(650.0, 25.0),
    });
    pointer(window, LogicalPosition::new(650.0, 25.0), false);
    assert_eq!(app.get_calendar_value().date, date(2024, 3, 1));
    pointer(window, inside, true);
    pointer(window, inside, false);
    assert_eq!(app.get_calendar_value().date, date(2024, 3, 4));

    app.invoke_focus_range_calendar();
    key(window, Key::Return);
    assert_eq!(app.get_anchor_date(), date(2024, 2, 28));
    key(window, Key::LeftArrow);
    assert_eq!(app.get_preview_date(), date(2024, 2, 26));
    record(
        app,
        output,
        "light-range-calendar-preview",
        "Date range, February 2024",
    );
    key(window, Key::Escape);
    assert_eq!(app.get_anchor_date(), CalendarDate::default());
    assert_eq!(app.get_range_value().start.date, CalendarDate::default());
    results.insert("rangeCanceled".into(), json!(null));
    key(window, Key::RightArrow);
    key(window, Key::RightArrow);
    key(window, Key::Return);
    key(window, Key::LeftArrow);
    key(window, Key::Return);
    let range = app.get_range_value();
    assert_eq!(range.start.date, date(2024, 2, 26));
    assert_eq!(range.end.date, date(2024, 2, 28));
    results.insert(
        "rangeCommitted".into(),
        json!([date_json(range.start.date), date_json(range.end.date)]),
    );

    app.invoke_focus_date_field();
    settle();
    assert!(app.get_field_focused());
    assert_eq!(
        node(app, "Date, Month").accessible_role(),
        Some(AccessibleRole::Spinbox)
    );
    for digit in ["2", "2", "9", "2", "0", "2", "4"] {
        key(window, digit);
    }
    assert_eq!(app.get_field_value().date, date(2024, 2, 29));
    results.insert("dateField".into(), date_json(app.get_field_value().date));
    record(app, output, "light-date-field-edit", "Date");

    app.invoke_focus_time_field();
    settle();
    assert!(app.get_time_focused());
    key(window, Key::RightArrow);
    key(window, Key::UpArrow);
    let time = app.get_time_value();
    assert_eq!(
        time,
        ClockTime {
            valid: true,
            hour: 23,
            minute: 0,
            second: 0
        }
    );
    results.insert("timeField".into(), time_json(time));

    app.invoke_focus_picker_field();
    settle();
    assert!(app.get_picker_field_focused());
    chord(window, Key::Alt, Key::DownArrow);
    assert!(app.get_picker_open());
    if let Some(output) = output {
        capture(
            window,
            output,
            "light-date-picker-open",
            app.get_picker_surface(),
        );
    }
    key(window, Key::Escape);
    assert!(!app.get_picker_open());
    assert!(app.get_picker_field_focused());
    results.insert(
        "pickerEscape".into(),
        json!({"open": false, "focusRestoredToSegment": true}),
    );

    app.invoke_focus_picker_button();
    key(window, Key::Return);
    assert!(app.get_picker_open());
    key(window, Key::LeftArrow);
    key(window, Key::Return);
    assert_eq!(app.get_picker_value().date, date(2024, 2, 27));
    assert!(!app.get_picker_open());
    assert!(event_log.borrow().ends_with(&[
        "date-picker:open".into(),
        "date-picker:changed".into(),
        "date-picker:close".into()
    ]));
    results.insert(
        "pickerCommitted".into(),
        date_json(app.get_picker_value().date),
    );

    app.invoke_focus_range_picker_button();
    key(window, Key::Space);
    assert!(app.get_range_picker_open());
    key(window, Key::Return);
    assert!(app.get_range_picker_open());
    assert_eq!(
        app.get_range_picker_value().start.date,
        CalendarDate::default()
    );
    key(window, Key::LeftArrow);
    if let Some(output) = output {
        capture(
            window,
            output,
            "light-date-range-picker-open",
            app.get_range_picker_surface(),
        );
    }
    key(window, Key::Return);
    assert!(!app.get_range_picker_open());
    let range = app.get_range_picker_value();
    assert_eq!(range.start.date, date(2024, 2, 26));
    assert_eq!(range.end.date, date(2024, 2, 28));
    results.insert(
        "rangePicker".into(),
        json!([date_json(range.start.date), date_json(range.end.date)]),
    );

    let count = event_log.borrow().len();
    app.set_field_value(DateValue {
        date: date(1900, 2, 28),
        ..Default::default()
    });
    app.set_locale(DateLocale {
        order: DateOrder::DayMonthYear,
        first_weekday: 1,
        hour_cycle: DateHourCycle::H24,
        ..Default::default()
    });
    settle();
    assert_eq!(
        node(app, "Date, Day").accessible_value().as_deref(),
        Some("28")
    );
    assert_eq!(
        node(app, "Time, Hour").accessible_value().as_deref(),
        Some("23")
    );
    assert_eq!(
        event_log.borrow().len(),
        count,
        "host assignments stay silent"
    );
    app.set_field_value(DateValue {
        date: date(2024, 2, 29),
        ..Default::default()
    });
    app.set_locale(DateLocale {
        calendar: DateCalendar::Buddhist,
        rtl: true,
        ..app.get_locale()
    });
    settle();
    assert_eq!(
        node(app, "Date, Year").accessible_value().as_deref(),
        Some("2567")
    );
    app.invoke_focus_calendar();
    key(window, Key::RightArrow);
    assert_eq!(app.get_calendar_focus(), date(2024, 3, 3));
    results.insert(
        "locale".into(),
        json!({"buddhistYear": 2567, "firstWeekday": 1, "rtlRight": "2024-03-03", "h24": 23}),
    );

    app.set_read_only(true);
    app.invoke_focus_date_field();
    settle();
    assert!(app.get_field_focused());
    key(window, Key::UpArrow);
    assert_eq!(app.get_field_value().date, date(2024, 2, 29));
    app.set_disabled(true);
    settle();
    assert!(!app.get_field_focused());
    assert_eq!(node(app, "Date, Year").accessible_enabled(), Some(false));
    app.set_disabled(false);
    app.set_read_only(false);
    app.set_invalid(true);
    app.set_field_size(ControlSize::Xl);
    settle();
    assert_eq!(
        node(app, "Date, Day").accessible_description().as_deref(),
        Some("Enter a valid date")
    );
    app.set_invalid(false);
    app.set_field_size(ControlSize::M);
    app.set_locale(DateLocale::default());

    // The host hook supplies the offset. These two civil instants are the Chromium fixture pair.
    app.on_resolve_zone(|value| {
        assert_eq!(value.date, date(2024, 3, 10));
        assert_eq!(value.time.hour, 12);
        DateValue {
            offset_minutes: -240,
            ..value
        }
    });
    app.set_picker_granularity(DateGranularity::Minute);
    app.set_picker_value(DateValue {
        date: date(2024, 3, 9),
        kind: DateValueKind::Zoned,
        calendar: DateCalendar::Gregorian,
        time: ClockTime {
            valid: true,
            hour: 12,
            ..Default::default()
        },
        time_zone: "America/New_York".into(),
        offset_minutes: -300,
    });
    settle();
    app.invoke_focus_picker_button();
    key(window, Key::Return);
    key(window, Key::RightArrow);
    key(window, Key::Return);
    let value = app.get_picker_value();
    assert_eq!(value.date, date(2024, 3, 10));
    assert_eq!(value.offset_minutes, -240);
    assert_eq!(value.time_zone, "America/New_York");
    results.insert(
        "dst".into(),
        json!("2024-03-10T12:00:00-04:00[America/New_York]"),
    );

    app.set_calendar_min(date(1900, 2, 28));
    app.set_calendar_max(date(2000, 2, 29));
    app.set_calendar_focus(date(1900, 2, 28));
    settle();
    app.invoke_focus_calendar();
    key(window, Key::LeftArrow);
    assert_eq!(app.get_calendar_focus(), date(1900, 2, 28));
    key(window, Key::RightArrow);
    assert_eq!(app.get_calendar_focus(), date(1900, 3, 1));
    app.set_calendar_focus(date(1999, 12, 31));
    settle();
    key(window, Key::RightArrow);
    assert_eq!(app.get_calendar_focus(), date(2000, 1, 1));
    app.set_calendar_focus(date(2000, 2, 28));
    settle();
    key(window, Key::RightArrow);
    key(window, Key::RightArrow);
    assert_eq!(app.get_calendar_focus(), date(2000, 2, 29));
    results.insert(
        "calendarBounds".into(),
        json!(["1900-03-01", "2000-01-01", "2000-02-29"]),
    );

    app.invoke_focus_range_calendar();
    key(window, Key::RightArrow);
    key(window, Key::RightArrow);
    key(window, Key::Return);
    assert_eq!(app.get_anchor_date(), date(2024, 2, 28));
    for _ in 0..3 {
        key(window, Key::RightArrow);
    }
    assert_eq!(app.get_preview_date(), date(2024, 2, 28));
    app.set_non_contiguous(true);
    settle();
    assert_eq!(app.get_preview_date(), date(2024, 3, 1));
    key(window, Key::Return);
    assert_eq!(app.get_range_value().end.date, date(2024, 3, 1));
    results.insert(
        "nonContiguousRange".into(),
        json!(["2024-02-28", "2024-03-01"]),
    );
    results.insert(
        "segmentRegression".into(),
        verify_segment_regression(app, &event_log),
    );

    let (logical_width, logical_height) = (window.size().width, window.size().height);
    let evidence = json!({"platform": std::env::consts::OS, "backend": if isolated { "testing-software" } else { "winit-software" },
         "size": [logical_width, logical_height],
        "scale": window.scale_factor(), "cases": cases, "traces": results, "events": *event_log.borrow()});
    if let Some(output) = output {
        fs::write(
            output.join("native.json"),
            serde_json::to_string_pretty(&evidence).unwrap() + "\n",
        )
        .unwrap();
    }
    println!("{}", serde_json::to_string(&evidence).unwrap());
}

fn verify_segment_regression(app: &DatesExample, events: &RefCell<Vec<String>>) -> Value {
    let window = app.window();
    let h24 = DateLocale {
        hour_cycle: DateHourCycle::H24,
        ..Default::default()
    };
    app.set_locale(h24.clone());
    app.set_field_value(DateValue {
        date: date(2024, 1, 15),
        ..Default::default()
    });
    app.set_time_value(ClockTime {
        valid: true,
        hour: 13,
        minute: 30,
        second: 0,
    });
    settle();
    app.invoke_focus_date_field();
    settle();
    key(window, Key::PageUp);
    let month_up = date_json(app.get_field_value().date);
    key(window, Key::PageDown);
    let month_down = date_json(app.get_field_value().date);
    app.invoke_focus_time_field();
    settle();
    key(window, Key::PageUp);
    let hour_up = time_json(app.get_time_value());
    key(window, Key::PageDown);
    let hour_down = time_json(app.get_time_value());

    let count = events.borrow().len();
    app.set_locale(DateLocale::default());
    settle();
    assert_eq!(
        node(app, "Time, Hour").accessible_value().as_deref(),
        Some("1")
    );
    assert_eq!(
        node(app, "Time, AM or PM").accessible_value().as_deref(),
        Some("PM")
    );
    assert_eq!(events.borrow().len(), count);
    app.invoke_focus_time_field();
    settle();
    key(window, Key::UpArrow);
    let h12_up = time_json(app.get_time_value());
    app.set_locale(h24.clone());
    settle();
    assert_eq!(
        node(app, "Time, Hour").accessible_value().as_deref(),
        Some("14")
    );
    app.invoke_focus_time_field();
    settle();
    key(window, Key::DownArrow);
    let h24_down = time_json(app.get_time_value());

    app.set_time_value(ClockTime::default());
    settle();
    let count = events.borrow().len();
    app.set_locale(DateLocale::default());
    settle();
    assert!(!app.get_time_value().valid);
    assert_eq!(
        node(app, "Time, Hour").accessible_value().as_deref(),
        Some("––")
    );
    assert!(
        ElementHandle::find_by_accessible_label(app, "Time, AM or PM")
            .next()
            .is_some()
    );
    app.set_locale(h24);
    settle();
    assert!(!app.get_time_value().valid);
    assert!(
        ElementHandle::find_by_accessible_label(app, "Time, AM or PM")
            .next()
            .is_none()
    );
    assert_eq!(events.borrow().len(), count);

    app.set_date_field_granularity(DateGranularity::Minute);
    app.set_field_value(DateValue {
        date: date(2024, 3, 10),
        kind: DateValueKind::Zoned,
        time: ClockTime {
            valid: true,
            hour: 1,
            minute: 30,
            second: 0,
        },
        time_zone: "America/New_York".into(),
        offset_minutes: -300,
        ..Default::default()
    });
    app.on_resolve_zone(|value| {
        assert_eq!(value.date, date(2024, 3, 10));
        assert_eq!(value.time.hour, 2);
        DateValue {
            time: ClockTime {
                hour: 3,
                ..value.time.clone()
            },
            offset_minutes: -240,
            ..value
        }
    });
    settle();
    app.invoke_focus_date_field();
    settle();
    for _ in 0..3 {
        key(window, Key::RightArrow);
    }
    key(window, Key::UpArrow);
    let value = app.get_field_value();
    assert_eq!(value.time.hour, 3);
    assert_eq!(value.time.minute, 30);
    assert_eq!(value.offset_minutes, -240);
    assert_eq!(value.time_zone, "America/New_York");
    assert_eq!(
        node(app, "Date, Hour").accessible_value().as_deref(),
        Some("03")
    );
    let results = json!({"monthUp": month_up, "monthDown": month_down, "hourUp": hour_up,
        "hourDown": hour_down, "h12Up": h12_up, "h24Down": h24_down,
        "dstGap": "2024-03-10T03:30:00-04:00[America/New_York]", "period": "PM", "zonedHour": "03",
        "emptyStayedEmpty": true});
    assert_eq!(
        results,
        json!({"monthUp":"2024-03-15", "monthDown":"2024-01-15",
        "hourUp":"15:30:00", "hourDown":"13:30:00", "h12Up":"14:30:00", "h24Down":"13:30:00",
        "dstGap":"2024-03-10T03:30:00-04:00[America/New_York]", "period":"PM", "zonedHour":"03",
        "emptyStayedEmpty":true})
    );
    results
}

fn settle() {
    let delay = Duration::from_millis(2);
    for _ in 0..3 {
        if ISOLATED.get() {
            i_slint_backend_testing::mock_elapsed_time(delay);
        } else {
            std::thread::sleep(delay);
            slint::platform::update_timers_and_animations();
        }
    }
}

fn key(window: &Window, key: impl Into<SharedString>) {
    let text = key.into();
    window.dispatch_event(WindowEvent::KeyPressed { text: text.clone() });
    window.dispatch_event(WindowEvent::KeyReleased { text });
    settle();
}

fn chord(window: &Window, modifier: Key, value: Key) {
    window.dispatch_event(WindowEvent::KeyPressed {
        text: modifier.into(),
    });
    key(window, value);
    window.dispatch_event(WindowEvent::KeyReleased {
        text: modifier.into(),
    });
}

fn pointer(window: &Window, position: LogicalPosition, pressed: bool) {
    window.dispatch_event(WindowEvent::PointerMoved { position });
    let button = PointerEventButton::Left;
    window.dispatch_event(if pressed {
        WindowEvent::PointerPressed { position, button }
    } else {
        WindowEvent::PointerReleased { position, button }
    });
    settle();
}

fn node(app: &DatesExample, label: &str) -> ElementHandle {
    ElementHandle::find_by_accessible_label(app, label)
        .next()
        .unwrap_or_else(|| panic!("missing accessible element {label}"))
}

fn date(year: i32, month: i32, day: i32) -> CalendarDate {
    CalendarDate { year, month, day }
}

fn date_json(value: CalendarDate) -> Value {
    json!(format!(
        "{:04}-{:02}-{:02}",
        value.year, value.month, value.day
    ))
}

fn time_json(value: ClockTime) -> Value {
    json!(format!(
        "{:02}:{:02}:{:02}",
        value.hour, value.minute, value.second
    ))
}

fn geometry(node: &ElementHandle) -> OverlayAnchor {
    let position = node.absolute_position();
    let size = node.size();
    OverlayAnchor {
        x: position.x,
        y: position.y,
        width: size.width,
        height: size.height,
    }
}

fn bounds_json(bounds: &OverlayAnchor) -> Value {
    json!({"x": bounds.x, "y": bounds.y, "width": bounds.width, "height": bounds.height})
}

fn center(bounds: OverlayAnchor) -> LogicalPosition {
    LogicalPosition::new(
        bounds.x + bounds.width / 2.0,
        bounds.y + bounds.height / 2.0,
    )
}

fn record(app: &DatesExample, output: Option<&Path>, name: &str, label: &str) {
    if let Some(output) = output {
        capture(app.window(), output, name, geometry(&node(app, label)));
    }
}

fn capture(window: &Window, output: &Path, name: &str, bounds: OverlayAnchor) {
    let pixels = window.take_snapshot().expect("software renderer snapshot");
    let scale = window.scale_factor();
    let x = (bounds.x * scale).max(0.0).round() as usize;
    let y = (bounds.y * scale).max(0.0).round() as usize;
    let width = ((bounds.width * scale).round() as usize).min(pixels.width() as usize - x);
    let height = ((bounds.height * scale).round() as usize).min(pixels.height() as usize - y);
    assert!(width > 0 && height > 0, "missing capture bounds for {name}");
    let mut clipped = Vec::with_capacity(width * height * 4);
    let stride = pixels.width() as usize * 4;
    for line in y..y + height {
        let start = line * stride + 4 * x;
        clipped.extend_from_slice(&pixels.as_bytes()[start..start + 4 * width]);
    }
    let mut png = png::Encoder::new(
        File::create(output.join(format!("native-{name}.png"))).unwrap(),
        width as u32,
        height as u32,
    );
    png.set_color(png::ColorType::Rgba);
    png.write_header()
        .unwrap()
        .write_image_data(&clipped)
        .unwrap();
}
