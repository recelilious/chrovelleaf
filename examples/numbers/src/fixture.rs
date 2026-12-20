use crate::{
    NumericBehavior, NumericFocusModality, NumericFormatStyle, NumericMatrix, NumericRange,
    NumericStepperRepeatState, NumericValue,
};
use i_slint_backend_testing::{AccessibleRole, ElementHandle, Orientation};
use i_slint_core::accessibility::AccessibleStringProperty;
use i_slint_core::input::{InternalKeyEvent, KeyEventType, TouchPhase};
use i_slint_core::item_tree::{visit_items, ItemRc, ItemVisitorResult, TraversalOrder};
use i_slint_core::items::{FocusReason, FocusScope};
use i_slint_core::platform::InternalEvent;
use i_slint_core::window::WindowInner;
use slint::platform::{update_timers_and_animations, Key, PointerEventButton, WindowEvent};
use slint::{
    ComponentHandle, LogicalPosition, LogicalSize, PhysicalSize, Rgba8Pixel, SharedPixelBuffer,
    SharedString, Window,
};
use std::cell::{Cell, RefCell};
use std::fs::{self, File};
use std::path::{Path, PathBuf};
use std::rc::Rc;
use std::time::Duration;

#[path = "disabled_stepper.rs"]
mod disabled_stepper;

type Events = Rc<RefCell<Vec<String>>>;
type Result = std::result::Result<(), Box<dyn std::error::Error>>;

fn append(events: &Events, name: &str, value: impl ToString) {
    events
        .borrow_mut()
        .push(format!("{name}={}", value.to_string()));
}

fn numeric(value: NumericValue) -> String {
    if value.has_value {
        value.value.to_string()
    } else {
        "null".into()
    }
}

fn pair(value: NumericRange) -> String {
    format!("{},{}", value.start, value.end)
}

fn verify(app: &NumericBehavior, output: &Path, isolated: bool) -> Result {
    let events: Events = Default::default();
    let mut trace = String::new();
    macro_rules! connect {
        ($method:ident, $name:expr, $format:expr) => {{
            let events = events.clone();
            app.$method(move |value| append(&events, $name, ($format)(value)));
        }};
    }
    connect!(on_number_event, "number", numeric);
    connect!(on_price_event, "price", numeric);
    connect!(on_ratio_event, "ratio", numeric);
    connect!(on_slider_event, "slider", |value| value);
    connect!(on_slider_ended, "slider-end", |value| value);
    connect!(on_range_event, "range", pair);
    connect!(on_range_ended, "range-end", pair);
    connect!(on_rtl_event, "rtl", |value| value);
    connect!(on_rtl_ended, "rtl-end", |value| value);
    connect!(on_vertical_event, "vertical", |value: f32| format!(
        "{value:.2}"
    ));
    connect!(on_vertical_ended, "vertical-end", |value: f32| format!(
        "{value:.2}"
    ));
    let mut check = |name: &str, expected: &[&str]| {
        update_timers_and_animations();
        let actual = events.borrow_mut().drain(..).collect::<Vec<_>>();
        assert_eq!(actual, expected, "{name}");
        trace.push_str(&format!("{name}\t{}\n", actual.join("\t")));
    };
    let w = app.window();
    let input = node(app, "Amount");
    let inc = node(app, "Increase Amount");
    let low = node(app, "Window Minimum");
    let high = node(app, "Window Maximum");
    let slider = node(app, "Level");
    let vertical = node(app, "Vertical");
    assert_eq!(input.accessible_role(), Some(AccessibleRole::TextInput));
    assert_eq!(inc.accessible_role(), Some(AccessibleRole::Button));
    assert_eq!(slider.accessible_role(), Some(AccessibleRole::Slider));
    assert_eq!(
        vertical.accessible_orientation(),
        Some(Orientation::Vertical)
    );
    assert_eq!(low.accessible_value_maximum(), Some(75.));
    assert_eq!(high.accessible_value_minimum(), Some(25.));
    assert_eq!(high.accessible_value_step(), Some(1.));
    assert_eq!(app.get_draft(), "3");
    assert_eq!(app.get_currency_draft(), "1.234,50\u{a0}€");
    assert_eq!(app.get_percent_draft(), "35%");
    assert_eq!(app.get_range_text(), "25–75");
    app.invoke_focus_before();
    key(w, Key::Tab);
    assert!(app.get_number_focused(), "Tab focuses the editor");
    check("idle", &[]);

    app.invoke_edit_number();
    key(w, "6");
    assert_eq!(app.get_draft(), "6");
    assert_eq!(app.get_number().value, 3.);
    check("draft", &[]);
    key(w, Key::Return);
    assert_eq!(app.get_draft(), "7");
    check("commit-tie", &["number=7"]);
    app.invoke_edit_number();
    key(w, Key::Backspace);
    key(w, Key::Return);
    assert!(!app.get_number().has_value);
    check("commit-empty", &["number=null"]);
    key(w, Key::UpArrow);
    check("step-empty", &["number=1"]);

    let editor = center(&input);
    wheel(w, editor, 100.);
    check("wheel-up", &[]);
    wheel(w, editor, -100.);
    check("wheel-down", &["number=3"]);
    app.set_wheel_disabled(true);
    wheel(w, editor, -100.);
    check("wheel-disabled", &[]);
    app.set_wheel_disabled(false);

    let increment = center(&inc);
    press(w, increment);
    check("stepper-down", &["number=5"]);
    if isolated {
        i_slint_backend_testing::mock_elapsed_time(Duration::from_millis(399));
        assert!(events.borrow().is_empty());
        i_slint_backend_testing::mock_elapsed_time(Duration::from_millis(1));
        assert_eq!(events.borrow().len(), 1);
        i_slint_backend_testing::mock_elapsed_time(Duration::from_millis(59));
        assert_eq!(events.borrow().len(), 1);
        i_slint_backend_testing::mock_elapsed_time(Duration::from_millis(1));
    } else {
        for _ in 0..2 {
            let target_count = events.borrow().len() + 1;
            let deadline = std::time::Instant::now() + Duration::from_millis(650);
            while events.borrow().len() < target_count && std::time::Instant::now() < deadline {
                std::thread::sleep(Duration::from_millis(8));
                update_timers_and_animations();
            }
        }
    }
    check("stepper-repeat", &["number=7", "number=9"]);
    let outside = LogicalPosition::new(325., 32.);
    move_to(w, outside);
    release(w, outside);
    check("stepper-release-outside", &[]);

    app.set_number(NumericValue {
        has_value: true,
        value: 11.,
    });
    update_timers_and_animations();
    assert_eq!(app.get_draft(), "11");
    assert!(app.get_number_focused());
    check("host-update", &[]);
    app.set_read_only(true);
    key(w, Key::UpArrow);
    assert_eq!(input.accessible_read_only(), Some(true));
    assert_eq!(inc.accessible_enabled(), Some(false));
    check("read-only", &[]);
    app.set_read_only(false);

    app.invoke_edit_price();
    key(w, "1.242,25");
    key(w, Key::Return);
    assert_eq!(app.get_currency_draft(), "1.242,25\u{a0}€");
    check("currency", &["price=1242.25"]);
    app.invoke_edit_ratio();
    key(w, "42");
    key(w, Key::Return);
    assert_eq!(app.get_percent_draft(), "42%");
    check("percent", &["ratio=0.42"]);

    app.invoke_focus_slider();
    key(w, Key::RightArrow);
    check("slider-arrow", &["slider=41", "slider-end=41"]);
    key_event(w, Key::Shift, true);
    key(w, Key::UpArrow);
    key_event(w, Key::Shift, false);
    check("slider-shift-up", &["slider=51", "slider-end=51"]);
    key(w, Key::PageDown);
    check("slider-page-down", &["slider=41", "slider-end=41"]);
    key(w, Key::Home);
    check("slider-home", &["slider=0", "slider-end=0"]);
    key(w, Key::Home);
    check("slider-home-no-change", &["slider-end=0"]);
    repeat_key(w, Key::RightArrow);
    check("slider-repeat", &["slider=1", "slider-end=1"]);

    let middle = LogicalPosition::new(136., 346.);
    press(w, middle);
    check("range-midpoint-down", &["range=25,50"]);
    let exit = LogicalPosition::new(1., 392.);
    move_to(w, exit);
    check("range-cross-outside", &["range=25,25"]);
    release(w, exit);
    assert_eq!(app.get_range_text(), "~25");
    check("range-up-outside", &["range-end=25,25"]);
    key(w, Key::RightArrow);
    check("range-focus-upper", &["range=25,26", "range-end=25,26"]);
    app.set_interval(NumericRange {
        start: 100.,
        end: 100.,
    });
    press(w, LogicalPosition::new(253., 346.));
    let position = LogicalPosition::new(196., 346.);
    move_to(w, position);
    release(w, position);
    check(
        "range-coincident-max",
        &["range=76,100", "range-end=76,100"],
    );

    app.invoke_focus_rtl();
    key(w, Key::RightArrow);
    check("rtl-arrow-right", &["rtl=39", "rtl-end=39"]);
    key(w, Key::UpArrow);
    check("rtl-arrow-up", &["rtl=40", "rtl-end=40"]);
    press(w, LogicalPosition::new(76., 408.));
    release(w, LogicalPosition::new(76., 408.));
    check("rtl-track", &["rtl=75", "rtl-end=75"]);

    press(w, middle);
    check("range-cancel-down", &["range=50,100"]);
    app.set_disabled(true);
    update_timers_and_animations();
    release(w, middle);
    check("range-cancel-up", &[]);
    press(w, middle);
    release(w, middle);
    assert_eq!(high.accessible_enabled(), Some(false));
    check("disabled-click", &[]);
    app.set_disabled(false);
    let tab_start = app.get_interval();
    app.invoke_focus_slider();
    key(w, Key::Tab);
    key(w, Key::LeftArrow);
    assert_eq!(app.get_interval().end, tab_start.end);
    check("range-tab-first", &["range=49,100", "range-end=49,100"]);
    key(w, Key::Tab);
    key(w, Key::LeftArrow);
    check("range-tab-second", &["range=49,99", "range-end=49,99"]);
    high.set_accessible_value("58");
    check("range-accessible-set", &["range=49,58", "range-end=49,58"]);
    high.invoke_accessible_increment_action();
    check(
        "range-accessible-increment",
        &["range=49,59", "range-end=49,59"],
    );

    app.invoke_focus_vertical();
    key(w, Key::UpArrow);
    check("vertical-arrow", &["vertical=0.40", "vertical-end=0.40"]);
    let top = LogicalPosition::new(350., 61.);
    press(w, top);
    release(w, top);
    check("vertical-track", &["vertical=1.10", "vertical-end=1.10"]);

    app.invoke_edit_arabic();
    key(w, "-");
    key(w, Key::Return);
    assert!(app.get_arabic_draft().is_empty());
    let mut composition = InternalKeyEvent {
        event_type: KeyEventType::UpdateComposition,
        preedit_text: "١٢٣٤٫٥".into(),
        ..Default::default()
    };
    w.dispatch_event(WindowEvent::internal(composition.clone()));
    assert!(app.get_arabic_draft().is_empty());
    composition.event_type = KeyEventType::CommitComposition;
    composition.key_event.text = composition.preedit_text.clone();
    composition.preedit_text = "".into();
    w.dispatch_event(WindowEvent::internal(composition));
    key(w, Key::Return);
    assert_eq!(app.get_arabic_draft(), "١٬٢٣٤٫٥");
    app.invoke_edit_validation();
    key(w, "4");
    key(w, Key::Return);
    assert!(app.get_invalid());
    app.invoke_edit_validation();
    key(w, "5");
    key(w, Key::Return);
    assert!(!app.get_invalid());

    app.set_interval(NumericRange {
        start: 25.,
        end: 75.,
    });
    app.set_range_style(NumericFormatStyle::Currency);
    app.set_range_locale("de-DE".into());
    assert_eq!(app.get_range_text(), "25,00–75,00\u{a0}€");
    app.set_range_locale("ar-EG".into());
    assert_eq!(app.get_range_text(), "\u{200f}٢٥٫٠٠–٧٥٫٠٠\u{a0}€");
    check("range-localized-display", &[]);
    verify_fractional_inputs(app);
    check("fractional-grid-and-locale", &[]);
    fs::write(output.join("native-events.tsv"), trace)?;
    println!("Numeric input behavior and accessible actions passed");
    Ok(())
}

fn verify_fractional_inputs(app: &NumericBehavior) {
    let window = app.window();
    let minimum = 0.15;
    let maximum = 1.15;
    let step = |from: f32, direction: f32, index: i32| from + direction * 0.1 * index as f32;
    let run_keys = |command: Key, from: f32, direction, value: &dyn Fn() -> f32, name| {
        for index in 1..=10 {
            key(window, command);
            let expected = step(from, direction, index);
            let actual = value();
            assert!(
                (actual - expected).abs() < 0.000001,
                "{name} step {index}: {actual} versus {expected}"
            );
        }
    };

    app.invoke_focus_fractional_number();
    run_keys(
        Key::UpArrow,
        minimum,
        1.,
        &|| app.get_fractional_value().value,
        "field up",
    );
    assert_eq!(app.get_fractional_value().value, maximum);
    assert_eq!(app.get_fractional_draft(), "1.15");
    assert_eq!(
        node(app, "Increase Fractional field").accessible_enabled(),
        Some(false)
    );
    key(window, Key::UpArrow);
    assert_eq!(app.get_fractional_value().value, maximum);
    run_keys(
        Key::DownArrow,
        maximum,
        -1.,
        &|| app.get_fractional_value().value,
        "field down",
    );
    assert_eq!(app.get_fractional_value().value, minimum);
    assert_eq!(app.get_fractional_draft(), "0.15");
    assert_eq!(
        node(app, "Decrease Fractional field").accessible_enabled(),
        Some(false)
    );
    key(window, Key::DownArrow);
    assert_eq!(app.get_fractional_value().value, minimum);

    app.invoke_focus_fractional_slider();
    run_keys(
        Key::LeftArrow,
        minimum,
        1.,
        &|| app.get_fractional_level(),
        "RTL slider left",
    );
    assert_eq!(app.get_fractional_level(), maximum);
    run_keys(
        Key::RightArrow,
        maximum,
        -1.,
        &|| app.get_fractional_level(),
        "RTL slider right",
    );
    assert_eq!(app.get_fractional_level(), minimum);

    app.invoke_focus_fractional_range();
    run_keys(
        Key::UpArrow,
        minimum,
        1.,
        &|| app.get_fractional_interval().start,
        "lower thumb up",
    );
    assert_eq!(app.get_fractional_interval().start, maximum);
    assert_eq!(app.get_fractional_interval().end, maximum);
    run_keys(
        Key::DownArrow,
        maximum,
        -1.,
        &|| app.get_fractional_interval().start,
        "lower thumb down",
    );
    assert_eq!(app.get_fractional_interval().start, minimum);
    key(window, Key::Tab);
    run_keys(
        Key::DownArrow,
        maximum,
        -1.,
        &|| app.get_fractional_interval().end,
        "upper thumb down",
    );
    assert_eq!(app.get_fractional_interval().start, minimum);
    assert_eq!(app.get_fractional_interval().end, minimum);
    run_keys(
        Key::UpArrow,
        minimum,
        1.,
        &|| app.get_fractional_interval().end,
        "upper thumb up",
    );
    assert_eq!(app.get_fractional_interval().end, maximum);

    app.invoke_edit_ungrouped();
    key(window, "1,234.5");
    key(window, Key::Return);
    assert_eq!(app.get_ungrouped_value().value, 12.);
    assert_eq!(app.get_ungrouped_draft(), "12");
    app.invoke_edit_ungrouped();
    key(window, "1234.5");
    key(window, Key::Return);
    assert_eq!(app.get_ungrouped_value().value, 1234.5);
    assert_eq!(app.get_ungrouped_draft(), "1234.5");

    app.set_ungrouped_locale("de-DE".into());
    update_timers_and_animations();
    app.invoke_edit_ungrouped();
    key(window, "1.900,5");
    key(window, Key::Return);
    assert_eq!(app.get_ungrouped_draft(), "1234,5");

    app.set_ungrouped_locale("fr-FR".into());
    update_timers_and_animations();
    app.invoke_edit_ungrouped();
    key(window, "1\u{202f}900,5");
    key(window, Key::Return);
    assert_eq!(app.get_ungrouped_draft(), "1900,5");

    app.set_ungrouped_locale("ar-EG".into());
    update_timers_and_animations();
    app.invoke_edit_ungrouped();
    key(window, "١٬٢٣٤٫٥");
    key(window, Key::Return);
    assert_eq!(app.get_ungrouped_draft(), "١٩٠٠٫٥");
    app.invoke_edit_ungrouped();
    key(window, "١٢,٥");
    key(window, Key::Return);
    assert_eq!(app.get_ungrouped_draft(), "١٢٫٥");

    app.invoke_edit_negative();
    key(window, "-0.5");
    key(window, Key::Return);
    assert_eq!(app.get_negative_value().value, -1.);

    for input in ["١٢,٥", "١٢،٥", "١٢٫٥", "12.5"] {
        app.invoke_edit_arabic();
        key(window, input);
        assert_eq!(app.get_arabic_draft(), input);
        key(window, Key::Return);
        assert_eq!(app.get_arabic_draft(), "١٢٫٥");
    }
    app.invoke_edit_arabic();
    key(window, "١.٢٣٤,٥");
    key(window, Key::Return);
    assert_eq!(app.get_arabic_draft(), "١٬٢٣٤٫٥");
}

pub(crate) fn focus_fixture_item(w: &Window, name: &str) -> ItemRc {
    let mut found = None;
    visit_items(
        &WindowInner::from_pub(w).component(),
        TraversalOrder::BackToFront,
        |tree, _, index, _| {
            let item = ItemRc::new(tree.clone(), index);
            if item
                .accessible_string_property(AccessibleStringProperty::Label)
                .is_some_and(|label| label == name)
            {
                found = Some(item);
                ItemVisitorResult::Abort
            } else {
                ItemVisitorResult::Continue(())
            }
        },
        (),
    );
    found.unwrap_or_else(|| panic!("missing fixture item: {name}"))
}

fn verify_focus(app: &NumericBehavior, output: &Path, dark: bool, isolated: bool) -> Result {
    app.set_focus_fixture(true);
    let w = app.window();
    let input = node(app, "Amount");
    let increase = node(app, "Increase Amount");
    let editor = center(&input);
    let stepper = center(&increase);
    let before = LogicalPosition::new(26., 18.);
    let label = LogicalPosition::new(40., input.absolute_position().y - 18.);
    let outside = LogicalPosition::new(325., 32.);
    let color = if dark { [64, 105, 253] } else { [75, 117, 255] };
    let input_item = focus_fixture_item(w, "Amount");
    let stepper_item = focus_fixture_item(w, "Increase Amount");
    let stepper_scope = stepper_item
        .downcast::<FocusScope>()
        .expect("stepper focus target");
    let window = WindowInner::from_pub(w);
    let blur = |item| window.set_focus_item(item, false, FocusReason::Programmatic);
    let focus_stepper = || window.set_focus_item(&stepper_item, true, FocusReason::Programmatic);
    let mut trace = String::new();
    let mut mark = |name: &str, active: &str, ring: bool, draft: &str| {
        update_timers_and_animations();
        let increase_focused = stepper_scope.as_pin_ref().has_focus();
        let observed = if app.get_number_focused() {
            "editor"
        } else if app.get_before_focused() {
            "before"
        } else if app.get_after_focused() {
            "next"
        } else if increase_focused {
            "increase"
        } else {
            "body"
        };
        assert_eq!(observed, active, "{name} active element");
        assert_eq!(app.get_draft(), draft, "{name} draft");
        let pixels = w.take_snapshot().unwrap();
        let pixel = |x: usize| {
            let offset = (editor.y as usize * pixels.width() as usize + x) * 4;
            pixels.as_bytes()[offset..offset + 3] == color
        };
        let edges = (11..18).filter(|x| pixel(*x)).collect::<Vec<_>>();
        assert_eq!(
            edges,
            if ring { vec![12, 13] } else { vec![] },
            "{name} outline"
        );
        let (width, offset) = if edges.is_empty() {
            (0, 0)
        } else {
            (edges.len(), 16 - edges[1] - 1)
        };
        trace.push_str(&format!("{name}\t{observed}\t{width}\t{offset}\t{draft}\n"));
    };
    let click = |point| {
        press(w, point);
        release(w, point);
    };
    let wait_for_repeat = |current| {
        if isolated {
            i_slint_backend_testing::mock_elapsed_time(Duration::from_millis(400));
        } else {
            let deadline = std::time::Instant::now() + Duration::from_millis(650);
            while app.get_draft() == current && std::time::Instant::now() < deadline {
                std::thread::sleep(Duration::from_millis(8));
                update_timers_and_animations();
            }
        }
    };
    let wait_without_repeat = |ms| {
        if isolated {
            i_slint_backend_testing::mock_elapsed_time(Duration::from_millis(ms));
        } else {
            let deadline = std::time::Instant::now() + Duration::from_millis(ms);
            while std::time::Instant::now() < deadline {
                std::thread::sleep(Duration::from_millis(8));
                update_timers_and_animations();
            }
        }
    };

    mark("idle", "body", false, "3");
    app.invoke_focus_number();
    mark("initial-programmatic", "editor", true, "3");
    click(editor);
    mark("editor-click-on-ring", "editor", false, "3");
    key(w, Key::Home);
    key(w, Key::RightArrow);
    key(w, Key::UpArrow);
    mark("editor-keys", "editor", false, "3");
    app.invoke_edit_number();
    key(w, "1");
    mark("editor-type", "editor", false, "1");
    key(w, Key::Escape);
    mark("editor-escape", "editor", true, "1");
    key(w, Key::Tab);
    mark("tab-out", "next", false, "1");
    key(w, Key::Backtab);
    mark("shift-tab-in", "editor", true, "1");
    key(w, Key::Backtab);
    mark("shift-tab-out", "before", false, "1");
    key(w, Key::Tab);
    mark("tab-in", "editor", true, "1");
    click(before);
    click(editor);
    mark("direct-editor-click", "editor", false, "1");
    app.invoke_focus_before();
    key_event(w, Key::Tab, true);
    wait_without_repeat(24);
    mark("tab-enter-held-from-before", "editor", true, "1");
    key_event(w, Key::Tab, false);
    click(editor);
    mark("stationary-editor-click-after-tab", "editor", false, "1");
    app.invoke_focus_after();
    key_event(w, Key::Shift, true);
    key_event(w, Key::Tab, true);
    wait_without_repeat(24);
    mark("shift-tab-enter-held-from-after", "editor", true, "1");
    key_event(w, Key::Tab, false);
    key_event(w, Key::Shift, false);
    click(before);
    click(label);
    mark("label-click", "editor", false, "1");
    click(before);
    app.invoke_focus_number();
    mark("programmatic-after-pointer", "editor", false, "1");
    key(w, Key::Escape);
    app.invoke_focus_before();
    app.invoke_focus_number();
    mark("programmatic-after-keyboard", "editor", true, "1");
    move_to(w, editor);
    mark("pointer-move-on-ring", "editor", true, "1");
    click(stepper);
    mark("stepper-from-keyboard-editor", "editor", false, "3");
    click(before);
    press(w, stepper);
    mark("stepper-down", "editor", false, "5");
    wait_for_repeat("5");
    mark("stepper-repeat", "editor", false, "7");
    move_to(w, outside);
    release(w, outside);
    mark("stepper-release-outside", "editor", false, "7");
    key(w, Key::DownArrow);
    mark("stepper-then-arrow", "editor", false, "5");
    key(w, Key::Escape);
    mark("stepper-then-escape", "editor", true, "5");
    blur(&input_item);
    focus_stepper();
    mark("programmatic-stepper-after-keyboard", "increase", true, "5");
    key(w, " ");
    mark("keyboard-stepper-activation", "increase", true, "7");
    key_event(w, " ", true);
    mark("keyboard-stepper-down", "increase", true, "9");
    wait_for_repeat("9");
    mark("keyboard-stepper-repeat", "increase", true, "11");
    key_event(w, " ", false);
    wait_without_repeat(90);
    mark("keyboard-stepper-up", "increase", true, "11");
    key_event(w, " ", true);
    mark("keyboard-stepper-cancel-start", "increase", true, "13");
    blur(&stepper_item);
    wait_without_repeat(440);
    key_event(w, " ", false);
    mark("keyboard-stepper-cancel", "body", false, "13");
    app.set_number(NumericValue {
        has_value: true,
        value: 7.,
    });
    update_timers_and_animations();
    move_to(w, stepper);
    for pressed in [true, false] {
        w.dispatch_event(if pressed {
            WindowEvent::PointerPressed {
                position: stepper,
                button: PointerEventButton::Right,
            }
        } else {
            WindowEvent::PointerReleased {
                position: stepper,
                button: PointerEventButton::Right,
            }
        });
    }
    assert!(
        WindowInner::from_pub(w)
            .focus_item
            .borrow()
            .upgrade()
            .is_none(),
        "secondary stepper press leaves the native focus owner unchanged"
    );
    assert_eq!(
        app.get_draft(),
        "7",
        "secondary stepper press leaves the value unchanged"
    );
    focus_stepper();
    mark("programmatic-stepper-after-pointer", "increase", false, "7");
    app.invoke_focus_number();
    key(w, Key::Escape);
    app.set_disabled(true);
    mark("disabled", "body", true, "7");
    app.set_disabled(false);
    mark("reenabled", "body", true, "7");
    app.invoke_focus_number();
    mark("focus-after-reenable", "editor", true, "7");
    blur(&input_item);
    mark("blur", "body", false, "7");
    increase.invoke_accessible_default_action();
    mark("virtual-stepper", "increase", true, "9");
    key(w, " ");
    mark("virtual-stepper-space", "increase", true, "11");
    key(w, Key::Backtab);
    mark("stepper-shift-tab", "editor", true, "11");
    app.set_number(NumericValue {
        has_value: true,
        value: 9.,
    });
    update_timers_and_animations();
    app.invoke_focus_before();
    let touch = |phase| {
        w.dispatch_event(WindowEvent::internal(InternalEvent::Touch {
            id: 0,
            position: i_slint_core::lengths::logical_point_from_api(stepper),
            phase,
            event_time: None,
            history: Default::default(),
        }));
    };
    touch(TouchPhase::Started);
    mark("touch-down", "increase", false, "9");
    touch(TouchPhase::Ended);
    mark("touch-tap", "increase", false, "11");
    click(before);
    move_to(w, outside);
    key(w, Key::Escape);
    app.invoke_focus_number();
    mark("script-after-host-key", "editor", false, "11");
    key(w, Key::Escape);
    blur(&input_item);
    move_to(w, editor);
    move_to(w, outside);
    app.invoke_focus_number();
    mark("script-after-host-pointer-move", "editor", true, "11");
    app.set_read_only(true);
    click(editor);
    app.invoke_focus_after();
    key_event(w, Key::Shift, true);
    key_event(w, Key::Tab, true);
    wait_without_repeat(24);
    mark("shift-tab-enter-held-read-only", "editor", true, "11");
    key_event(w, Key::Tab, false);
    key_event(w, Key::Shift, false);
    app.set_read_only(false);
    app.set_number(NumericValue {
        has_value: false,
        value: 0.,
    });
    update_timers_and_animations();
    click(editor);
    app.invoke_focus_before();
    key_event(w, Key::Tab, true);
    wait_without_repeat(24);
    mark("tab-enter-held-empty", "editor", true, "");
    key_event(w, Key::Tab, false);

    blur(&input_item);
    app.set_window_modality(NumericFocusModality::Keyboard);
    app.set_number(NumericValue {
        has_value: true,
        value: 3.,
    });
    update_timers_and_animations();
    app.invoke_focus_number();
    mark("script-focus-before-input", "editor", true, "3");
    app.set_disabled(true);
    mark("disable-keyboard-direct", "body", false, "3");
    wait_without_repeat(180);
    mark("disable-keyboard-settled", "body", false, "3");
    app.set_disabled(false);
    mark("reenable-keyboard", "body", false, "3");

    app.set_window_modality(NumericFocusModality::Pointer);
    click(before);
    mark("after-unrelated-pointer-press", "before", false, "3");
    app.invoke_focus_number();
    mark("script-after-unrelated-pointer-press", "editor", false, "3");
    app.set_disabled(true);
    mark("disable-pointer-direct", "body", false, "3");
    app.set_disabled(false);
    mark("reenable-pointer", "body", false, "3");
    app.invoke_focus_before();
    app.set_window_modality(NumericFocusModality::Keyboard);
    key(w, Key::Escape);
    app.invoke_focus_number();
    mark("script-after-unrelated-key", "editor", true, "3");
    app.set_window_modality(NumericFocusModality::Pointer);
    move_to(w, outside);
    mark("host-pointer-move-while-focused", "editor", true, "3");
    blur(&input_item);
    mark("explicit-blur", "body", false, "3");
    app.invoke_focus_number();
    mark("script-after-unrelated-pointer-move", "editor", false, "3");
    blur(&input_item);
    app.set_disabled(true);
    mark("disable-after-explicit-blur", "body", false, "3");
    app.set_disabled(false);

    app.set_focus_number_on_host_click(true);
    click(before);
    mark("script-during-unrelated-click", "editor", false, "3");
    app.set_focus_number_on_host_click(false);
    app.invoke_focus_before();
    app.set_window_modality(NumericFocusModality::Keyboard);
    app.set_focus_number_on_host_key(true);
    key_event(w, Key::Escape, true);
    mark("script-during-unrelated-key", "editor", true, "3");
    key_event(w, Key::Escape, false);
    app.set_focus_number_on_host_key(false);
    blur(&input_item);

    focus_stepper();
    key_event(w, " ", true);
    mark("early-release-stepper-down", "increase", true, "5");
    blur(&stepper_item);
    key_event(w, " ", false);
    wait_without_repeat(480);
    mark("early-release-after-stepper-blur", "body", false, "5");
    app.set_number(NumericValue {
        has_value: true,
        value: 9.,
    });
    update_timers_and_animations();
    focus_stepper();
    key_event(w, " ", true);
    mark("held-stepper-down", "increase", true, "11");
    blur(&stepper_item);
    wait_without_repeat(500);
    mark("held-after-stepper-blur", "body", false, "11");
    key_event(w, " ", false);
    wait_without_repeat(110);
    mark("release-after-stepper-blur", "body", false, "11");

    fs::write(
        output.join(if dark {
            "native-focus-dark.tsv"
        } else {
            "native-focus-light.tsv"
        }),
        trace,
    )?;
    app.invoke_focus_number();
    key(w, Key::Escape);
    app.set_disabled(true);
    update_timers_and_animations();
    app.set_disabled(false);
    app.set_focus_fixture(false);
    app.set_window_modality(NumericFocusModality::Local);
    app.set_number(NumericValue {
        has_value: true,
        value: 3.,
    });
    update_timers_and_animations();
    Ok(())
}

fn verify_mixed_focus(app: &NumericBehavior, output: &Path, dark: bool, isolated: bool) -> Result {
    let w = app.window();
    let window = WindowInner::from_pub(w);
    let input_item = focus_fixture_item(w, "Amount");
    let stepper_item = focus_fixture_item(w, "Increase Amount");
    let input = node(app, "Amount");
    app.set_window_modality(NumericFocusModality::Keyboard);
    move_to(w, LogicalPosition::new(740., 520.));
    let changes = Rc::new(Cell::new(0_u32));
    let callbacks = changes.clone();
    app.on_number_event(move |_| callbacks.set(callbacks.get() + 1));
    let mut trace = String::new();
    let y = center(&input).y.round() as usize;
    let mut mark = |scenario: &str, state: &str| -> Result {
        let pixels = settled_mixed_frame(w, isolated)?;
        let (ring, border) = mixed_paint_sample(&pixels, y, dark);
        let owner = if app.get_number_focused() {
            "editor"
        } else if app.get_before_focused() {
            "before"
        } else if window.text_input_focused() {
            "other-editor"
        } else {
            "body"
        };
        trace.push_str(&format!(
            "{scenario}\t{state}\t{owner}\t{ring}\t{border}\t{}\t{}\n",
            app.get_draft(),
            changes.replace(0)
        ));
        Ok(())
    };
    for (scenario, path) in [
        ("editor-entry", &["editor"][..]),
        ("stepper-entry", &["increase", "editor"][..]),
        ("editor-first", &["editor", "increase", "editor"][..]),
        ("outside-reset", &["increase", "before", "editor"][..]),
        ("explicit-blur", &["increase", "editor", "blur"][..]),
        ("editor-draft", &["editor", "edit"][..]),
        ("stepper-draft", &["increase", "editor", "edit"][..]),
    ] {
        app.set_number(NumericValue::default());
        app.set_number(NumericValue {
            has_value: true,
            value: 3.,
        });
        update_timers_and_animations();
        for action in path {
            match *action {
                "editor" => app.invoke_request_number_focus(),
                "increase" => window.set_focus_item(&stepper_item, true, FocusReason::Programmatic),
                "before" => app.invoke_focus_before(),
                "blur" => window.set_focus_item(&input_item, false, FocusReason::Programmatic),
                "edit" => {
                    app.invoke_edit_number();
                    key(w, "6");
                }
                _ => unreachable!(),
            }
            update_timers_and_animations();
        }
        mark(scenario, "before-disable")?;
        app.set_disabled(true);
        mark(scenario, "disabled")?;
        app.invoke_focus_number();
        mark(scenario, "focus-while-disabled")?;
        app.set_disabled(false);
        mark(scenario, "reenabled")?;
        app.invoke_focus_before();
        app.invoke_clear_number_focus_paint();
        mark(scenario, "outside-focus")?;
    }
    app.set_disabled(true);
    update_timers_and_animations();
    app.invoke_request_number_focus();
    mark("slint-forward-focus", "focus-while-disabled")?;
    app.set_disabled(false);
    app.invoke_focus_before();
    fs::write(
        output.join(if dark {
            "native-mixed-dark.tsv"
        } else {
            "native-mixed-light.tsv"
        }),
        trace,
    )?;
    app.set_window_modality(NumericFocusModality::Local);
    Ok(())
}

fn settled_mixed_frame(
    window: &Window,
    isolated: bool,
) -> std::result::Result<SharedPixelBuffer<Rgba8Pixel>, slint::PlatformError> {
    window.take_snapshot()?;
    if isolated {
        i_slint_backend_testing::mock_elapsed_time(Duration::from_millis(175));
    } else {
        let until = std::time::Instant::now() + Duration::from_millis(175);
        while std::time::Instant::now() < until {
            std::thread::sleep(Duration::from_millis(8));
            update_timers_and_animations();
        }
    }
    window.take_snapshot()
}

pub(crate) fn mixed_paint_sample(
    frame: &SharedPixelBuffer<Rgba8Pixel>,
    y: usize,
    dark: bool,
) -> (usize, String) {
    let outline = if dark { [64, 105, 253] } else { [75, 117, 255] };
    let pixel = |x| {
        let offset = (y * frame.width() as usize + x) * 4;
        &frame.as_bytes()[offset..offset + 3]
    };
    let stroke: Vec<_> = (11..16).filter(|x| pixel(*x) == outline).collect();
    assert!(
        stroke.is_empty() || stroke == [12, 13],
        "native mixed focus outline geometry"
    );
    let border = pixel(16);
    (
        stroke.len(),
        format!("{},{},{}", border[0], border[1], border[2]),
    )
}

pub fn verify_editor_key_paint() -> Result {
    let app = NumericBehavior::new()?;
    app.invoke_configure();
    app.set_focus_fixture(true);
    app.show()?;
    let window = app.window();
    setup(window, Some(1.));
    let editor = center(&node(&app, "Amount"));
    let changes: Events = Default::default();
    let events = changes.clone();
    app.on_number_event(move |value| append(&events, "number", numeric(value)));

    for dark in [false, true] {
        app.set_dark(dark);
        app.set_number(NumericValue {
            has_value: true,
            value: 3.,
        });
        app.invoke_focus_before();
        key(window, Key::Tab);
        let ring = || -> std::result::Result<usize, slint::PlatformError> {
            let frame = settled_mixed_frame(window, true)?;
            Ok(mixed_paint_sample(&frame, editor.y.round() as usize, dark).0)
        };
        assert_eq!(ring()?, 2, "Tab draws the keyboard outline");
        app.invoke_set_number_outline(false);
        assert_eq!(
            ring()?,
            2,
            "a retained input cannot restyle the actual editor"
        );
        key(window, Key::LeftArrow);
        assert_eq!(ring()?, 2, "a caret move preserves the keyboard outline");
        assert!(
            changes.borrow().is_empty(),
            "a caret move preserves the value"
        );
        key(window, Key::UpArrow);
        assert_eq!(ring()?, 2, "keyboard stepping preserves the outline");
        assert_eq!(
            changes.borrow_mut().drain(..).collect::<Vec<_>>(),
            ["number=5"]
        );

        press(window, editor);
        release(window, editor);
        assert_eq!(ring()?, 0, "an actual editor press hides the outline");
        app.invoke_set_number_outline(true);
        assert_eq!(ring()?, 0, "a stale key cannot override pointer focus");
        key(window, Key::LeftArrow);
        assert_eq!(
            ring()?,
            0,
            "a caret move preserves the pointer outline state"
        );
        assert!(app.get_number_focused());
        assert!(changes.borrow().is_empty());
    }
    Ok(())
}

pub fn verify_numeric_sibling_paint() -> Result {
    let app = NumericBehavior::new()?;
    app.invoke_configure();
    app.set_focus_fixture(true);
    app.set_window_modality(NumericFocusModality::Keyboard);
    app.show()?;
    let window = app.window();
    setup(window, Some(1.));
    let y = center(&node(&app, "Amount")).y.round() as usize;
    let inner = WindowInner::from_pub(window);
    let stepper = focus_fixture_item(window, "Increase Amount");

    for (dark, focused_border, idle_border) in [
        (false, "19,19,19", "218,218,218"),
        (true, "242,242,242", "57,57,57"),
    ] {
        app.set_dark(dark);
        for sibling in [
            "Level",
            "Window Minimum",
            "Window Maximum",
            "Outside",
            "Disabled fallback",
        ] {
            let button = matches!(sibling, "Outside" | "Disabled fallback");
            app.set_test_button_visible(button);
            app.set_test_button_enabled(false);
            app.invoke_focus_before();
            inner.set_focus_item(&stepper, true, FocusReason::Programmatic);
            settled_mixed_frame(window, true)?;
            app.invoke_focus_number();
            settled_mixed_frame(window, true)?;
            app.set_disabled(true);
            settled_mixed_frame(window, true)?;
            app.set_disabled(false);
            let retained = settled_mixed_frame(window, true)?;
            assert!(!app.get_number_focused());
            assert_eq!(
                mixed_paint_sample(&retained, y, dark),
                (2, focused_border.into())
            );

            if button {
                // Clearing without an accepted destination leaves the paint.
                inner.set_focus_item(&stepper, false, FocusReason::Programmatic);
                let unchanged = settled_mixed_frame(window, true)?;
                assert!(inner.focus_item.borrow().upgrade().is_none());
                assert!(!app.get_test_button_focused());
                assert_eq!(
                    mixed_paint_sample(&unchanged, y, dark),
                    (2, focused_border.into())
                );
                #[cfg(feature = "window-input")]
                check_outline_routing(window, false);
                app.invoke_set_number_outline(false);
                let hidden = settled_mixed_frame(window, true)?;
                assert_eq!(
                    mixed_paint_sample(&hidden, y, dark),
                    (0, focused_border.into())
                );
                app.invoke_set_number_outline(true);
                let shown = settled_mixed_frame(window, true)?;
                assert_eq!(
                    mixed_paint_sample(&shown, y, dark),
                    (2, focused_border.into())
                );
                // Slint skips a disabled programmatic target and can deliver
                // focus to a later tab stop. Check the actual destination.
                let enabled = sibling == "Outside";
                app.set_test_button_enabled(enabled);
                app.invoke_focus_test_button();
                assert_eq!(app.get_test_button_focused(), enabled);
                assert!(inner.focus_item.borrow().upgrade().is_some());
                #[cfg(feature = "window-input")]
                check_outline_routing(window, true);
            } else {
                let target = focus_fixture_item(window, sibling);
                inner.set_focus_item(&target, true, FocusReason::Programmatic);
                assert!(inner.focus_item.borrow().upgrade().as_ref() == Some(&target));
            }
            app.invoke_set_number_outline(true);
            let cleared = settled_mixed_frame(window, true)?;
            assert_eq!(
                mixed_paint_sample(&cleared, y, dark),
                (0, idle_border.into()),
                "{sibling}"
            );
            assert_eq!(app.get_number().value, 3.);
        }
    }
    Ok(())
}

#[cfg(feature = "window-input")]
fn check_outline_routing(window: &Window, has_owner: bool) {
    use chrovelleaf::numeric_window_input::{
        winit::event::{DeviceId, ElementState, MouseButton, WindowEvent},
        WindowInput,
    };
    let mut input = WindowInput::default();
    let mut edge = |event, allowed| {
        input.observe(window, &event);
        input.observe_retained_outline(window, &event, allowed)
    };
    let mouse = |state| WindowEvent::MouseInput {
        device_id: DeviceId::dummy(),
        state,
        button: MouseButton::Left,
    };
    assert_eq!(edge(mouse(ElementState::Pressed), true), None);
    assert_eq!(edge(WindowEvent::Focused(true), true), None);
    assert_eq!(edge(mouse(ElementState::Pressed), false), None);
    assert_eq!(edge(mouse(ElementState::Released), true), None);
    assert_eq!(
        edge(mouse(ElementState::Pressed), true),
        (!has_owner).then_some(false)
    );
    assert_eq!(edge(mouse(ElementState::Released), true), None);
}

pub fn reentrant_outside_focus(output: PathBuf, frameless: bool, isolated: bool) -> Result {
    fs::create_dir_all(&output)?;
    let app = NumericBehavior::new()?;
    app.invoke_configure();
    app.set_frameless(frameless);
    app.show()?;
    if isolated {
        setup(app.window(), Some(1.));
        return capture_reentrant_outside_focus(&app, &output, true);
    }
    let handle = app.as_weak();
    slint::Timer::single_shot(Duration::from_millis(250), move || {
        let app = handle.unwrap();
        setup(app.window(), None);
        capture_reentrant_outside_focus(&app, &output, false).unwrap();
        slint::quit_event_loop().unwrap();
    });
    slint::run_event_loop()?;
    Ok(())
}

fn capture_reentrant_outside_focus(app: &NumericBehavior, output: &Path, isolated: bool) -> Result {
    app.set_retained_outline_integration(
        std::env::args_os().any(|arg| arg == "--retained-outline"),
    );
    app.set_focus_fixture(true);
    app.set_window_modality(NumericFocusModality::Keyboard);
    let window = app.window();
    let inner = WindowInner::from_pub(window);
    let amount = focus_fixture_item(window, "Amount");
    let increase = focus_fixture_item(window, "Increase Amount");
    let y = center(&node(app, "Amount")).y.round() as usize;
    let callbacks = Rc::new(Cell::new(0));
    let count = callbacks.clone();
    app.on_reentrant_sibling_focused(move |has_focus| {
        assert!(has_focus, "sibling was focused when its handler ran");
        count.set(count.get() + 1);
    });
    let mut trace = String::new();
    for (theme, dark) in [("light", false), ("dark", true)] {
        app.set_dark(dark);
        for action in ["redirect", "clear"] {
            app.invoke_focus_before();
            app.invoke_clear_number_focus_paint();
            update_timers_and_animations();
            inner.set_focus_item(&increase, true, FocusReason::Programmatic);
            update_timers_and_animations();
            app.invoke_focus_number();
            update_timers_and_animations();
            app.set_disabled(true);
            update_timers_and_animations();
            app.set_disabled(false);
            callbacks.set(0);
            for phase in ["retained", "afterSibling", "disabled", "enabled"] {
                match phase {
                    "afterSibling" => {
                        app.set_reentrant_outside_action(action.into());
                        app.invoke_focus_after();
                        app.set_reentrant_outside_action("".into());
                        assert_eq!(
                            callbacks.get(),
                            1,
                            "sibling handler ran before focus returned"
                        );
                    }
                    "disabled" => app.set_disabled(true),
                    "enabled" => app.set_disabled(false),
                    _ => (),
                }
                update_timers_and_animations();
                let frame = settled_mixed_frame(window, isolated)?;
                let (ring, border) = mixed_paint_sample(&frame, y, dark);
                let focused = inner.focus_item.borrow().upgrade();
                let active = if focused.as_ref() == Some(&amount) {
                    "editor"
                } else {
                    assert!(
                        focused.is_none(),
                        "{theme}/{action}/{phase} unexpected focus"
                    );
                    "body"
                };
                trace.push_str(&format!(
                    "{theme}\t{action}\t{phase}\t{active}\t{ring}\t{border}\n"
                ));
            }
        }
    }
    fs::write(output.join("native-reentrant-outside-focus.tsv"), trace)?;
    Ok(())
}

fn verify_mixed_paint_lifecycle(
    app: &NumericBehavior,
    output: &Path,
    dark: bool,
    isolated: bool,
) -> Result {
    app.set_focus_fixture(true);
    let window = app.window();
    let inner = WindowInner::from_pub(window);
    let amount = focus_fixture_item(window, "Amount");
    let increase = focus_fixture_item(window, "Increase Amount");
    let peer_increase = focus_fixture_item(window, "Increase Price");
    let rows = ["Amount", "Price"].map(|name| center(&node(app, name)).y.round() as usize);
    let theme = if dark { "dark" } else { "light" };
    let mut trace = String::new();
    move_to(window, LogicalPosition::new(740., 520.));

    let paths: &[(&str, &[&str])] = &[
        (
            "retained-reentry",
            &[
                "increase", "editor", "disable", "enable", "editor", "disable", "enable", "editor",
                "blur", "editor", "disable",
            ],
        ),
        (
            "peer-reset",
            &[
                "increase",
                "editor",
                "disable",
                "enable",
                "peer",
                "editor",
                "disable",
                "enable",
                "peer",
                "peer-increase",
                "peer",
                "disable-peer",
                "enable-peer",
                "editor",
            ],
        ),
        (
            "pointer-transfer",
            &[
                "pointer", "increase", "editor", "disable", "enable", "outside",
            ],
        ),
        ("stepper-only", &["increase", "disable", "enable"]),
        (
            "disable-after-editor-stepper",
            &["editor", "increase", "disable", "enable"],
        ),
        (
            "outside-signal",
            &[
                "increase",
                "editor",
                "disable",
                "enable",
                "outside-unreported",
                "notify",
            ],
        ),
        (
            "outside-and-clear",
            &[
                "increase",
                "editor",
                "disable",
                "enable",
                "outside-and-clear",
                "notify",
            ],
        ),
    ];
    for (scenario, path) in paths {
        app.set_disabled(false);
        app.set_price_disabled(false);
        app.set_window_modality(NumericFocusModality::Keyboard);
        app.invoke_focus_before();
        app.invoke_clear_number_focus_paint();
        app.invoke_clear_price_focus_paint();
        update_timers_and_animations();

        for action in *path {
            match *action {
                "increase" => inner.set_focus_item(&increase, true, FocusReason::Programmatic),
                "editor" => app.invoke_focus_number(),
                "disable" => app.set_disabled(true),
                "enable" => app.set_disabled(false),
                "blur" => inner.set_focus_item(&amount, false, FocusReason::Programmatic),
                "peer" => app.invoke_focus_price(),
                "peer-increase" => {
                    inner.set_focus_item(&peer_increase, true, FocusReason::Programmatic)
                }
                "disable-peer" => app.set_price_disabled(true),
                "enable-peer" => app.set_price_disabled(false),
                "pointer" => {
                    app.set_window_modality(NumericFocusModality::Pointer);
                    app.invoke_focus_before();
                }
                "outside" => {
                    app.invoke_focus_before();
                    app.invoke_clear_number_focus_paint();
                }
                "outside-unreported" => app.invoke_focus_after(),
                "outside-and-clear" => app.invoke_focus_after_then_clear(),
                "notify" => app.invoke_clear_number_focus_paint(),
                _ => unreachable!(),
            }
            update_timers_and_animations();
            let frame = settled_mixed_frame(window, isolated)?;
            let [(main_ring, main_border), (peer_ring, peer_border)] =
                rows.map(|y| mixed_paint_sample(&frame, y, dark));
            let focused = inner.focus_item.borrow().upgrade();
            let active = if app.get_number_focused() {
                "editor"
            } else if app.get_price_focused() {
                "peer"
            } else if focused.as_ref() == Some(&increase) {
                "increase"
            } else if focused.as_ref() == Some(&peer_increase) {
                "peer-increase"
            } else if app.get_before_focused() {
                "before"
            } else if app.get_after_focused() {
                "after"
            } else {
                assert!(
                    focused.is_none(),
                    "{scenario}/{action} unexpected native focus"
                );
                "body"
            };
            trace.push_str(&format!(
                "{scenario}\t{action}\t{active}\t{main_ring}\t{main_border}\t{peer_ring}\t{peer_border}\n"
            ));
        }
    }
    fs::write(
        output.join(format!("native-paint-lifecycle-{theme}.tsv")),
        trace,
    )?;
    app.set_window_modality(NumericFocusModality::Local);
    app.invoke_focus_before();
    app.set_focus_fixture(false);
    update_timers_and_animations();
    Ok(())
}

fn verify_stepper_repeat(app: &NumericBehavior, output: &Path, isolated: bool) -> Result {
    let w = app.window();
    let window = WindowInner::from_pub(w);
    app.set_repeat_fixture(true);
    update_timers_and_animations();
    let first = focus_fixture_item(w, "Increase First count");
    let second = focus_fixture_item(w, "Increase Second count");
    let first_scope = first.downcast::<FocusScope>().expect("first stepper scope");
    let second_scope = second
        .downcast::<FocusScope>()
        .expect("second stepper scope");
    let focus = |item| window.set_focus_item(item, true, FocusReason::Programmatic);
    let values = || [app.get_first_count().value, app.get_second_count().value];
    let events: Events = Default::default();
    let first_events = events.clone();
    app.on_first_count_event(move |value| append(&first_events, "first", numeric(value)));
    let second_events = events.clone();
    app.on_second_count_event(move |value| append(&second_events, "second", numeric(value)));
    let mut trace = String::new();
    let mut mark = |name: &str, active: &str, expected: [f32; 2], changes: &[&str]| {
        update_timers_and_animations();
        let observed = if first_scope.as_pin_ref().has_focus() {
            "first"
        } else if second_scope.as_pin_ref().has_focus() {
            "second"
        } else if app.get_before_focused() {
            "outside"
        } else {
            "inactive"
        };
        let events = events.borrow_mut().drain(..).collect::<Vec<_>>();
        assert_eq!(observed, active, "{name} focus");
        assert_eq!(values(), expected, "{name} values");
        assert_eq!(events, changes, "{name} callbacks");
        trace.push_str(&format!(
            "{name}\t{observed}\t{},{}\t{}\n",
            expected[0],
            expected[1],
            events.join("\t")
        ));
    };
    let advance = |ms| {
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
    };
    let reach = |mock_ms, target| {
        if isolated {
            advance(mock_ms);
        } else {
            let until = std::time::Instant::now() + Duration::from_millis(650);
            while values() != target && std::time::Instant::now() < until {
                advance(4);
            }
        }
        assert_eq!(values(), target, "repeat before deadline");
    };
    let generation = Cell::new(0_i32);
    let publish = |active| {
        app.set_window_stepper_repeat(NumericStepperRepeatState {
            tracked: true,
            active,
            generation: generation.get(),
        });
    };
    let release = |text: SharedString| {
        generation.set(generation.get().wrapping_add(1));
        publish(true);
        key_event(w, text, false);
    };
    publish(true);

    focus(&first);
    key_event(w, " ", true);
    advance(25);
    app.invoke_focus_before();
    release(" ".into());
    advance(500);
    mark("early-release", "outside", [1., 0.], &["first=1"]);

    focus(&first);
    key_event(w, " ", true);
    advance(25);
    focus(&second);
    repeat_key(w, " ");
    mark("late-held-before-delay", "second", [2., 0.], &["first=2"]);
    key(w, Key::Escape);
    reach(390, [3., 0.]);
    mark("late-after-delay", "second", [3., 0.], &["first=3"]);
    release(" ".into());
    advance(150);
    mark("late-release-other-stepper", "second", [3., 0.], &[]);

    focus(&first);
    key_event(w, " ", true);
    advance(20);
    focus(&second);
    key_event(w, Key::Return, true);
    if isolated {
        reach(380, [5., 1.]);
        reach(20, [5., 2.]);
    } else {
        reach(0, [5., 2.]);
    }
    mark(
        "two-fields-held",
        "second",
        [5., 2.],
        &["first=4", "second=1", "first=5", "second=2"],
    );
    release(" ".into());
    advance(75);
    mark("two-fields-first-release", "second", [5., 2.], &[]);
    release(Key::Return.into());
    advance(150);
    mark("two-fields-both-released", "second", [5., 2.], &[]);

    focus(&first);
    key_event(w, " ", true);
    advance(20);
    app.invoke_focus_before();
    mark(
        "before-window-deactivation",
        "outside",
        [6., 2.],
        &["first=6"],
    );
    generation.set(generation.get().wrapping_add(1));
    publish(false);
    w.dispatch_event(WindowEvent::WindowActiveChanged(false));
    advance(400);
    mark("after-window-deactivation", "inactive", [6., 2.], &[]);
    publish(true);
    w.dispatch_event(WindowEvent::WindowActiveChanged(true));
    release(" ".into());
    advance(180);
    mark("after-window-reactivation", "outside", [6., 2.], &[]);

    // Deliver release and re-press without a render or timer pump between
    // them. The earlier generation must never take ownership of the new hold.
    focus(&first);
    key_event(w, " ", true);
    focus(&second);
    generation.set(generation.get().wrapping_add(1));
    publish(true);
    w.dispatch_event(WindowEvent::KeyReleased { text: " ".into() });
    w.dispatch_event(WindowEvent::KeyPressed { text: " ".into() });
    reach(400, [7., 4.]);
    release(" ".into());
    advance(160);
    mark(
        "release-and-repress",
        "second",
        [7., 4.],
        &["first=7", "second=3", "second=4"],
    );

    app.set_window_stepper_repeat(NumericStepperRepeatState::default());
    focus(&first);
    key_event(w, " ", true);
    app.invoke_focus_before();
    advance(470);
    mark("stock-focus-loss", "outside", [8., 4.], &["first=8"]);
    key_event(w, " ", false);

    fs::write(output.join("native-stepper-repeat.tsv"), trace)?;
    app.set_repeat_fixture(false);
    Ok(())
}

fn node(app: &NumericBehavior, label: &str) -> ElementHandle {
    let mut matching = ElementHandle::find_by_accessible_label(app, label);
    let first = matching
        .next()
        .unwrap_or_else(|| panic!("missing accessible element {label}"));
    assert!(
        matching.next().is_none(),
        "duplicate accessible element {label}"
    );
    first
}

fn center(node: &ElementHandle) -> LogicalPosition {
    let position = node.absolute_position();
    let size = node.size();
    LogicalPosition::new(position.x + size.width / 2., position.y + size.height / 2.)
}

fn key(w: &Window, text: impl Into<SharedString>) {
    let text = text.into();
    key_event(w, text.clone(), true);
    key_event(w, text, false);
}

fn key_event(w: &Window, text: impl Into<SharedString>, pressed: bool) {
    let text = text.into();
    w.dispatch_event(if pressed {
        WindowEvent::KeyPressed { text }
    } else {
        WindowEvent::KeyReleased { text }
    });
    update_timers_and_animations();
}

fn repeat_key(w: &Window, text: impl Into<SharedString>) {
    w.dispatch_event(WindowEvent::KeyPressRepeated { text: text.into() });
    update_timers_and_animations();
}

fn move_to(w: &Window, position: LogicalPosition) {
    w.dispatch_event(WindowEvent::PointerMoved { position });
    update_timers_and_animations();
}

fn press(w: &Window, position: LogicalPosition) {
    move_to(w, position);
    w.dispatch_event(WindowEvent::PointerPressed {
        position,
        button: PointerEventButton::Left,
    });
    update_timers_and_animations();
}

fn release(w: &Window, position: LogicalPosition) {
    w.dispatch_event(WindowEvent::PointerReleased {
        position,
        button: PointerEventButton::Left,
    });
    update_timers_and_animations();
}

fn wheel(w: &Window, position: LogicalPosition, delta_y: f32) {
    w.dispatch_event(WindowEvent::PointerScrolled {
        position,
        delta_x: 0.,
        delta_y,
    });
    update_timers_and_animations();
}

fn setup(w: &Window, scale: Option<f32>) {
    if let Some(scale_factor) = scale {
        w.dispatch_event(WindowEvent::ScaleFactorChanged { scale_factor });
        w.set_size(PhysicalSize::new(
            (760. * scale_factor).round() as u32,
            (580. * scale_factor).round() as u32,
        ));
        w.dispatch_event(WindowEvent::Resized {
            size: LogicalSize::new(760., 580.),
        });
    }
    w.dispatch_event(WindowEvent::WindowActiveChanged(true));
    update_timers_and_animations();
}

fn capture(matrix: &NumericMatrix, output: &Path, isolated: bool) -> Result {
    let w = matrix.window();
    let scale = w.scale_factor();
    for (theme, dark) in [("light", false), ("dark", true)] {
        matrix.set_dark(dark);
        for (mode, label) in [(0, "idle"), (1, "variant"), (2, "disabled")] {
            matrix.set_mode(mode);
            let path = output.join(format!("native-{theme}-{scale}-{label}.png"));
            snapshot(w, &path, isolated)?;
        }
        if scale == 1. {
            matrix.set_mode(0);
            update_timers_and_animations();
            for (kind, name, tabs) in [
                ("number", "Increase Copies", 5),
                ("slider", "Opacity", 6),
                ("range", "Interval Minimum", 7),
            ] {
                let target = ElementHandle::find_by_accessible_label(matrix, name)
                    .nth(1)
                    .unwrap_or_else(|| panic!("missing medium {name} after matrix reset"));
                let position = center(&target);
                for state in ["hover", "focus", "pressed"] {
                    matrix.invoke_reset_focus();
                    move_to(w, LogicalPosition::new(748., 540.));
                    if state == "focus" {
                        for _ in 0..tabs {
                            key(w, Key::Tab);
                        }
                    } else if state == "pressed" {
                        press(w, position);
                    } else {
                        move_to(w, position);
                    }
                    let path = output.join(format!("native-{theme}-1-{kind}-{state}.png"));
                    snapshot(w, &path, isolated)?;
                    if state == "pressed" {
                        release(w, position);
                    }
                }
            }
            matrix.invoke_reset_focus();
            move_to(w, LogicalPosition::new(748., 540.));
        }
    }
    println!("Numeric state snapshots at {scale}× scale");
    Ok(())
}

fn snapshot(w: &Window, path: &Path, isolated: bool) -> Result {
    w.take_snapshot()?;
    if isolated {
        i_slint_backend_testing::mock_elapsed_time(Duration::from_millis(170));
    } else {
        for _ in 0..22 {
            std::thread::sleep(Duration::from_millis(8));
            update_timers_and_animations();
        }
    }
    let pixels = w.take_snapshot()?;
    let scale = w.scale_factor();
    assert_eq!(pixels.width(), (760. * scale).round() as u32);
    assert_eq!(pixels.height(), (580. * scale).round() as u32);
    let mut png = png::Encoder::new(File::create(path)?, pixels.width(), pixels.height());
    png.set_color(png::ColorType::Rgba);
    png.write_header()?.write_image_data(pixels.as_bytes())?;
    Ok(())
}

pub fn isolated(output: PathBuf) -> Result {
    fs::create_dir_all(&output)?;
    let app = NumericBehavior::new()?;
    app.invoke_configure();
    app.show()?;
    setup(app.window(), Some(1.));
    verify_focus(&app, &output, false, true)?;
    app.set_dark(true);
    verify_focus(&app, &output, true, true)?;
    app.set_dark(false);
    verify(&app, &output, true)?;
    verify_mixed_focus(&app, &output, false, true)?;
    verify_mixed_paint_lifecycle(&app, &output, false, true)?;
    app.set_dark(true);
    verify_mixed_focus(&app, &output, true, true)?;
    verify_mixed_paint_lifecycle(&app, &output, true, true)?;
    app.set_dark(false);
    verify_stepper_repeat(&app, &output, true)?;
    disabled_stepper::capture(&app, &output, true)?;
    app.hide()?;
    disabled_stepper::capture_departures(&output, false, true)?;
    let matrix = NumericMatrix::new()?;
    matrix.invoke_configure();
    matrix.show()?;
    for scale in [1., 2.] {
        setup(matrix.window(), Some(scale));
        capture(&matrix, &output, true)?;
    }
    Ok(())
}

pub fn windowed(output: PathBuf, frameless: bool) -> Result {
    fs::create_dir_all(&output)?;
    let app = NumericBehavior::new()?;
    app.invoke_configure();
    app.set_frameless(frameless);
    app.show()?;
    let handle = app.as_weak();
    slint::Timer::single_shot(Duration::from_millis(250), move || {
        slint::invoke_from_event_loop(move || {
            let app = handle.unwrap();
            setup(app.window(), None);
            verify_focus(&app, &output, false, false).unwrap();
            app.set_dark(true);
            verify_focus(&app, &output, true, false).unwrap();
            app.set_dark(false);
            verify(&app, &output, false).unwrap();
            verify_mixed_focus(&app, &output, false, false).unwrap();
            verify_mixed_paint_lifecycle(&app, &output, false, false).unwrap();
            app.set_dark(true);
            verify_mixed_focus(&app, &output, true, false).unwrap();
            verify_mixed_paint_lifecycle(&app, &output, true, false).unwrap();
            app.set_dark(false);
            verify_stepper_repeat(&app, &output, false).unwrap();
            disabled_stepper::capture(&app, &output, false).unwrap();
            app.hide().unwrap();
            disabled_stepper::capture_departures(&output, frameless, false).unwrap();
            let matrix = NumericMatrix::new().unwrap();
            matrix.invoke_configure();
            matrix.set_frameless(frameless);
            matrix.show().unwrap();
            slint::Timer::single_shot(Duration::from_millis(250), move || {
                capture(&matrix, &output, false).unwrap();
                slint::quit_event_loop().unwrap();
            });
        })
        .unwrap();
    });
    slint::run_event_loop()?;
    Ok(())
}
