// SPDX-License-Identifier: Apache-2.0
use crate::currency::{key, type_text, value};
use crate::{
    NumericFormat, NumericFormatStyle, NumericGroupingMode, NumericGroupingOverrides,
    NumericLocaleProbe, NumericRange, NumericValue,
};
use slint::platform::{update_timers_and_animations, Key};
use slint::ComponentHandle;
use std::cell::RefCell;
use std::fmt::Write as _;
use std::fs;
use std::path::PathBuf;
use std::rc::Rc;
use std::time::Duration;

type Result<T = ()> = std::result::Result<T, Box<dyn std::error::Error>>;

fn grouping(mode: &str) -> NumericGroupingMode {
    match mode {
        "legacy" | "legacy-off" => NumericGroupingMode::Legacy,
        "auto" => NumericGroupingMode::Auto,
        "always" | "true" => NumericGroupingMode::Always,
        "min2" => NumericGroupingMode::Min2,
        "never" => NumericGroupingMode::Never,
        _ => panic!("unexpected mode {mode}"),
    }
}

fn record(app: &NumericLocaleProbe, cases: &str) -> Result<String> {
    let events = Rc::new(RefCell::new(Vec::new()));
    let capture = events.clone();
    let handle = app.as_weak();
    app.on_number_event(move |next| {
        assert_eq!(handle.unwrap().get_model(), next);
        assert!(next.has_value);
        capture.borrow_mut().push(f64::from(next.value).to_string());
    });
    let window = app.window();
    let mut trace = String::new();
    for line in cases.lines() {
        let columns: Vec<_> = line.split('\t').collect();
        let &[id, locale, style, mode, amount, start, end, input, next] = columns.as_slice() else {
            return Err(format!("invalid grouping case {line:?}").into());
        };
        let style = match style {
            "decimal" => NumericFormatStyle::Decimal,
            "currency" => NumericFormatStyle::Currency,
            "percent" => NumericFormatStyle::Percent,
            _ => return Err(format!("unexpected style {style}").into()),
        };
        app.invoke_focus_outside();
        app.set_locale(locale.into());
        // A full pre-existing Rust struct literal. Explicit modes are tested against the
        // opposite boolean, so ignoring the new property fails on both sides.
        app.set_format(NumericFormat {
            style,
            currency: "EUR".into(),
            use_grouping: matches!(mode, "legacy" | "never"),
            minimum_fraction_digits: -1,
            maximum_fraction_digits: -1,
        });
        app.set_grouping_mode(grouping(mode));
        app.set_model(value(amount.parse()?));
        app.set_slider_value(amount.parse()?);
        app.set_range_value(NumericRange {
            start: start.parse()?,
            end: end.parse()?,
        });
        events.borrow_mut().clear();
        let mut sample = |phase| {
            update_timers_and_animations();
            let model = app.get_model();
            assert!(model.has_value, "{id}/{phase}");
            writeln!(
                trace,
                "{id}\t{phase}\t{}\t{}\t{}\t{}\t{}\t{}",
                app.get_draft(),
                f64::from(model.value),
                events.borrow().join(","),
                app.get_focused(),
                app.get_slider_text(),
                app.get_range_text()
            )
            .unwrap();
        };
        let enter_draft = |text: &str| {
            app.invoke_select_amount();
            key(window, Key::Backspace);
            type_text(window, text);
        };
        sample("initial");
        if input.is_empty() {
            continue;
        }

        enter_draft(input);
        sample("draft");
        if next.is_empty() {
            key(window, Key::Return);
            sample("enter");
            enter_draft(&format!("-{input}"));
            sample("negative-draft");
        } else {
            app.set_grouping_mode(grouping(next));
            sample("live");
        }
        app.invoke_focus_outside();
        sample("blur");
    }
    Ok(trace)
}

fn verify_overrides(app: &NumericGroupingOverrides) {
    let changes = Rc::new(RefCell::new(Vec::<NumericValue>::new()));
    let capture = changes.clone();
    let handle = app.as_weak();
    app.on_number_event(move |next| {
        assert_eq!(handle.unwrap().get_model(), next);
        capture.borrow_mut().push(next);
    });
    assert_eq!(app.get_draft(), "#7");
    assert_eq!(app.get_scalar(), "Custom 1000");
    assert_eq!(app.get_interval(), "Custom 1000 to 2000");
    assert_eq!(
        app.get_endpoint_range(),
        "1.000,00\u{a0}€ – 2.000,00\u{a0}€"
    );
    app.invoke_select_amount();
    type_text(app.window(), "7,25");
    assert_eq!(app.get_draft(), "7,25");
    assert_eq!(app.get_model(), value(7.));
    assert!(changes.borrow().is_empty());
    key(app.window(), Key::Return);
    assert_eq!(app.get_draft(), "#7.25");
    assert_eq!(app.get_model(), value(7.25));
    assert_eq!(*changes.borrow(), [value(7.25)]);

    app.set_grouping_mode(NumericGroupingMode::Always);
    update_timers_and_animations();
    assert_eq!(app.get_draft(), "#7.25");
    assert_eq!(app.get_scalar(), "Custom 1000");
    assert_eq!(app.get_interval(), "Custom 1000 to 2000");
    assert_eq!(app.get_endpoint_range(), "1.000,00-2.000,00\u{a0}€");
    assert_eq!(*changes.borrow(), [value(7.25)]);
}

pub fn run(cases: PathBuf, output: PathBuf, frameless: bool) -> Result {
    let cases = fs::read_to_string(cases)?;
    fs::create_dir_all(&output)?;
    let route = if cfg!(windows) {
        "win32"
    } else if std::env::var_os("WAYLAND_DISPLAY").is_some() {
        "wayland"
    } else {
        "x11"
    };
    let app = NumericLocaleProbe::new()?;
    let overrides = NumericGroupingOverrides::new()?;
    app.set_frameless(frameless);
    app.set_slider_step(1. / 256.);
    overrides.set_frameless(frameless);
    app.show()?;

    let capture = app.as_weak();
    let custom = overrides.as_weak();
    let result = Rc::new(RefCell::new(None));
    let receipt = result.clone();
    slint::Timer::single_shot(Duration::from_millis(1200), move || {
        receipt.replace(Some((|| -> Result {
            let trace = record(&capture.unwrap(), &cases)?;
            let custom = custom.unwrap();
            custom.show()?;
            verify_overrides(&custom);
            fs::write(output.join(format!("native-grouping-{route}.tsv")), &trace)?;
            println!(
                "{route}: {} grouping checkpoints and callback overrides recorded",
                trace.lines().count()
            );
            Ok(())
        })()));
        slint::Timer::single_shot(Duration::from_millis(1200), || {
            slint::quit_event_loop().unwrap();
        });
    });
    slint::run_event_loop()?;
    result
        .take()
        .expect("window closed before numeric grouping capture")
}
