use super::picker_bounds::time;
use super::popup_times::timestamp;
use super::{capture, center, geometry, key, pointer, settle, ElementHandle, Key};
use crate::{DateGranularity, DatePickerValidationMode, DateRange, PickerViewportExample};
use serde_json::{json, Value};
use slint::{ComponentHandle, Timer, TimerMode};
use std::{
    fs,
    path::PathBuf,
    sync::{Arc, Mutex},
    time::Duration,
};

fn second_name(range: bool, start: bool) -> &'static str {
    if !range {
        "Time, Second"
    } else if start {
        "Start time, Second"
    } else {
        "End time, Second"
    }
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
        let name = second_name(app.get_range(), start);
        let segment = ElementHandle::find_by_accessible_label(app, name)
            .next()
            .expect(name);
        let count_pixels = |item: &ElementHandle, matches: fn(&[u8]) -> bool| {
            let r = geometry(item);
            let scale = app.window().scale_factor();
            let left = (r.x.max(panel.x) * scale).ceil() as usize;
            let right = ((r.x + r.width).min(panel.x + panel.width) * scale).floor() as usize;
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
        let error_pixels = message.as_ref().map_or(0, |item| {
            count_pixels(item, |pixel| {
                pixel[0] > 128 && pixel[1] < 120 && pixel[2] < 140
            })
        });
        states
            .push(json!({"name": name, "focusPixels": focus_pixels, "errorPixels": error_pixels}));
    }
    states
}

fn edit(app: &PickerViewportExample, start: bool, up: bool) {
    let name = second_name(app.get_range(), start);
    let piece = ElementHandle::find_by_accessible_label(app, name)
        .next()
        .unwrap_or_else(|| panic!("Clock must be reachable: {name}"));
    let point = center(geometry(&piece));
    pointer(app.window(), point, true);
    pointer(app.window(), point, false);
    key(app.window(), if up { Key::UpArrow } else { Key::DownArrow });
}

pub fn run(output: PathBuf, profile: &str) -> Result<(), slint::PlatformError> {
    let (locale, rest) = profile.split_once('.').expect("locale.kind.mode");
    let (kind, mode) = rest.split_once('.').expect("kind.mode");
    assert!(matches!(locale, "en-GB" | "fr-FR"));
    let range = kind == "range";
    let app = PickerViewportExample::new()?;
    app.set_provider_probe(true);
    app.set_range(range);
    app.set_french_clock_feedback(locale == "fr-FR");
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
            if matches!(step, 3 | 7) {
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
