use super::picker_bounds::time;
use super::popup_times::timestamp;
use super::{bounds_json, capture, center, geometry, key, pointer, settle, ElementHandle, Key};
use crate::{
    DateCalendar, DateGranularity, DateHourCycle, DateLocale, DateOrder, DatePickerValidationMode,
    DateRange, DateValueKind, OverlayAnchor, PickerViewportExample,
};
use chrovelleaf::date_locale::{
    Calendar, ClockBound, ClockPrecision, ClockValidationFormatter, ClockValidationOptions,
    DateOrder as LocaleOrder, HourCycle, LocaleProfile, WallTime,
};
use serde_json::{json, Value};
use slint::platform::WindowEvent;
use slint::{ComponentHandle, LogicalPosition, ModelRc, SharedString, Timer, TimerMode, VecModel};
use std::{
    fs,
    path::PathBuf,
    sync::{Arc, Mutex},
    time::Duration,
};

fn clock_label(app: &PickerViewportExample, start: bool) -> SharedString {
    if !app.get_range() {
        app.get_clock_label()
    } else if start {
        app.get_start_clock_label()
    } else {
        app.get_end_clock_label()
    }
}

fn group(app: &PickerViewportExample, start: bool) -> ElementHandle {
    let name = clock_label(app, start);
    let group = ElementHandle::find_by_accessible_label(app, name.as_str())
        .next()
        .unwrap_or_else(|| panic!("missing clock {name}"));
    group
}

fn part(app: &PickerViewportExample, start: bool) -> ElementHandle {
    let name = format!("{}, Second", clock_label(app, start));
    let part = ElementHandle::find_by_accessible_label(app, &name)
        .next()
        .unwrap_or_else(|| panic!("missing segment {name}"));
    part
}

fn extent(group: &ElementHandle, id: &str) -> OverlayAnchor {
    geometry(
        &group
            .query_descendants()
            .match_id(id)
            .find_first()
            .unwrap_or_else(|| panic!("missing {id}")),
    )
}

fn clock_state(app: &PickerViewportExample) -> Vec<Value> {
    if !app.get_open() {
        return Vec::new();
    }
    let image = app
        .window()
        .take_snapshot()
        .expect("software renderer snapshot");
    let panel = app.get_surface();
    let mut states = Vec::new();
    for start in [true, false]
        .into_iter()
        .take(if app.get_range() { 2 } else { 1 })
    {
        let segment = part(app, start);
        let group = group(app, start);
        let label = extent(&group, "DateFieldFrame::label-box");
        let field = geometry(&group);
        let box_bounds = extent(&group, "DateFieldFrame::box");
        let strip = extent(&group, "PopupTimeField::strip");
        let editor = extent(&group, "PopupTimeField::editor");
        let name = segment.accessible_label().unwrap();
        let count_pixels = |item: &ElementHandle, matches: fn(&[u8]) -> bool| {
            let r = geometry(item);
            let scale = app.window().scale_factor();
            let left = (r.x.max(panel.x).max(strip.x) * scale).ceil() as usize;
            let right = ((r.x + r.width)
                .min(panel.x + panel.width)
                .min(strip.x + strip.width)
                * scale)
                .floor() as usize;
            let top = (r.y.max(panel.y) * scale).ceil() as usize;
            let bottom = ((r.y + r.height).min(panel.y + panel.height) * scale).floor() as usize;
            (top..bottom.min(image.height() as usize))
                .map(|y| {
                    (left..right.min(image.width() as usize))
                        .filter(|&x| {
                            let offset = (y * image.width() as usize + x) * 4;
                            matches(&image.as_bytes()[offset..offset + 3])
                        })
                        .count()
                })
                .sum::<usize>()
        };
        let description = segment.accessible_description().unwrap_or_default();
        let message = ElementHandle::find_by_accessible_label(app, description.as_str())
            .find(|_| !description.is_empty());
        let focus_pixels = count_pixels(&segment, |pixel| pixel == [75, 117, 255]);
        let mut error_pixels = 0;
        let layout = message.as_ref().map(|item| {
            let bounds = geometry(item);
            let painted = extent(&group, "DateFieldFrame::help");
            let scale = app.window().scale_factor();
            assert_eq!(scale, 1.0);
            let left = bounds.x.ceil() as usize;
            let top = bounds.y.ceil() as usize;
            let visible_top = bounds.y.max(panel.y).ceil() as usize;
            let right = (painted.x + painted.width).min(panel.x + panel.width).floor() as usize;
            let bottom = (bounds.y + bounds.height)
                .min(panel.y + panel.height)
                .floor() as usize;
            let mut ink: Vec<[usize; 4]> = Vec::new();
            for y in visible_top..bottom.min(image.height() as usize) {
                let mut min_x = usize::MAX;
                let mut max_x = 0;
                for x in left..right.min(image.width() as usize) {
                    let offset = (y * image.width() as usize + x) * 4;
                    let p = &image.as_bytes()[offset..offset + 3];
                    if p[0] > 128 && p[1] < 120 && p[2] < 140 {
                        error_pixels += 1;
                        min_x = min_x.min(x - left);
                        max_x = max_x.max(x - left + 1);
                    }
                }
                if min_x != usize::MAX {
                    if let Some(last) = ink.last_mut().filter(|band| y - top - band[1] <= 2) {
                        last[1] = y - top + 1;
                        last[2] = last[2].min(min_x);
                        last[3] = last[3].max(max_x);
                    } else {
                        ink.push([y - top, y - top + 1, min_x, max_x]);
                    }
                }
            }
            json!({"width": bounds.width, "height": bounds.height, "fieldHeight": field.height,
                "textOffset": bounds.y - field.y, "visibleHeight": bottom.saturating_sub(visible_top), "ink": ink})
        });
        states.push(json!({"name": name.as_str(), "focusPixels": focus_pixels, "errorPixels": error_pixels,
            "layout": layout, "geometry": {"field": bounds_json(&field), "box": bounds_json(&box_bounds),
                "strip": bounds_json(&strip), "second": bounds_json(&geometry(&segment)), "panel": bounds_json(&panel),
                "label": bounds_json(&label), "scrollX": strip.x - editor.x}}));
    }
    states
}

fn edit(app: &PickerViewportExample, start: bool, up: bool) {
    let tap = |point| {
        pointer(app.window(), point, true);
        pointer(app.window(), point, false);
    };
    if app.get_in_form() {
        let clock = group(app, start);
        let label = extent(&clock, "DateFieldFrame::label-box");
        // A pointer can enter through the field label even when the alert occupies the strip.
        tap(LogicalPosition::new(
            label.x + label.width / 2.0,
            label.y + 9.0,
        ));
        key(app.window(), Key::RightArrow);
        key(app.window(), Key::RightArrow);
        let strip = extent(&clock, "PopupTimeField::strip");
        if strip.width > 0.0 {
            let second = geometry(&part(app, start));
            let left = strip.x.max(second.x);
            let right = (strip.x + strip.width).min(second.x + second.width);
            assert!(
                right > left,
                "the focused second must scroll into the narrow strip"
            );
            tap(LogicalPosition::new(
                (left + right) / 2.0,
                second.y + second.height / 2.0,
            ));
        }
    } else {
        tap(center(geometry(&part(app, start))));
    }
    key(app.window(), if up { Key::UpArrow } else { Key::DownArrow });
}

fn check_compact_wheel(app: &PickerViewportExample) {
    let clock = group(app, true);
    let strip = extent(&clock, "PopupTimeField::strip");
    let scroll = |delta_x| {
        app.window().dispatch_event(WindowEvent::PointerScrolled {
            position: center(strip.clone()),
            delta_x,
            delta_y: 0.0,
        });
        settle();
    };
    scroll(-12.0);
    assert_eq!(strip.x - extent(&clock, "PopupTimeField::editor").x, 12.0);
    scroll(12.0);
    assert_eq!(strip.x, extent(&clock, "PopupTimeField::editor").x);
}

pub(super) fn use_editor_locale(app: &PickerViewportExample, tag: &str) {
    let profile = LocaleProfile::for_tag(tag).expect("supported editor locale");
    let labels = |values: &[&str]| {
        ModelRc::new(VecModel::from(
            values
                .iter()
                .map(|value| SharedString::from(*value))
                .collect::<Vec<_>>(),
        ))
    };
    app.set_editor_locale(DateLocale {
        calendar: match profile.calendar {
            Calendar::Gregorian => DateCalendar::Gregorian,
            Calendar::Buddhist => DateCalendar::Buddhist,
            Calendar::Indian => DateCalendar::Indian,
        },
        order: match profile.order {
            LocaleOrder::DayMonthYear => DateOrder::DayMonthYear,
            LocaleOrder::MonthDayYear => DateOrder::MonthDayYear,
            LocaleOrder::YearMonthDay => DateOrder::YearMonthDay,
        },
        hour_cycle: match profile.hour_cycle {
            HourCycle::H12 => DateHourCycle::H12,
            HourCycle::H23 => DateHourCycle::H24,
        },
        first_weekday: i32::from(profile.first_weekday),
        rtl: profile.rtl,
        date_separator: profile.date_separator.into(),
        time_separator: profile.time_separator.into(),
        am: profile.am.into(),
        pm: profile.pm.into(),
        months: labels(&profile.months),
        weekdays: labels(&profile.weekdays),
        digit_characters: labels(&profile.digits),
    });
}

pub(super) fn use_validation_locale(app: &PickerViewportExample, tag: &str) {
    let formatter = ClockValidationFormatter::for_tag(tag).expect("supported validation locale");
    let weak = app.as_weak();
    app.on_translate_clock_bound(move |bound, minimum, display_zone| {
        let app = weak.unwrap();
        let precision = match app.get_precision() {
            DateGranularity::Hour => ClockPrecision::Hour,
            DateGranularity::Minute => ClockPrecision::Minute,
            DateGranularity::Second => ClockPrecision::Second,
            DateGranularity::Day => return Default::default(),
        };
        let wall = WallTime {
            year: bound.date.year,
            month: bound.date.month,
            day: bound.date.day,
            hour: bound.time.hour,
            minute: bound.time.minute,
            second: bound.time.second,
        };
        formatter
            .format_bound(
                ClockBound {
                    wall,
                    zone: (bound.kind == DateValueKind::Zoned)
                        .then_some((bound.time_zone.as_str(), bound.offset_minutes)),
                },
                ClockValidationOptions {
                    precision,
                    display_zone: (!display_zone.is_empty()).then_some(display_zone.as_str()),
                    hide_time_zone: app.get_hide_clock_zone(),
                    ..Default::default()
                },
                minimum,
            )
            .unwrap_or_default()
            .into()
    });
}

pub fn run(output: PathBuf, profile: &str) -> Result<(), slint::PlatformError> {
    let (locale, rest) = profile.split_once('.').expect("locale.kind.mode");
    let (kind, mode) = rest.split_once('.').expect("kind.mode");
    assert!(matches!(locale, "en-GB" | "fr-FR"));
    let range = kind == "range";
    let app = PickerViewportExample::new()?;
    app.set_coarse(std::env::var_os("CHROVELLEAF_CLOCK_FEEDBACK_COARSE").is_some());
    app.set_provider_probe(true);
    app.set_range(range);
    // Match the mounted popup's stable origins (24, 135) and (24, 148) at 720 × 650.
    app.set_anchor_left(24.0);
    app.set_anchor_top(if app.get_coarse() { 100.0 } else { 95.0 });
    if locale == "fr-FR" {
        // S2 1.8.2, dist/private/intl/fr-FR.mjs, datepicker.*Time (Apache-2.0).
        app.set_clock_label("Heure".into());
        app.set_start_clock_label("Heure de début".into());
        app.set_end_clock_label("Heure de fin".into());
    }
    app.set_in_form(mode != "native");
    use_editor_locale(&app, locale);
    use_validation_locale(&app, locale);
    app.set_precision(DateGranularity::Second);
    app.set_validation_mode(if mode == "aria" {
        DatePickerValidationMode::Aria
    } else {
        DatePickerValidationMode::Deferred
    });
    let lower = time(2, 28, 9, 30, 20);
    let upper = time(2, 29, 17, 45, 40);
    app.set_lower(lower.clone());
    app.set_upper(upper.clone());
    app.set_single_value(lower.clone());
    app.set_range_value(DateRange {
        start: lower,
        end: upper,
    });
    if range {
        app.set_host_error("Host appointment error".into());
    }
    let trace = Arc::new(Mutex::new(Vec::new()));
    let events = trace.clone();
    let weak = app.as_weak();
    app.on_trace(move |event| {
        let app = weak.unwrap();
        let value = match event.as_str() {
            "open" => json!(["open", true]),
            "close" => json!(["open", false]),
            "value" if range => {
                let range = app.get_range_value();
                json!(["value", [timestamp(&range.start), timestamp(&range.end)]])
            }
            "value" => json!(["value", timestamp(&app.get_single_value())]),
            _ => panic!("Unexpected picker callback {event}"),
        };
        events.lock().unwrap().push(value);
    });
    fs::create_dir_all(&output).unwrap();
    app.set_phase_label("Probe ready".into());
    app.show()?;
    let timer = Timer::default();
    let weak = app.as_weak();
    let mut previous = 0;
    timer.start(TimerMode::Repeated, Duration::from_millis(30), move || {
        let step = fs::read_to_string(output.join("request"))
            .ok()
            .and_then(|text| text.trim().parse::<u32>().ok())
            .unwrap_or(0);
        if step <= previous {
            return;
        }
        previous = step;
        let weak = weak.clone();
        let output = output.clone();
        let trace = trace.clone();
        slint::invoke_from_event_loop(move || {
            let app = weak.unwrap();
            match step {
                1 => {
                    app.invoke_focus_trigger();
                    key(app.window(), Key::Return);
                    if app.get_in_form() {
                        check_compact_wheel(&app);
                    }
                }
                2 => edit(&app, true, false),
                3 | 5 | 7 | 9 => app.invoke_focus_grid(),
                4 => edit(&app, true, true),
                6 => {
                    if !range {
                        app.set_single_value(time(2, 29, 17, 45, 40));
                        settle();
                    }
                    edit(&app, !range, true);
                }
                8 => edit(&app, !range, false),
                10 => {
                    if !range {
                        app.set_single_value(time(2, 28, 9, 30, 20));
                        settle();
                    }
                    edit(&app, true, false);
                }
                11 => {
                    app.invoke_focus_grid();
                    settle();
                    key(app.window(), Key::Escape);
                }
                12 => key(app.window(), Key::Return),
                _ => panic!("Unknown probe step {step}"),
            }
            settle();
            let values = if range {
                let range = app.get_range_value();
                json!([timestamp(&range.start), timestamp(&range.end)])
            } else {
                json!(timestamp(&app.get_single_value()))
            };
            let anchor = if range { "Appointment, Start date, Second" } else { "Appointment, Second" };
            let anchor = ElementHandle::find_by_accessible_label(&app, anchor).next().expect(anchor);
            let report = json!({"value": values, "open": app.get_open(), "events": *trace.lock().unwrap(),
                "anchorDescription": anchor.accessible_description().unwrap_or_default().as_str(),
                "clocks": clock_state(&app)});
            if app.get_open() {
                capture(
                    app.window(),
                    &output,
                    &format!("feedback-{step}"),
                    app.get_surface(),
                );
            }
            fs::write(
                output.join(format!("phase-{step}.json")),
                serde_json::to_vec(&report).unwrap(),
            )
            .unwrap();
            app.set_phase_label(format!("Probe phase {step}").into());
        })
        .unwrap();
    });
    app.run()
}
