use super::picker_bounds::time;
use super::popup_times::{open, pick, popup_piece, timestamp};
use super::{capture, key, node, settle, DatesExample, Key, Results, Value, ISOLATED};
use crate::{
    DateGranularity, DateHourCycle, DateLocale, DateOrder, DatePickerValidationMode, DateRange,
    DateValue,
};
use serde_json::json;
use slint::{ComponentHandle, ModelRc};
use std::{cell::RefCell, fs, path::Path, rc::Rc};

const ERROR: &str = "Appointment validation error";

struct Fixture<'a> {
    app: &'a DatesExample,
    range: bool,
    mode: DatePickerValidationMode,
    events: Rc<RefCell<Vec<String>>>,
}

impl Fixture<'_> {
    fn replace(&self, start: DateValue, end: DateValue) {
        if self.range {
            self.app.set_range_picker_value(DateRange { start, end });
        } else {
            self.app.set_picker_value(start);
        }
        settle();
    }

    fn start(&self, start: DateValue, end: DateValue) {
        self.app.set_picker_open(false);
        self.app.set_range_picker_open(false);
        self.app.set_invalid(false);
        self.app.invoke_focus_date_field();
        self.replace(start, end);
        self.app.invoke_reset_picker_validation(self.range);
        settle();
        self.events.borrow_mut().clear();
    }

    fn anchor_label(&self, endpoint: usize) -> &'static str {
        match (self.range, endpoint) {
            (false, _) => "Pick a date, Minute",
            (true, 0) => "Pick a range, Start date, Minute",
            (true, _) => "Pick a range, End date, Minute",
        }
    }

    fn clock_label(&self, endpoint: usize) -> &'static str {
        match (self.range, endpoint) {
            (false, _) => "Time, Minute",
            (true, 0) => "Start time, Minute",
            (true, _) => "End time, Minute",
        }
    }

    fn surface(&self) -> crate::OverlayAnchor {
        if self.range {
            self.app.get_range_picker_surface()
        } else {
            self.app.get_picker_surface()
        }
    }

    fn focus_anchor(&self, endpoint: usize) {
        pick(self.app, &node(self.app, self.anchor_label(endpoint)));
        settle();
    }

    fn step(&self, popup: bool, endpoint: usize, direction: Key) {
        if popup {
            pick(
                self.app,
                &popup_piece(self.app, &self.surface(), self.clock_label(endpoint)),
            );
        } else {
            self.focus_anchor(endpoint);
        }
        key(self.app.window(), direction);
    }

    fn leave_anchor(&self) {
        self.app.invoke_focus_date_field();
        settle();
    }
    fn leave_clock(&self) {
        self.app.invoke_focus_picker_grid(self.range);
        settle();
    }

    fn submit(&self) {
        let invalid = if self.range {
            self.app.get_range_picker_value_invalid()
        } else {
            self.app.get_picker_value_invalid()
        };
        if invalid && self.mode == DatePickerValidationMode::Deferred {
            self.app.invoke_commit_picker_validation(self.range);
            if self.range {
                self.app.invoke_focus_range_picker_field();
            } else {
                self.app.invoke_focus_picker_field();
            }
        } else {
            self.leave_anchor();
            self.events.borrow_mut().push("submit".into());
        }
        settle();
    }

    fn snapshot(&self) -> Value {
        let app = self.app;
        let (open, value, invalid, live, calendar) = if self.range {
            let value = app.get_range_picker_value();
            (
                app.get_range_picker_open(),
                json!([timestamp(&value.start), timestamp(&value.end)]),
                app.get_range_picker_invalid(),
                app.get_range_picker_value_invalid(),
                app.get_range_picker_calendar_invalid(),
            )
        } else {
            (
                app.get_picker_open(),
                json!(timestamp(&app.get_picker_value())),
                app.get_picker_invalid(),
                app.get_picker_value_invalid(),
                app.get_picker_calendar_invalid(),
            )
        };
        let mut clocks = Vec::new();
        if open {
            let fields = if self.range {
                vec![
                    (
                        app.get_range_start_time_invalid(),
                        app.get_range_start_time_value_invalid(),
                    ),
                    (
                        app.get_range_end_time_invalid(),
                        app.get_range_end_time_value_invalid(),
                    ),
                ]
            } else {
                vec![(
                    app.get_picker_time_invalid(),
                    app.get_picker_time_value_invalid(),
                )]
            };
            for (index, (shown, immediate)) in fields.into_iter().enumerate() {
                let clock = popup_piece(app, &self.surface(), self.clock_label(index));
                let help = clock.accessible_description().unwrap_or_default();
                assert_eq!(help.starts_with("Value must be "), shown);
                if !shown {
                    assert!(help.is_empty());
                }
                clocks.push(json!({"shown": shown, "immediate": immediate, "accessibleError": !help.is_empty()}));
            }
        }
        let help = node(app, self.anchor_label(0))
            .accessible_description()
            .unwrap_or_default();
        assert_eq!(help, if invalid { ERROR } else { "" });
        if self.range {
            assert_eq!(
                node(app, self.anchor_label(1))
                    .accessible_description()
                    .unwrap_or_default(),
                help
            );
        }
        json!({"open": open, "value": value, "anchor": {"shown": invalid, "immediate": live,
            "accessibleError": !help.is_empty()}, "clocks": clocks, "calendarError": calendar, "events": *self.events.borrow()})
    }

    fn host(&self, output: Option<&Path>) -> Results {
        let valid = time(2, 28, 9, 30, 0);
        let early = time(2, 28, 9, 29, 0);
        let end = time(2, 29, 17, 45, 0);
        self.start(early.clone(), end.clone());
        let mut trace = Results::new();
        trace.insert("initial".into(), self.snapshot());
        self.focus_anchor(0);
        self.leave_anchor();
        trace.insert("unchangedBlur".into(), self.snapshot());
        open(self.app, self.range);
        trace.insert("opened".into(), self.snapshot());
        if let Some(output) = output.filter(|_| self.mode == DatePickerValidationMode::Deferred) {
            let kind = if self.range { "range" } else { "single" };
            capture(
                self.app.window(),
                output,
                &format!("{kind}-default-open"),
                self.surface(),
            );
        }
        key(self.app.window(), Key::Escape);
        trace.insert("cancelled".into(), self.snapshot());
        self.replace(valid.clone(), end.clone());
        trace.insert("hostValid".into(), self.snapshot());
        self.focus_anchor(0);
        self.replace(early, end.clone());
        trace.insert("hostInvalidWhileFocused".into(), self.snapshot());
        self.leave_anchor();
        trace.insert("hostThenBlur".into(), self.snapshot());
        self.replace(valid, end);
        trace.insert("hostRepairAfterError".into(), self.snapshot());
        self.submit();
        trace.insert("validSubmitAfterError".into(), self.snapshot());
        self.app.set_invalid(true);
        settle();
        trace.insert("forcedInvalid".into(), self.snapshot());
        self.app.set_invalid(false);
        settle();
        trace.insert("releasedValid".into(), self.snapshot());
        trace
    }

    fn anchor(&self) -> Results {
        self.start(time(2, 28, 9, 30, 0), time(2, 29, 17, 45, 0));
        let mut trace = Results::new();
        self.step(false, 0, Key::DownArrow);
        trace.insert("edited".into(), self.snapshot());
        if self.range {
            self.focus_anchor(1);
            trace.insert("secondEndpointFocus".into(), self.snapshot());
        }
        self.leave_anchor();
        trace.insert("blurred".into(), self.snapshot());
        self.step(false, 0, Key::UpArrow);
        trace.insert("repaired".into(), self.snapshot());
        self.leave_anchor();
        trace.insert("repairBlurred".into(), self.snapshot());
        trace
    }

    fn popup(&self) -> Results {
        self.start(time(2, 28, 9, 30, 0), time(2, 29, 17, 45, 0));
        let mut trace = Results::new();
        open(self.app, self.range);
        self.step(true, 0, Key::DownArrow);
        trace.insert("startEdited".into(), self.snapshot());
        if self.range {
            self.step(true, 1, Key::UpArrow);
            trace.insert("endEdited".into(), self.snapshot());
        }
        self.leave_clock();
        trace.insert("clockBlurred".into(), self.snapshot());
        if self.range {
            self.step(true, 1, Key::DownArrow);
            trace.insert("endRepaired".into(), self.snapshot());
        }
        self.step(true, 0, Key::UpArrow);
        trace.insert("startRepaired".into(), self.snapshot());
        self.leave_clock();
        trace.insert("repairBlurred".into(), self.snapshot());
        key(self.app.window(), Key::Escape);
        trace.insert("closed".into(), self.snapshot());
        open(self.app, self.range);
        trace.insert("reopened".into(), self.snapshot());
        trace
    }

    fn cancel(&self) -> Results {
        self.start(time(2, 28, 9, 30, 0), time(2, 29, 17, 45, 0));
        open(self.app, self.range);
        self.step(true, 0, Key::DownArrow);
        self.leave_clock();
        let marked = self.snapshot();
        key(self.app.window(), Key::Escape);
        let cancelled = self.snapshot();
        open(self.app, self.range);
        Results::from_iter([
            ("markedClock".into(), marked),
            ("cancelled".into(), cancelled),
            ("reopened".into(), self.snapshot()),
        ])
    }

    fn submission(&self) -> Results {
        self.start(time(2, 28, 9, 29, 0), time(2, 29, 17, 45, 0));
        self.submit();
        let invalid_submit = self.snapshot();
        self.leave_anchor();
        self.app.invoke_reset_picker_validation(self.range);
        let reset = self.snapshot();
        self.submit();
        Results::from_iter([
            ("invalidSubmit".into(), invalid_submit),
            ("reset".into(), reset),
            ("resubmitted".into(), self.snapshot()),
        ])
    }

    fn selection(&self) -> Results {
        self.start(time(2, 29, 9, 29, 0), time(2, 29, 10, 30, 0));
        open(self.app, self.range);
        key(self.app.window(), Key::LeftArrow);
        key(self.app.window(), Key::Return);
        let mut trace = Results::new();
        if self.range {
            trace.insert("rangeAnchor".into(), self.snapshot());
            key(self.app.window(), Key::RightArrow);
            key(self.app.window(), Key::Return);
        }
        let selected = self.snapshot();
        assert_eq!(selected["events"], json!(["open", "value", "close"]));
        key(self.app.window(), Key::Return);
        assert!(
            if self.range {
                self.app.get_range_picker_open()
            } else {
                self.app.get_picker_open()
            },
            "selection restores trigger focus"
        );
        trace.insert("selected".into(), selected);
        trace
    }
}

pub fn verify(app: &DatesExample, output: Option<&Path>, isolated: bool) {
    ISOLATED.set(isolated);
    if let Some(output) = output {
        fs::create_dir_all(output).unwrap();
    }
    app.set_picker_granularity(DateGranularity::Minute);
    app.set_range_picker_granularity(DateGranularity::Minute);
    app.set_picker_months(1);
    app.set_standalone_time_label("Standalone clock".into());
    app.set_unavailable(ModelRc::default());
    app.set_locale(DateLocale {
        order: DateOrder::DayMonthYear,
        hour_cycle: DateHourCycle::H24,
        first_weekday: 1,
        ..Default::default()
    });
    app.set_picker_min_value(time(2, 28, 9, 30, 0));
    app.set_picker_max_value(time(2, 29, 17, 45, 0));
    app.set_picker_validation_message(ERROR.into());
    let events = Rc::new(RefCell::new(Vec::new()));
    let log = events.clone();
    app.on_trace(move |event| {
        if let Some(("date-picker" | "date-range-picker", name)) = event.split_once(':') {
            log.borrow_mut()
                .push(if name == "changed" { "value" } else { name }.to_string());
        }
    });
    let mut traces = Results::new();
    for (range, kind) in [(false, "single"), (true, "range")] {
        for (mode, name) in [
            (DatePickerValidationMode::Deferred, "default"),
            (DatePickerValidationMode::Aria, "aria"),
        ] {
            if mode == DatePickerValidationMode::Deferred {
                assert_eq!(app.get_picker_validation_mode(), mode);
            }
            app.set_picker_validation_mode(mode);
            let f = Fixture {
                app,
                range,
                mode,
                events: events.clone(),
            };
            for (scenario, trace) in [
                ("host", f.host(output)),
                ("anchor", f.anchor()),
                ("popup", f.popup()),
                ("cancel", f.cancel()),
                ("submit", f.submission()),
                ("selection", f.selection()),
            ] {
                assert_timing(range, mode, scenario, &trace);
                traces.insert(format!("{kind}.{name}.{scenario}"), json!(trace));
            }
            app.set_picker_validation_mode(DatePickerValidationMode::Deferred);
        }
    }
    let report = json!({"platform": std::env::consts::OS, "scale": app.window().scale_factor(),
        "backend": if isolated { "testing-software" } else { "winit-software" }, "traces": traces});
    if let Some(output) = output {
        fs::write(
            output.join("picker-validation-timing.json"),
            serde_json::to_vec_pretty(&report).unwrap(),
        )
        .unwrap();
    } else {
        println!("{} picker validation traces", traces.len());
    }
}

fn assert_timing(range: bool, mode: DatePickerValidationMode, scenario: &str, trace: &Results) {
    let aria = mode == DatePickerValidationMode::Aria;
    let anchor = |phase: &str, expected: bool| {
        assert_eq!(
            trace[phase]["anchor"]["shown"], expected,
            "{mode:?} {scenario}.{phase} anchor"
        );
    };
    let clocks = |phase: &str, expected: &[bool]| {
        let actual: Vec<_> = trace[phase]["clocks"]
            .as_array()
            .unwrap()
            .iter()
            .map(|clock| clock["shown"].as_bool().unwrap())
            .collect();
        assert_eq!(actual, expected, "{mode:?} {scenario}.{phase} clocks");
    };
    match scenario {
        "host" => {
            for phase in [
                "initial",
                "unchangedBlur",
                "opened",
                "cancelled",
                "hostInvalidWhileFocused",
            ] {
                anchor(phase, aria);
                assert_eq!(
                    trace[phase]["anchor"]["immediate"], true,
                    "{phase} live validity"
                );
            }
            anchor("hostThenBlur", true);
            anchor("hostRepairAfterError", !aria);
            assert_eq!(trace["hostRepairAfterError"]["anchor"]["immediate"], false);
            anchor("forcedInvalid", true);
            anchor("releasedValid", !aria);
            assert_eq!(trace["opened"]["calendarError"], range || aria);
        }
        "anchor" => {
            anchor("edited", aria);
            if range {
                anchor("secondEndpointFocus", true);
            }
            anchor("blurred", true);
            anchor("repaired", !aria);
            anchor("repairBlurred", false);
        }
        "popup" => {
            anchor("startEdited", true);
            if range {
                clocks("startEdited", &[aria, false]);
                clocks("endEdited", &[true, aria]);
                clocks("clockBlurred", &[true, true]);
                clocks("endRepaired", &[true, !aria]);
                clocks("startRepaired", &[!aria, false]);
                clocks("repairBlurred", &[false, false]);
            } else {
                clocks("startEdited", &[aria]);
                clocks("clockBlurred", &[true]);
                clocks("startRepaired", &[!aria]);
                clocks("repairBlurred", &[false]);
            }
            assert_eq!(trace["startEdited"]["clocks"][0]["immediate"], true);
            anchor("startRepaired", false);
        }
        "cancel" => {
            anchor("cancelled", true);
            if range {
                clocks("reopened", &[aria, false]);
            } else {
                clocks("reopened", &[aria]);
            }
        }
        "submit" => {
            anchor("invalidSubmit", true);
            anchor("reset", aria);
            anchor("resubmitted", true);
        }
        "selection" => anchor("selected", true),
        _ => unreachable!(),
    }
}
