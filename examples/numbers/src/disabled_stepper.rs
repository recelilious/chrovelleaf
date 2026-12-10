use super::{focus_fixture_item, key, key_event, move_to, node, numeric, setup, Result};
use crate::{NumericBehavior, NumericStepperRemoval, NumericValue};
use i_slint_core::accessibility::{AccessibilityAction, AccessibleStringProperty};
use i_slint_core::items::{FocusReason, FocusScope};
use i_slint_core::window::WindowInner;
use slint::platform::{update_timers_and_animations, Key};
use slint::{ComponentHandle, LogicalPosition};
use std::cell::{Cell, RefCell};
use std::fs;
use std::path::Path;
use std::rc::Rc;
use std::time::Duration;

const PATHS: [&str; 8] = [
    "direct",
    "from-editor",
    "outside",
    "hold",
    "tab-disabled",
    "back-disabled",
    "tab",
    "back",
];

fn advance(isolated: bool, ms: u64) {
    let duration = Duration::from_millis(ms);
    if isolated {
        i_slint_backend_testing::mock_elapsed_time(duration);
    } else {
        let until = std::time::Instant::now() + duration;
        while std::time::Instant::now() < until {
            std::thread::sleep(Duration::from_millis(4));
            update_timers_and_animations();
        }
    }
    update_timers_and_animations();
}

pub(super) fn capture(app: &NumericBehavior, output: &Path, isolated: bool) -> Result {
    app.set_focus_fixture(true);
    let w = app.window();
    let inner = WindowInner::from_pub(w);
    move_to(w, LogicalPosition::new(740., 560.));
    let amount = focus_fixture_item(w, "Amount");
    let inc = focus_fixture_item(w, "Increase Amount");
    let dec = focus_fixture_item(w, "Decrease Amount");
    let changes = Rc::new(RefCell::new(Vec::new()));
    let callback_changes = changes.clone();
    app.on_number_event(move |value| callback_changes.borrow_mut().push(numeric(value)));
    let mut trace = String::new();
    for (theme, dark) in [("light", false), ("dark", true)] {
        app.set_dark(dark);
        for (slot, stepper, label) in [
            ("increment", &inc, "Increase Amount"),
            ("decrement", &dec, "Decrease Amount"),
        ] {
            let accessible = node(app, label);
            let scope = stepper
                .downcast::<FocusScope>()
                .expect("stepper focus scope");
            let scope = scope.as_pin_ref();
            for path in PATHS {
                app.set_disabled(false);
                app.invoke_focus_before();
                app.set_number(NumericValue {
                    has_value: true,
                    value: 7.,
                });
                update_timers_and_animations();
                if path == "from-editor" {
                    app.invoke_focus_number();
                    update_timers_and_animations();
                }
                changes.borrow_mut().clear();
                inner.set_focus_item(stepper, true, FocusReason::Programmatic);
                update_timers_and_animations();

                let mut mark = |action| {
                    let focused = inner.focus_item.borrow().upgrade();
                    let owner = if focused.as_ref() == Some(&inc) {
                        "increment"
                    } else if focused.as_ref() == Some(&dec) {
                        "decrement"
                    } else if focused.as_ref() == Some(&amount) {
                        "editor"
                    } else if app.get_before_focused() {
                        "before"
                    } else if app.get_after_focused() {
                        "after-amount"
                    } else if focused.is_none() {
                        "BODY"
                    } else {
                        "other"
                    };
                    let disabled = !accessible
                        .accessible_enabled()
                        .expect("stepper accessibility state");
                    let tab_index = if scope.focus_on_tab_navigation() {
                        0
                    } else {
                        -1
                    };
                    let value = numeric(app.get_number());
                    let callbacks = std::mem::take(&mut *changes.borrow_mut()).join(",");
                    trace.push_str(&format!(
                        "{theme}\t{slot}\t{path}\t{action}\t{owner}\t{disabled}\t{tab_index}\t{value}\t{callbacks}\n"
                    ));
                };
                mark("entered");
                if path == "hold" {
                    key_event(w, " ", true);
                    advance(isolated, 25);
                }
                app.set_disabled(true);
                advance(isolated, 32);
                mark("disabled");
                match path {
                    "hold" => {
                        advance(isolated, 560);
                        mark("held");
                        key_event(w, " ", false);
                    }
                    "outside" => {
                        app.invoke_focus_after();
                        update_timers_and_animations();
                    }
                    "tab-disabled" => key(w, Key::Tab),
                    "back-disabled" => key(w, Key::Backtab),
                    _ => {
                        key(w, " ");
                        key(w, Key::Return);
                    }
                }
                mark("disabled-action");
                app.set_disabled(false);
                advance(isolated, 32);
                mark("reenabled");
                match path {
                    "tab" | "back" => {
                        key(
                            w,
                            if path == "tab" {
                                Key::Tab
                            } else {
                                Key::Backtab
                            },
                        );
                        mark("traversed");
                    }
                    "outside" | "tab-disabled" | "back-disabled" => (),
                    _ => {
                        key(w, Key::Return);
                        mark("activated");
                    }
                }
            }
        }
    }
    fs::write(output.join("native-disabled-stepper.tsv"), trace)?;
    app.set_dark(false);
    app.invoke_focus_before();
    app.set_focus_fixture(false);
    update_timers_and_animations();
    Ok(())
}

pub(super) fn capture_departures(output: &Path, frameless: bool, isolated: bool) -> Result {
    let app = NumericStepperRemoval::new()?;
    app.set_frameless(frameless);
    app.show()?;
    let w = app.window();
    setup(w, isolated.then_some(1.));
    let inner = WindowInner::from_pub(w);
    let changes = Rc::new(Cell::new(0));
    let callback_changes = changes.clone();
    app.on_number_event(move |_| callback_changes.set(callback_changes.get() + 1));
    let mut trace = String::new();
    for (theme, dark) in [("light", false), ("dark", true)] {
        app.set_dark(dark);
        for (slot, label) in [
            ("increment", "Increase Amount"),
            ("decrement", "Decrease Amount"),
        ] {
            for path in ["hide", "remove"] {
                let mut mark = |phase, expected_owner| {
                    let active = inner.focus_item.borrow().upgrade();
                    let owner = active
                        .as_ref()
                        .map(|item| {
                            assert_eq!(
                                item.accessible_string_property(AccessibleStringProperty::Label)
                                    .as_deref(),
                                Some(label)
                            );
                            slot
                        })
                        .unwrap_or("BODY");
                    assert_eq!(owner, expected_owner, "{theme}/{slot}/{path}/{phase}");
                    assert_eq!(app.get_number().value, 7.);
                    assert_eq!(changes.get(), 0);
                    trace.push_str(&format!(
                        "{theme}\t{slot}\t{path}\t{phase}\t{owner}\t7\t0\n"
                    ));
                };
                app.set_number(NumericValue {
                    has_value: true,
                    value: 7.,
                });
                update_timers_and_animations();
                let stepper = focus_fixture_item(w, label);
                inner.set_focus_item(&stepper, true, FocusReason::Programmatic);
                update_timers_and_animations();
                mark("entered", slot);
                app.set_disabled(true);
                advance(isolated, 32);
                assert_eq!(
                    stepper
                        .accessible_string_property(AccessibleStringProperty::Enabled)
                        .as_deref(),
                    Some("false")
                );
                stepper.accessible_action(&AccessibilityAction::Default);
                update_timers_and_animations();
                mark("disabled-action", slot);
                drop(stepper);
                if path == "hide" {
                    app.set_hide_stepper(true);
                } else {
                    app.set_show_field(false);
                }
                // Let the renderer update the conditional field's item tree before reading focus.
                w.take_snapshot()?;
                advance(isolated, 32);
                mark("disappeared", "BODY");
                app.set_hide_stepper(false);
                app.set_show_field(true);
                w.take_snapshot()?;
                advance(isolated, 32);
                mark("restored", "BODY");
                app.set_disabled(false);
                advance(isolated, 32);
                key(w, Key::Return);
                mark("reenabled", "BODY");
            }
        }
    }
    fs::write(output.join("native-disabled-stepper-departure.tsv"), trace)?;
    app.hide()?;
    Ok(())
}
