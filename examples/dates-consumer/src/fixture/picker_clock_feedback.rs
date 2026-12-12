use super::picker_bounds::time;
use super::popup_times::timestamp;
use super::{capture, center, geometry, key, pointer, settle, ElementHandle, Key};
use crate::{DateGranularity, DatePickerValidationMode, DateRange, PickerViewportExample};
use serde_json::json;
use slint::{ComponentHandle, Timer, TimerMode};
use std::{
    fs,
    path::PathBuf,
    sync::{Arc, Mutex},
    time::Duration,
};

fn edit(app: &PickerViewportExample, start: bool, up: bool) {
    let name = if !app.get_range() {
        "Time, Second"
    } else if start {
        "Start time, Second"
    } else {
        "End time, Second"
    };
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
    app.on_trace(move |event| events.lock().unwrap().push(event.to_string()));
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
                2 | 10 => edit(&app, true, false),
                3 | 5 | 7 | 9 => app.invoke_focus_grid(),
                4 => edit(&app, true, true),
                6 => edit(&app, false, true),
                8 => edit(&app, false, false),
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
            let report =
                json!({"value": values, "open": app.get_open(), "events": *trace.lock().unwrap()});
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
