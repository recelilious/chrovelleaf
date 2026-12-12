// SPDX-License-Identifier: Apache-2.0
use crate::{NumericCurrencyProbe, NumericFormat, NumericFormatStyle, NumericValue};
use i_slint_backend_testing::ElementHandle;
use i_slint_core::platform::Clipboard;
use i_slint_core::window::WindowInner;
use slint::platform::{update_timers_and_animations, Key, WindowEvent};
use slint::{ComponentHandle, SharedString, Window};
use std::cell::RefCell;
use std::fs;
use std::path::{Path, PathBuf};
use std::rc::Rc;
use std::time::Duration;

type Result = std::result::Result<(), Box<dyn std::error::Error>>;

pub(crate) fn value(value: f32) -> NumericValue {
    NumericValue {
        has_value: true,
        value,
    }
}

pub(crate) fn key(window: &Window, text: impl Into<SharedString>) {
    let text = text.into();
    window.dispatch_event(WindowEvent::KeyPressed { text: text.clone() });
    window.dispatch_event(WindowEvent::KeyReleased { text });
    update_timers_and_animations();
}

fn chord(window: &Window, modifier: Key, text: impl Into<SharedString>) {
    let modifier: SharedString = modifier.into();
    window.dispatch_event(WindowEvent::KeyPressed {
        text: modifier.clone(),
    });
    key(window, text);
    window.dispatch_event(WindowEvent::KeyReleased { text: modifier });
}

pub(crate) fn type_text(window: &Window, text: &str) {
    for character in text.chars() {
        key(window, character.to_string());
    }
}

fn paste(window: &Window, text: &str) {
    WindowInner::from_pub(window)
        .context()
        .platform()
        .set_clipboard_text(text, Clipboard::DefaultClipboard);
    chord(window, Key::Control, "v");
}

fn verify_accessible_writes(
    app: &NumericCurrencyProbe,
    events: &RefCell<Vec<String>>,
    output: &Path,
) -> Result {
    let editor = ElementHandle::find_by_accessible_label(app, "Currency")
        .next()
        .unwrap();
    let reset = |code: &str, style| {
        app.invoke_focus_outside();
        update_timers_and_animations();
        app.set_locale("en-US".into());
        app.set_format(NumericFormat {
            currency: code.into(),
            style,
            ..app.get_format()
        });
        app.set_model(value(1.125));
        update_timers_and_animations();
        events.borrow_mut().clear();
    };
    let mut trace = String::new();
    let mut observe = |code, phase, focused, text: &str, model, callbacks: &str| {
        update_timers_and_animations();
        assert_eq!(app.get_focused(), focused, "{code}/{phase} focus");
        assert_eq!(app.get_draft(), text, "{code}/{phase} text");
        assert_eq!(app.get_model(), value(model), "{code}/{phase} model");
        assert_eq!(
            events.borrow().join(","),
            callbacks,
            "{code}/{phase} callbacks"
        );
        trace.push_str(&format!(
            "{code}\t{phase}\t{focused}\t{text}\t{model}\t{callbacks}\n"
        ));
    };
    for (code, pending, formatted, committed, callback) in [
        ("JPY", "¥1", "¥1", 1., "1"),
        ("KRW", "₩1", "₩1", 1., "1"),
        ("CLP", "CLP 1", "CLP 1", 1., "1"),
        ("VND", "₫1", "₫1", 1., "1"),
        ("BHD", "7.125", "BHD 7.125", 7.125, "7.125"),
    ] {
        for (already_focused, set_phase, blur_phase) in [
            (false, "set-from-sibling", "blur-after-sibling"),
            (true, "set-from-editor", "blur-after-editor"),
        ] {
            reset(code, NumericFormatStyle::Currency);
            if already_focused {
                app.invoke_select_amount();
            }
            assert_eq!(
                app.get_focused(),
                already_focused,
                "{code}/{set_phase} precondition"
            );
            editor.set_accessible_value("7.125");
            observe(code, set_phase, true, pending, 1.125, "");
            app.invoke_focus_outside();
            observe(code, blur_phase, false, formatted, committed, callback);
        }
    }
    for (style, name, input, pending, formatted, committed) in [
        (
            NumericFormatStyle::Decimal,
            "decimal",
            "7.125",
            "7.125",
            "7.125",
            7.125,
        ),
        (
            NumericFormatStyle::Decimal,
            "decimal-invalid",
            "word",
            "1.125",
            "1.125",
            1.125,
        ),
        (
            NumericFormatStyle::Decimal,
            "decimal-partial",
            "-",
            "-",
            "1.125",
            1.125,
        ),
        (NumericFormatStyle::Percent, "percent", "7", "7", "7%", 0.07),
        (
            NumericFormatStyle::Percent,
            "percent-fraction",
            "7.125",
            "113%",
            "113%",
            1.13,
        ),
        (
            NumericFormatStyle::Percent,
            "percent-invalid",
            "word",
            "113%",
            "113%",
            1.13,
        ),
    ] {
        for (already_focused, set_phase, blur_phase) in [
            (false, "set-from-sibling", "blur-after-sibling"),
            (true, "set-from-editor", "blur-after-editor"),
        ] {
            reset("", style);
            if already_focused {
                app.invoke_select_amount();
            }
            editor.set_accessible_value(input);
            observe(name, set_phase, true, pending, 1.125, "");
            app.invoke_focus_outside();
            let callbacks = if committed == 1.125 {
                String::new()
            } else {
                f64::from(committed).to_string()
            };
            observe(name, blur_phase, false, formatted, committed, &callbacks);
        }
    }
    for (code, style, display) in [
        ("decimal", NumericFormatStyle::Decimal, "1.125"),
        ("percent", NumericFormatStyle::Percent, "113%"),
        ("BHD", NumericFormatStyle::Currency, "BHD 1.125"),
    ] {
        for (phase, enabled, read_only) in [("disabled", false, false), ("read-only", true, true)] {
            reset(code, style);
            app.set_editor_enabled(enabled);
            app.set_editor_read_only(read_only);
            update_timers_and_animations();
            assert_eq!(editor.accessible_read_only(), Some(true), "{code}/{phase}");
            editor.set_accessible_value("7");
            observe(code, phase, false, display, 1.125, "");
            app.set_editor_enabled(true);
            app.set_editor_read_only(false);
        }
    }
    for (code, style) in [
        ("decimal", NumericFormatStyle::Decimal),
        ("percent", NumericFormatStyle::Percent),
        ("BHD", NumericFormatStyle::Currency),
    ] {
        reset(code, style);
        editor.set_accessible_value("");
        observe(code, "clear-draft", true, "", 1.125, "");
        app.invoke_focus_outside();
        update_timers_and_animations();
        assert!(!app.get_focused());
        assert_eq!(app.get_draft(), "");
        assert!(!app.get_model().has_value);
        assert_eq!(events.borrow().as_slice(), ["absent"]);
    }
    fs::write(output.join("native-currency-accessibility.tsv"), trace)?;
    Ok(())
}

fn record(app: &NumericCurrencyProbe, output: &Path, private_clipboard: bool) -> Result {
    let window = app.window();
    window.dispatch_event(WindowEvent::WindowActiveChanged(true));
    let events = Rc::new(RefCell::new(Vec::new()));
    let capture = events.clone();
    let handle = app.as_weak();
    app.on_number_event(move |next| {
        assert_eq!(handle.unwrap().get_model(), next);
        let event = if next.has_value {
            f64::from(next.value).to_string()
        } else {
            String::from("absent")
        };
        capture.borrow_mut().push(event);
    });
    let mut trace = String::new();
    for line in include_str!("../currency-cases.tsv").lines() {
        let [id, locale, currency, minimum, maximum]: [&str; 5] = line
            .split('\t')
            .collect::<Vec<_>>()
            .try_into()
            .expect("currency case");
        app.invoke_focus_outside();
        update_timers_and_animations();
        events.borrow_mut().clear();
        app.set_locale(locale.into());
        app.set_format(NumericFormat {
            currency: currency.into(),
            style: NumericFormatStyle::Currency,
            use_grouping: true,
            minimum_fraction_digits: minimum.parse()?,
            maximum_fraction_digits: maximum.parse()?,
        });
        app.set_model(value(1.125));
        let mut sample = |phase| {
            update_timers_and_animations();
            let model = app.get_model();
            assert!(model.has_value);
            trace.push_str(&format!(
                "{id}\t{phase}\t{}\t{}\t{}\t{}\t{}\t{}\t{}\t{}\n",
                app.get_draft(),
                f64::from(model.value),
                events.borrow().join(","),
                app.get_slider_text(),
                app.get_range_text(),
                app.get_negative_text(),
                app.get_mixed_text(),
                app.get_near_text()
            ));
        };
        sample("host");
        app.set_model(value(-1.125));
        sample("host-negative");
        let draft = match locale {
            "ar-EG" => "٧٫١٢٥",
            "en-US" => "7.125",
            _ => "7,125",
        };
        app.invoke_select_amount();
        assert!(app.get_focused());
        type_text(window, draft);
        sample("typed");
        key(window, Key::Return);
        sample("enter");
        app.invoke_select_amount();
        type_text(window, &format!("-{draft}"));
        sample("blur-draft");
        app.invoke_focus_outside();
        assert!(!app.get_focused());
        sample("blur");
        if private_clipboard {
            app.invoke_select_amount();
            let pasted = match locale {
                "ar-EG" => "-٢٫٣٧٥",
                "en-US" => "-2.375",
                _ => "-2,375",
            };
            paste(window, pasted);
            sample("paste");
            let display = app.get_draft();
            if id == "bhd" || id == "jpy" {
                key(window, Key::End);
                chord(window, Key::Shift, Key::LeftArrow);
                paste(window, if id == "bhd" { "8" } else { "2.5" });
                sample("partial-paste");
            }
            if id == "jpy" {
                app.invoke_select_amount();
                paste(window, "invalid");
                sample("invalid-full-paste");
            }
            app.invoke_select_amount();
            paste(window, display.as_str());
            key(window, Key::Return);
            sample("presentation-recommit");
        }
    }

    assert_eq!(app.get_custom_draft(), "units 1.125");
    assert_eq!(app.get_custom_slider_text(), "slider 3");
    assert_eq!(app.get_custom_range_text(), "custom 3 / 7");
    let changes = Rc::new(RefCell::new(Vec::new()));
    let capture = changes.clone();
    let handle = app.as_weak();
    app.on_custom_event(move |next| {
        assert_eq!(handle.unwrap().get_custom_model(), next);
        capture.borrow_mut().push(next.value);
    });
    app.invoke_select_custom();
    type_text(window, "7.125");
    key(window, Key::Return);
    assert_eq!(app.get_custom_draft(), "units 7.125");
    assert_eq!(app.get_custom_model(), value(7.125));
    assert_eq!(*changes.borrow(), [7.125]);
    fs::write(output.join("native-currency.tsv"), trace)?;
    fs::write(
        output.join("native-currency-callbacks.tsv"),
        "NumberField\tunits 1.125\tunits 7.125\t7.125\t1\nSlider\tslider 3\nRangeSlider\tcustom 3 / 7\n",
    )?;
    if private_clipboard {
        verify_accessible_writes(app, &events, output)?;
    }
    Ok(())
}

pub fn run(output: PathBuf, frameless: bool, isolated: bool) -> Result {
    fs::create_dir_all(&output)?;
    let app = NumericCurrencyProbe::new()?;
    app.set_frameless(frameless);
    app.show()?;
    if isolated {
        return record(&app, &output, true);
    }
    let handle = app.as_weak();
    slint::Timer::single_shot(Duration::from_millis(1200), move || {
        slint::invoke_from_event_loop(move || {
            record(&handle.unwrap(), &output, false).unwrap();
            slint::quit_event_loop().unwrap();
        })
        .unwrap();
    });
    slint::run_event_loop()?;
    Ok(())
}
