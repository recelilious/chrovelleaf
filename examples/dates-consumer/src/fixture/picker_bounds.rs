use super::popup_times::{open, pick, popup_piece, timestamp};
use super::{
    capture, chord, date, key, node, settle, DateGranularity, DateHourCycle, DateLocale, DateOrder,
    DateValue, DateValueKind, DatesExample, Key, Results, Value, ISOLATED,
};
use crate::{ClockTime, DateRange};
use serde_json::json;
use slint::{ComponentHandle, ModelRc, SharedString};
use std::{
    cell::{Cell, RefCell},
    fs,
    path::Path,
    rc::Rc,
};

pub(super) fn time(month: i32, day: i32, hour: i32, minute: i32, second: i32) -> DateValue {
    DateValue {
        date: date(2024, month, day),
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

fn zone(mut value: DateValue, name: &str, offset: i32) -> DateValue {
    value.kind = DateValueKind::Zoned;
    value.time_zone = name.into();
    value.offset_minutes = offset;
    value
}

pub(super) fn shown(value: &DateValue) -> Value {
    if value.date.year == 0 {
        return Value::Null;
    }
    let civil = timestamp(value);
    if value.kind != DateValueKind::Zoned {
        return json!(civil);
    }
    let offset = value.offset_minutes.abs();
    let sign = if value.offset_minutes < 0 { '-' } else { '+' };
    json!(format!(
        "{civil}{sign}{:02}:{:02}[{}]",
        offset / 60,
        offset % 60,
        value.time_zone
    ))
}

struct Fixture<'a> {
    app: &'a DatesExample,
    output: Option<&'a Path>,
    events: Rc<RefCell<Vec<String>>>,
}

impl Fixture<'_> {
    fn reset(&self, precision: DateGranularity, min: DateValue, max: DateValue) {
        let app = self.app;
        app.set_picker_open(false);
        app.set_range_picker_open(false);
        app.set_picker_granularity(precision);
        app.set_range_picker_granularity(precision);
        app.set_picker_min_date(Default::default());
        app.set_picker_max_date(Default::default());
        app.set_picker_min_value(min);
        app.set_picker_max_value(max);
        app.set_picker_placeholder(Default::default());
        app.set_range_picker_placeholder(Default::default());
        app.set_picker_value(Default::default());
        app.set_range_picker_value(Default::default());
        settle();
        self.events.borrow_mut().clear();
    }

    fn send(&self, text: impl Into<SharedString>) {
        key(self.app.window(), text);
    }

    fn select_segment(&self, range: bool, popup: bool, label: &str) {
        let app = self.app;
        let element = if popup {
            let surface = if range {
                app.get_range_picker_surface()
            } else {
                app.get_picker_surface()
            };
            popup_piece(app, &surface, label)
        } else {
            node(app, label)
        };
        pick(app, &element);
    }

    fn step(&self, range: bool, popup: bool, label: &str, direction: Key) {
        self.select_segment(range, popup, label);
        self.send(direction);
    }

    fn snap(&self, range: bool) -> Value {
        let app = self.app;
        let open = if range {
            app.get_range_picker_open()
        } else {
            app.get_picker_open()
        };
        let anchor = if range {
            app.get_range_picker_invalid()
        } else {
            app.get_picker_invalid()
        };
        let clocks = if !open {
            Vec::new()
        } else if range {
            vec![
                app.get_range_start_time_invalid(),
                app.get_range_end_time_invalid(),
            ]
        } else {
            vec![app.get_picker_time_invalid()]
        };
        let value = if range {
            let range = app.get_range_picker_value();
            json!([shown(&range.start), shown(&range.end)])
        } else {
            shown(&app.get_picker_value())
        };
        let recorded = self.events.borrow();
        let events: Vec<_> = recorded
            .iter()
            .map(|event| match event.split_once(':') {
                Some((_, "changed")) => "value",
                Some((_, suffix)) => suffix,
                _ => panic!("unexpected trace {event}"),
            })
            .collect();
        json!({"open": open, "anchorInvalid": anchor, "clocks": clocks, "value": value, "events": events})
    }

    fn const_bounds(&self, precision: DateGranularity) {
        self.reset(precision, time(2, 28, 9, 30, 20), time(2, 28, 17, 45, 40));
    }

    fn day_enabled(&self, month: &str, day: i32) -> bool {
        let calendar = node(self.app, &format!("Pick a date, {month} 2024"));
        calendar
            .query_descendants()
            .match_accessible_label(format!("{month} 2024, {day}"))
            .find_first()
            .expect("date cell in the picker calendar")
            .accessible_enabled()
            .unwrap()
    }

    fn single(&self) -> Value {
        let app = self.app;
        self.const_bounds(DateGranularity::Second);
        app.set_picker_value(time(2, 28, 9, 30, 19));
        settle();
        let below = self.snap(false);
        let surface = open(app, false);
        let available = [27, 28, 29].map(|day| self.day_enabled("February", day));
        assert_eq!(available, [false, true, false]);
        let mut open_below = self.snap(false);
        open_below["available"] = json!(available);
        if let Some(output) = self.output {
            capture(app.window(), output, "bounds-invalid", surface);
        }
        self.step(false, true, "Time, Second", Key::UpArrow);
        let equals_min = self.snap(false);
        self.send(Key::UpArrow);
        let above_min = self.snap(false);
        let count = self.events.borrow().len();
        app.set_picker_value(time(2, 28, 17, 45, 39));
        settle();
        let host_upper = self.snap(false);
        assert_eq!(self.events.borrow().len(), count);
        self.send(Key::UpArrow);
        let equals_max = self.snap(false);
        self.send(Key::UpArrow);
        let above_max = self.snap(false);
        self.send(Key::Escape);
        let closed = self.snap(false);
        self.step(false, false, "Pick a date, Second", Key::DownArrow);
        assert_eq!(app.get_picker_value(), time(2, 28, 17, 45, 40));
        json!({"below": below, "openBelow": open_below, "equalsMin": equals_min,
            "aboveMin": above_min, "hostUpper": host_upper, "equalsMax": equals_max,
            "aboveMax": above_max, "closed": closed, "repaired": self.snap(false)})
    }

    fn precision(&self, precision: DateGranularity, first: DateValue, name: &str) -> Value {
        let app = self.app;
        self.const_bounds(precision);
        app.set_picker_value(first);
        settle();
        self.step(false, false, &format!("Pick a date, {name}"), Key::UpArrow);
        let hidden = self.snap(false);
        chord(app.window(), Key::Alt, Key::DownArrow);
        let opened = self.snap(false);
        self.step(false, true, &format!("Time, {name}"), Key::UpArrow);
        let inside = self.snap(false);
        self.send(Key::Escape);
        let restored = self.snap(false);
        assert!(app.get_picker_field_focused());
        self.send(Key::DownArrow);
        assert_eq!(app.get_picker_value(), time(2, 28, 9, 30, 19));
        json!({"hiddenBelow": hidden, "opened": opened, "inside": inside, "restored": restored})
    }

    fn range(&self) -> Value {
        let app = self.app;
        self.const_bounds(DateGranularity::Second);
        app.set_range_picker_value(DateRange {
            start: time(2, 28, 9, 30, 20),
            end: time(2, 28, 17, 45, 40),
        });
        settle();
        open(app, true);
        self.step(true, true, "Start time, Second", Key::DownArrow);
        let start_below = self.snap(true);
        self.step(true, true, "End time, Second", Key::UpArrow);
        let both_outside = self.snap(true);
        self.step(true, true, "Start time, Second", Key::UpArrow);
        let end_above = self.snap(true);
        app.set_range_picker_value(DateRange {
            start: time(2, 28, 12, 0, 0),
            end: time(2, 28, 12, 0, 1),
        });
        settle();
        self.step(true, true, "End time, Second", Key::DownArrow);
        let equal = self.snap(true);
        self.step(true, true, "Start time, Second", Key::UpArrow);
        let reversed = self.snap(true);
        self.send(Key::Escape);
        json!({"startBelow": start_below, "bothOutside": both_outside, "endAbove": end_above,
            "equal": equal, "reversed": reversed})
    }

    fn overnight(&self) -> Value {
        let app = self.app;
        self.reset(
            DateGranularity::Minute,
            time(2, 28, 22, 30, 0),
            time(2, 29, 2, 15, 0),
        );
        app.set_picker_value(time(2, 28, 23, 5, 0));
        settle();
        open(app, false);
        let before = self.snap(false);
        self.send(Key::RightArrow);
        self.send(Key::Return);
        let after = self.snap(false);
        assert_eq!(after["events"], json!(["open", "value", "close"]));
        self.send(Key::Return);
        assert!(
            app.get_picker_open(),
            "Calendar selection restores the trigger"
        );
        let wrong_night = self.snap(false);
        app.set_picker_value(time(2, 29, 1, 0, 0));
        settle();
        let correct_night = self.snap(false);
        self.send(Key::Escape);
        json!({"before": before, "after": after, "wrongNight": wrong_night, "correctNight": correct_night})
    }

    fn host_bounds(&self) -> Value {
        let app = self.app;
        self.const_bounds(DateGranularity::Minute);
        app.set_picker_value(time(2, 28, 12, 0, 0));
        settle();
        open(app, false);
        let initial = self.snap(false);
        app.set_picker_max_value(time(2, 28, 11, 59, 59));
        settle();
        let tightened = self.snap(false);
        app.set_picker_max_value(time(2, 28, 12, 0, 0));
        settle();
        let inclusive = self.snap(false);
        assert_eq!(initial["events"], inclusive["events"]);
        self.send(Key::Escape);
        json!({"initial": initial, "tightened": tightened, "inclusive": inclusive})
    }

    fn pending(&self) -> Value {
        let app = self.app;
        self.const_bounds(DateGranularity::Minute);
        app.set_picker_placeholder(time(2, 28, 8, 20, 19));
        settle();
        open(app, false);
        let empty = self.snap(false);
        self.select_segment(false, true, "Time, Hour");
        for digit in ["0", "9", "2", "0"] {
            self.send(digit);
        }
        let pending = self.snap(false);
        self.send(Key::Escape);
        open(app, false);
        let reopened = self.snap(false);
        self.send(Key::Return);
        let committed = self.snap(false);
        assert_eq!(
            committed["events"],
            json!(["open", "close", "open", "value", "close"])
        );
        json!({"empty": empty, "pending": pending, "reopened": reopened, "committed": committed})
    }

    fn zoned(&self) -> (Value, Value) {
        let app = self.app;
        let resolver = Rc::new(Cell::new(0));
        let calls = resolver.clone();
        app.on_resolve_zone(move |mut value| {
            calls.set(calls.get() + 1);
            if value.date.day == 10 && value.time.hour == 2 {
                value.time.hour = 3;
                value.offset_minutes = -240;
            }
            value
        });
        self.reset(
            DateGranularity::Minute,
            zone(time(3, 10, 7, 0, 0), "UTC", 0),
            zone(time(3, 10, 9, 0, 0), "UTC", 0),
        );
        app.set_picker_value(zone(time(3, 10, 1, 0, 0), "America/New_York", -300));
        settle();
        open(app, false);
        let before = self.snap(false);
        self.step(false, true, "Time, Hour", Key::UpArrow);
        let resolved = self.snap(false);
        assert_eq!(resolver.get(), 1);
        self.send(Key::Escape);

        self.reset(
            DateGranularity::Minute,
            zone(time(3, 10, 0, 30, 0), "UTC", 0),
            DateValue::default(),
        );
        app.set_picker_value(zone(time(3, 9, 19, 30, 0), "America/New_York", -300));
        settle();
        open(app, false);
        let equal = self.snap(false);
        assert!(!self.day_enabled("March", 9));
        assert!(self.day_enabled("March", 10));
        self.step(false, true, "Time, Minute", Key::DownArrow);
        let earlier = self.snap(false);
        self.send(Key::Escape);
        (
            json!({"before": before, "resolved": resolved}),
            json!({"equal": equal, "earlier": earlier}),
        )
    }

    fn date_only(&self) -> Value {
        let app = self.app;
        self.reset(
            DateGranularity::Minute,
            DateValue::default(),
            DateValue::default(),
        );
        app.set_picker_max_date(date(2024, 2, 28));
        app.set_picker_value(time(2, 28, 10, 0, 0));
        settle();
        open(app, false);
        let legacy = self.snap(false);
        assert_eq!(legacy["anchorInvalid"], false);
        app.set_picker_max_value(DateValue {
            date: date(2024, 2, 27),
            ..Default::default()
        });
        settle();
        assert!(
            app.get_picker_invalid(),
            "new bound wins over the legacy fallback"
        );
        app.set_picker_max_value(DateValue {
            date: date(2024, 2, 28),
            ..Default::default()
        });
        settle();
        let explicit = self.snap(false);
        app.set_picker_max_value(DateValue {
            date: date(2024, 2, 30),
            ..Default::default()
        });
        settle();
        assert!(
            !app.get_picker_invalid(),
            "malformed ISO date restores the legacy fallback"
        );
        self.send(Key::Escape);
        json!({"open": explicit, "legacy": legacy})
    }
}

pub fn verify(app: &DatesExample, output: Option<&Path>, isolated: bool) {
    ISOLATED.set(isolated);
    app.set_picker_validation_mode(crate::DatePickerValidationMode::Aria);
    if let Some(output) = output {
        fs::create_dir_all(output).unwrap();
    }
    let events = Rc::new(RefCell::new(Vec::new()));
    let event_log = events.clone();
    app.on_trace(move |event| event_log.borrow_mut().push(event.to_string()));
    app.set_picker_months(1);
    app.set_picker_hide_zone(true);
    app.set_standalone_time_label("Standalone clock".into());
    app.set_unavailable(ModelRc::default());
    app.set_locale(DateLocale {
        order: DateOrder::DayMonthYear,
        hour_cycle: DateHourCycle::H24,
        first_weekday: 1,
        ..Default::default()
    });
    let fixture = Fixture {
        app,
        output,
        events,
    };
    let mut traces = Results::new();
    traces.insert("single-boundaries".into(), fixture.single());
    traces.insert(
        "hour".into(),
        fixture.precision(DateGranularity::Hour, time(2, 28, 8, 30, 19), "Hour"),
    );
    traces.insert(
        "minute".into(),
        fixture.precision(DateGranularity::Minute, time(2, 28, 9, 29, 19), "Minute"),
    );
    traces.insert("range-boundaries".into(), fixture.range());
    traces.insert("overnight".into(), fixture.overnight());
    fixture.reset(
        DateGranularity::Minute,
        time(2, 28, 22, 30, 0),
        time(3, 1, 2, 15, 0),
    );
    app.set_picker_value(time(2, 29, 10, 0, 0));
    settle();
    open(app, false);
    traces.insert("interior-day".into(), json!({"open": fixture.snap(false)}));
    fixture.send(Key::Escape);
    traces.insert("host-bounds".into(), fixture.host_bounds());
    traces.insert("pending".into(), fixture.pending());
    let (zoned, cross) = fixture.zoned();
    traces.insert("zoned".into(), zoned);
    traces.insert("zoned-cross-day".into(), cross);
    traces.insert("date-maximum".into(), fixture.date_only());
    let report = json!({"platform": std::env::consts::OS, "scale": app.window().scale_factor(),
        "backend": if isolated { "testing-software" } else { "winit-software" },
        "traces": traces});
    if let Some(output) = output {
        fs::write(
            output.join("picker-bounds.json"),
            serde_json::to_vec_pretty(&report).unwrap(),
        )
        .unwrap();
    }
    println!("{}", report);
}
