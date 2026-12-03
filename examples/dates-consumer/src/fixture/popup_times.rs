use super::{
    bounds_json, capture, center, chord, date, geometry, key, node, pointer, settle,
    DateGranularity, DateHourCycle, DateLocale, DateValue, DateValueKind, DatesExample,
    ElementHandle, Key, OverlayAnchor, Results, Value, ISOLATED,
};
use crate::{ClockTime, DateOrder, DateRange};
use serde_json::json;
use slint::{ComponentHandle, ModelRc, SharedString, VecModel};
use std::{
    cell::{Cell, RefCell},
    fs,
    path::Path,
    rc::Rc,
};

const START: (i32, i32, i32, i32) = (27, 13, 25, 37);
const END: (i32, i32, i32, i32) = (28, 16, 45, 52);
const PRECISIONS: [(DateGranularity, &str); 4] = [
    (DateGranularity::Day, "day"),
    (DateGranularity::Hour, "hour"),
    (DateGranularity::Minute, "minute"),
    (DateGranularity::Second, "second"),
];

fn timed((day, hour, minute, second): (i32, i32, i32, i32)) -> DateValue {
    DateValue {
        date: date(2024, 2, day),
        time: ClockTime {
            valid: true,
            hour,
            minute,
            second,
        },
        kind: DateValueKind::DateTime,
        ..Default::default()
    }
}

pub(super) fn timestamp(value: &DateValue) -> String {
    let date = &value.date;
    let time = &value.time;
    format!(
        "{:04}-{:02}-{:02}T{:02}:{:02}:{:02}",
        date.year, date.month, date.day, time.hour, time.minute, time.second
    )
}

fn times_in(surface: &OverlayAnchor, bounds: &OverlayAnchor) -> bool {
    bounds.width > 0.0
        && bounds.height > 0.0
        && bounds.x >= surface.x
        && bounds.y >= surface.y
        && bounds.x < surface.x + surface.width
        && bounds.y < surface.y + surface.height
}

fn popup_node(app: &DatesExample, surface: &OverlayAnchor, name: &str) -> Option<ElementHandle> {
    ElementHandle::find_by_accessible_label(app, name)
        .find(|element| times_in(surface, &geometry(element)))
}

pub(super) fn popup_piece(
    app: &DatesExample,
    surface: &OverlayAnchor,
    name: &str,
) -> ElementHandle {
    popup_node(app, surface, name).unwrap_or_else(|| panic!("missing popup segment {name}"))
}

pub(super) fn pick(app: &DatesExample, element: &ElementHandle) {
    let at = center(geometry(element));
    pointer(app.window(), at, true);
    pointer(app.window(), at, false);
}

fn read_field(app: &DatesExample, surface: &OverlayAnchor, label: &str) -> Vec<String> {
    ["Hour", "Minute", "Second", "AM or PM"]
        .iter()
        .filter_map(|part| popup_node(app, surface, &format!("{label}, {part}")))
        .map(|element| element.accessible_value().unwrap().to_string())
        .collect()
}

fn read_inline_hour(app: &DatesExample, field: &str) -> String {
    node(app, &format!("{field}, Hour"))
        .accessible_value()
        .unwrap()
        .to_string()
}

pub(super) fn open(app: &DatesExample, range: bool) -> OverlayAnchor {
    if range {
        app.invoke_focus_range_picker_button();
    } else {
        app.invoke_focus_picker_button();
    }
    key(app.window(), Key::Return);
    if range {
        assert!(app.get_range_picker_open());
        app.get_range_picker_surface()
    } else {
        assert!(app.get_picker_open());
        app.get_picker_surface()
    }
}

fn values(app: &DatesExample, range: bool) -> Value {
    if range {
        let pair = app.get_range_picker_value();
        json!([timestamp(&pair.start), timestamp(&pair.end)])
    } else {
        json!(timestamp(&app.get_picker_value()))
    }
}

fn filled(app: &DatesExample, range: bool) {
    app.set_picker_value(timed(START));
    if range {
        app.set_range_picker_value(DateRange {
            start: timed(START),
            end: timed(END),
        });
    }
    settle();
}

fn verify_filled(
    app: &DatesExample,
    output: Option<&Path>,
    results: &mut Results,
    events: &RefCell<Vec<String>>,
    range: bool,
) {
    let window = app.window();
    let name = if range { "range" } else { "single" };
    let first = if range { "Start time" } else { "Time" };
    let inline = if range {
        "Pick a range, Start date"
    } else {
        "Pick a date"
    };
    let changed = if range {
        "date-range-picker:changed"
    } else {
        "date-picker:changed"
    };
    for (precision, variant) in PRECISIONS {
        if range {
            app.set_range_picker_granularity(precision);
        } else {
            app.set_picker_granularity(precision);
        }
        filled(app, range);
        events.borrow_mut().clear();
        let surface = open(app, range);
        let initial = read_field(app, &surface, first);
        let end = if range {
            read_field(app, &surface, "End time")
        } else {
            Vec::new()
        };
        let mut popup_values = initial.clone();
        popup_values.extend(end);
        let count = match precision {
            DateGranularity::Day => 0,
            DateGranularity::Hour => 2,
            DateGranularity::Minute => 3,
            DateGranularity::Second => 4,
        };
        assert_eq!(initial.len(), count, "{name} {variant}");
        assert_eq!(popup_values.len(), count * if range { 2 } else { 1 });
        let mut trace = json!({"popup": popup_values, "surface": bounds_json(&surface)});
        if precision == DateGranularity::Day {
            key(window, Key::Escape);
            results.insert(format!("{name}-{variant}"), trace);
            continue;
        }
        if precision == DateGranularity::Second {
            let start = geometry(&popup_piece(app, &surface, first));
            trace["field"] = bounds_json(&start);
            if range {
                let end = geometry(&popup_piece(app, &surface, "End time"));
                assert!((end.x - start.x - start.width - 16.0).abs() < 1.0);
                assert_eq!(start.y, end.y);
                trace["endField"] = bounds_json(&end);
            }
            if let Some(output) = output {
                capture(
                    window,
                    output,
                    &format!("popup-{name}-second"),
                    surface.clone(),
                );
            }
        }

        // Tab from the initial calendar grid into the first clock, then increment it.
        key(window, Key::Tab);
        key(window, Key::UpArrow);
        let edit = if range {
            app.get_range_picker_value().start
        } else {
            app.get_picker_value()
        };
        assert_eq!(timestamp(&edit), "2024-02-27T14:25:37");
        assert_eq!(read_inline_hour(app, inline), "2");
        trace["startEdit"] = values(app, range);
        if range {
            assert_eq!(app.get_range_picker_value().end, timed(END));
            for _ in 0..count {
                key(window, Key::Tab);
            }
            key(window, Key::DownArrow);
            assert_eq!(
                timestamp(&app.get_range_picker_value().end),
                "2024-02-28T15:45:52"
            );
            trace["endEdit"] = values(app, true);
        }
        assert_eq!(
            events
                .borrow()
                .iter()
                .filter(|event| event.as_str() == changed)
                .count(),
            if range { 2 } else { 1 }
        );
        assert!(if range {
            app.get_range_picker_open()
        } else {
            app.get_picker_open()
        });

        key(window, Key::Escape);
        // Enter reopens only if Escape has restored the original trigger.
        key(window, Key::Return);
        assert!(if range {
            app.get_range_picker_open()
        } else {
            app.get_picker_open()
        });
        trace["buttonRestored"] = true.into();
        key(window, Key::Escape);
        pick(app, &node(app, &format!("{inline}, Hour")));
        key(window, Key::UpArrow);
        chord(window, Key::Alt, Key::DownArrow);
        assert!(if range {
            app.get_range_picker_open()
        } else {
            app.get_picker_open()
        });
        let surface = if range {
            app.get_range_picker_surface()
        } else {
            app.get_picker_surface()
        };
        assert_eq!(read_field(app, &surface, first)[0], "3");
        trace["anchorEdit"] = values(app, range);

        let before = events.borrow().len();
        if range {
            app.set_range_picker_value(DateRange {
                start: timed((27, 17, 25, 37)),
                end: timed(END),
            });
        } else {
            app.set_picker_value(timed((27, 17, 25, 37)));
        }
        settle();
        assert_eq!(read_field(app, &surface, first)[0], "5");
        assert_eq!(events.borrow().len(), before);
        trace["hostHour"] = "5".into();
        key(window, Key::Escape);
        assert!(if range {
            app.get_range_picker_field_focused()
        } else {
            app.get_picker_field_focused()
        });
        key(window, Key::UpArrow);
        assert_eq!(read_inline_hour(app, inline), "6");
        trace["segmentRestored"] = true.into();
        trace["events"] = json!(*events.borrow());
        results.insert(format!("{name}-{variant}"), trace);
    }
}

fn verify_blank(app: &DatesExample, range: bool) -> Value {
    let window = app.window();
    let first = if range { "Start time" } else { "Time" };
    let placeholder = timed((28, 8, 20, 35));
    let blank = || {
        if range {
            app.set_range_picker_value(DateRange::default());
        } else {
            app.set_picker_value(DateValue::default());
        }
        settle();
    };
    if range {
        app.set_range_picker_granularity(DateGranularity::Minute);
        app.set_range_picker_placeholder(DateRange {
            start: placeholder.clone(),
            ..Default::default()
        });
    } else {
        app.set_picker_granularity(DateGranularity::Minute);
        app.set_picker_placeholder(placeholder.clone());
    }
    blank();
    let surface = open(app, range);
    pick(app, &popup_piece(app, &surface, &format!("{first}, Hour")));
    for digit in ["0", "9", "3", "8"] {
        key(window, digit);
    }
    assert_eq!(&read_field(app, &surface, first)[..2], &["09", "38"]);
    assert_eq!(
        if range {
            app.get_range_picker_value().start.date.year
        } else {
            app.get_picker_value().date.year
        },
        0
    );
    key(window, Key::Escape);
    let reopened = open(app, range);
    assert_eq!(&read_field(app, &reopened, first)[..2], &["09", "38"]);
    key(window, Key::Return);
    if range {
        key(window, Key::Return);
    }
    let committed = values(app, range);
    assert_eq!(
        committed,
        if range {
            json!(["2024-02-28T09:38:35", "2024-02-29T00:00:00"])
        } else {
            json!("2024-02-28T09:38:35")
        }
    );

    blank();
    if range {
        app.set_range_picker_placeholder(DateRange {
            start: placeholder.clone(),
            end: placeholder,
        });
    }
    app.set_keep_picker_open(true);
    let surface = open(app, range);
    key(window, Key::Return);
    if range {
        key(window, Key::Return);
    }
    assert_eq!(
        if range {
            app.get_range_picker_value().start.date.year
        } else {
            app.get_picker_value().date.year
        },
        0
    );
    for field in if range {
        vec![first, "End time"]
    } else {
        vec![first]
    } {
        pick(app, &popup_piece(app, &surface, &format!("{field}, Hour")));
        for digit in ["1", "0", "4", "1"] {
            key(window, digit);
        }
    }
    let date_first = values(app, range);
    assert_eq!(
        date_first,
        if range {
            json!(["2024-02-28T10:41:35", "2024-02-29T10:41:35"])
        } else {
            json!("2024-02-28T10:41:35")
        }
    );
    key(window, Key::Escape);
    app.set_keep_picker_open(false);
    json!({"timeFirst": committed, "dateFirst": date_first, "reopened": ["09", "38"]})
}

fn verify_reverse(app: &DatesExample) -> Value {
    let window = app.window();
    app.set_picker_granularity(DateGranularity::Minute);
    app.set_range_picker_granularity(DateGranularity::Minute);
    filled(app, true);
    open(app, false);
    key(window, Key::Tab);
    chord(window, Key::Shift, Key::Tab);
    key(window, Key::RightArrow);
    key(window, Key::Return);
    assert!(!app.get_picker_open());
    assert_eq!(timestamp(&app.get_picker_value()), "2024-02-28T13:25:37");

    open(app, true);
    for _ in 0..3 {
        chord(window, Key::Shift, Key::Tab);
    }
    key(window, Key::UpArrow);
    assert!(app.get_range_picker_open());
    assert_eq!(
        timestamp(&app.get_range_picker_value().end),
        "2024-02-28T04:45:52"
    );
    let range = values(app, true);
    key(window, Key::Escape);
    json!({"grid": values(app, false), "endPeriod": range})
}

fn verify_calendar_departure(app: &DatesExample, events: &RefCell<Vec<String>>) -> Value {
    let window = app.window();
    let mut results = Results::new();
    for keep_open in [false, true] {
        app.set_keep_picker_open(keep_open);
        filled(app, true);
        events.borrow_mut().clear();
        let surface = open(app, true);
        key(window, Key::RightArrow);
        key(window, Key::Return);
        assert_eq!(
            values(app, true),
            json!(["2024-02-27T13:25:37", "2024-02-28T16:45:52"])
        );
        if keep_open {
            pick(app, &popup_piece(app, &surface, "Start time, Hour"));
        } else {
            key(window, Key::Tab);
        }
        assert_eq!(
            values(app, true),
            json!(["2024-02-28T13:25:37", "2024-02-29T16:45:52"])
        );
        assert_eq!(app.get_range_picker_open(), keep_open);
        let trace = if keep_open { "pointer" } else { "tab" };
        results.insert(
            trace.into(),
            json!({"value": values(app, true), "open": keep_open,
            "events": *events.borrow()}),
        );
        if keep_open {
            key(window, Key::Escape);
        }
    }
    app.set_keep_picker_open(false);
    results.into()
}

fn verify_partial_range(app: &DatesExample) -> Value {
    let window = app.window();
    app.set_range_picker_value(DateRange {
        start: timed(START),
        end: DateValue {
            date: date(2024, 2, 28),
            ..Default::default()
        },
    });
    settle();
    let surface = open(app, true);
    pick(app, &popup_piece(app, &surface, "Start time, Hour"));
    key(window, Key::UpArrow);
    assert_eq!(
        timestamp(&app.get_range_picker_value().start),
        "2024-02-27T13:25:37"
    );
    assert_eq!(read_field(app, &surface, "Start time")[0], "14");
    pick(app, &popup_piece(app, &surface, "End time, Hour"));
    for digit in ["1", "1", "4", "2"] {
        key(window, digit);
    }
    let combined = values(app, true);
    assert_eq!(
        combined,
        json!(["2024-02-27T14:25:37", "2024-02-28T11:42:35"])
    );
    key(window, Key::Escape);
    combined
}

pub fn verify(app: &DatesExample, output: Option<&Path>, isolated: bool) {
    ISOLATED.set(isolated);
    if let Some(output) = output {
        fs::create_dir_all(output).unwrap();
    }
    let event_log = Rc::new(RefCell::new(Vec::<String>::new()));
    let recorder = event_log.clone();
    app.on_trace(move |event| recorder.borrow_mut().push(event.to_string()));
    app.set_picker_months(1);
    app.set_standalone_time_label("Standalone clock".into());
    app.set_unavailable(ModelRc::default());
    let mut results = Results::new();
    verify_filled(app, output, &mut results, &event_log, false);
    verify_filled(app, output, &mut results, &event_log, true);
    results.insert("keyboard-reverse".into(), verify_reverse(app));
    results.insert(
        "range-preview-departure".into(),
        verify_calendar_departure(app, &event_log),
    );

    let h24 = DateLocale {
        order: DateOrder::DayMonthYear,
        hour_cycle: DateHourCycle::H24,
        first_weekday: 1,
        ..Default::default()
    };
    app.set_locale(h24.clone());
    results.insert("single-blank".into(), verify_blank(app, false));
    results.insert("range-blank".into(), verify_blank(app, true));
    results.insert("native-partial-range".into(), verify_partial_range(app));

    let window = app.window();
    app.set_locale(DateLocale {
        order: DateOrder::DayMonthYear,
        first_weekday: 6,
        rtl: true,
        am: "ص".into(),
        pm: "م".into(),
        digit_characters: ModelRc::new(VecModel::from(
            "٠١٢٣٤٥٦٧٨٩"
                .chars()
                .map(|digit| SharedString::from(digit.to_string()))
                .collect::<Vec<_>>(),
        )),
        ..Default::default()
    });
    app.set_range_picker_granularity(DateGranularity::Second);
    filled(app, true);
    let surface = open(app, true);
    let start = geometry(&popup_piece(app, &surface, "Start time"));
    let end = geometry(&popup_piece(app, &surface, "End time"));
    assert!(start.x > end.x);
    let fields = [
        read_field(app, &surface, "Start time"),
        read_field(app, &surface, "End time"),
    ];
    assert_eq!(fields[0], ["١", "٢٥", "٣٧", "م"]);
    assert_eq!(fields[1], ["٤", "٤٥", "٥٢", "م"]);
    results.insert(
        "localized".into(),
        json!({"popup": fields.concat(), "rtl": true}),
    );
    key(window, Key::Escape);

    app.set_locale(h24);
    app.set_read_only(true);
    settle();
    app.invoke_focus_picker_field();
    chord(window, Key::Alt, Key::DownArrow);
    assert!(!app.get_picker_open());
    app.set_picker_open(true);
    settle();
    let before = app.get_picker_value();
    let surface = app.get_picker_surface();
    pick(app, &popup_piece(app, &surface, "Time, Hour"));
    key(window, Key::UpArrow);
    assert_eq!(app.get_picker_value(), before);
    app.set_disabled(true);
    settle();
    assert!(!app.get_picker_open());
    app.invoke_focus_range_picker_button();
    key(window, Key::Return);
    assert!(!app.get_range_picker_open());
    results.insert(
        "locked".into(),
        json!({"readOnlyNoChange": true, "disabledClosed": true}),
    );

    app.set_disabled(false);
    app.set_read_only(false);
    settle();
    let calls = Rc::new(Cell::new(0));
    let resolver_calls = calls.clone();
    app.on_resolve_zone(move |mut value| {
        resolver_calls.set(resolver_calls.get() + 1);
        if value.time.hour == 2 {
            value.time.hour = 3;
            value.offset_minutes = -240;
        }
        value
    });
    app.set_picker_value(DateValue {
        date: date(2024, 3, 10),
        kind: DateValueKind::Zoned,
        time_zone: "America/New_York".into(),
        offset_minutes: -300,
        ..timed((10, 1, 30, 0))
    });
    let surface = open(app, false);
    key(window, Key::Tab);
    key(window, Key::UpArrow);
    let resolved = app.get_picker_value();
    assert_eq!(timestamp(&resolved), "2024-03-10T03:30:00");
    assert_eq!(resolved.offset_minutes, -240);
    assert_eq!(read_field(app, &surface, "Time")[0], "03");
    assert_eq!(calls.get(), 1);
    results.insert(
        "zoned".into(),
        json!({"resolved": timestamp(&resolved), "offset": resolved.offset_minutes}),
    );
    key(window, Key::Escape);

    let report = json!({"platform": std::env::consts::OS, "scale": window.scale_factor(),
        "backend": if isolated { "testing-software" } else { "winit-software" }, "traces": results});
    if let Some(output) = output {
        fs::write(
            output.join("popup-times.json"),
            serde_json::to_vec_pretty(&report).unwrap(),
        )
        .unwrap();
    }
    println!("{}", report);
}
