// SPDX-License-Identifier: Apache-2.0
use crate::{NumericFormat, NumericFormatStyle, NumericLocaleProbe, NumericRange, NumericValue};
use slint::platform::{update_timers_and_animations, Key};
use slint::ComponentHandle;
use std::cell::RefCell;
use std::fmt::Write as _;
use std::fs;
use std::path::{Path, PathBuf};
use std::rc::Rc;
use std::time::Duration;

type Result = std::result::Result<(), Box<dyn std::error::Error>>;

fn format(style: NumericFormatStyle, grouping: bool) -> NumericFormat {
    NumericFormat {
        style,
        currency: "USD".into(),
        use_grouping: grouping,
        minimum_fraction_digits: -1,
        maximum_fraction_digits: -1,
    }
}

fn record(app: &NumericLocaleProbe, output: &Path) -> Result {
    use crate::currency::{key, type_text, value};

    let events = Rc::new(RefCell::new(Vec::new()));
    let capture = events.clone();
    let handle = app.as_weak();
    app.on_number_event(move |next: NumericValue| {
        assert_eq!(handle.unwrap().get_model(), next);
        assert!(next.has_value);
        capture.borrow_mut().push(f64::from(next.value).to_string());
    });
    let mut trace = String::new();
    for (id, line) in include_str!("../locale-cases.tsv").lines().enumerate() {
        let mut columns = line.split('\t');
        let locale = columns.next().expect("locale");
        let input = columns.next().expect("input");
        let grouping = columns.next().expect("grouping").parse()?;
        let style = columns.next().unwrap_or("decimal");
        let currency = columns.next().unwrap_or("USD");
        let draft_only = columns.next() == Some("draft-only");
        let localized_format = |style| NumericFormat {
            currency: currency.into(),
            ..format(style, grouping)
        };
        let edit_style = match style {
            "decimal" => NumericFormatStyle::Decimal,
            "currency" => NumericFormatStyle::Currency,
            "percent" => NumericFormatStyle::Percent,
            _ => panic!("unexpected style {style}"),
        };
        app.invoke_focus_outside();
        update_timers_and_animations();
        events.borrow_mut().clear();
        app.set_locale(locale.into());
        let mut sample = |phase| {
            update_timers_and_animations();
            let model = app.get_model();
            assert!(model.has_value, "{locale}/{phase}");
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
        for (phase, style, amount, start, end) in [
            (
                "host-large",
                NumericFormatStyle::Decimal,
                1234567.5,
                1234.5,
                12345.5,
            ),
            (
                "host-signed",
                NumericFormatStyle::Decimal,
                -1234.5,
                -12345.5,
                -1234.5,
            ),
            (
                "host-currency",
                NumericFormatStyle::Currency,
                -1234.5,
                -2.375,
                1.125,
            ),
            (
                "host-percent",
                NumericFormatStyle::Percent,
                0.125,
                0.125,
                0.375,
            ),
            (
                "host-currency-collapse",
                NumericFormatStyle::Currency,
                1.125,
                1.125,
                2.375,
            ),
            (
                "host-percent-approximate",
                NumericFormatStyle::Percent,
                0.,
                0.,
                0.,
            ),
        ] {
            app.set_format(localized_format(style));
            app.set_model(value(amount));
            app.set_slider_value(amount);
            app.set_range_value(NumericRange { start, end });
            sample(phase);
        }

        app.set_format(localized_format(edit_style));
        app.set_model(value(0.5));
        app.set_slider_value(-0.125);
        let (start, end) = if edit_style == NumericFormatStyle::Percent {
            (0.125, 0.375)
        } else {
            (-0.375, -0.375)
        };
        app.set_range_value(NumericRange { start, end });
        update_timers_and_animations();
        app.invoke_select_amount();
        key(app.window(), Key::Backspace);
        type_text(app.window(), input);
        sample("typed");
        if draft_only {
            assert_eq!(app.get_draft(), input, "{locale}/{style} accepted draft");
        }
        key(app.window(), Key::Return);
        sample("enter");

        let displayed = app.get_draft();
        app.invoke_select_amount();
        if locale == "pa-Guru-IN" {
            // An incomplete A$ affix is rejected. The next digit must replace the selection.
            type_text(app.window(), displayed.as_str());
        } else {
            key(app.window(), displayed);
        }
        sample("retyped");
        app.invoke_focus_outside();
        sample("blur-equivalent");

        app.invoke_select_amount();
        key(app.window(), Key::Backspace);
        type_text(app.window(), &format!("-{input}"));
        sample("typed-negative");
        app.invoke_focus_outside();
        sample("blur-negative");
        if draft_only {
            assert_eq!(
                app.get_model(),
                value(0.5),
                "{locale}/{style} retained model"
            );
            assert!(
                events.borrow().is_empty(),
                "{locale}/{style} emitted a change"
            );
        } else {
            let entered = if edit_style == NumericFormatStyle::Percent {
                1.25
            } else {
                1234.5
            };
            assert_eq!(app.get_model(), value(-entered), "{locale} committed value");
            assert_eq!(
                *events.borrow(),
                [entered.to_string(), (-entered).to_string()],
                "{locale} commit callbacks"
            );
        }
    }
    fs::write(output.join("native-locales.tsv"), trace)?;
    Ok(())
}

pub fn run(output: PathBuf, frameless: bool, isolated: bool) -> Result {
    fs::create_dir_all(&output)?;
    let app = NumericLocaleProbe::new()?;
    app.set_frameless(frameless);
    app.show()?;
    if isolated {
        return record(&app, &output);
    }
    let handle = app.as_weak();
    slint::Timer::single_shot(Duration::from_millis(1200), move || {
        slint::invoke_from_event_loop(move || {
            record(&handle.unwrap(), &output).unwrap();
            // Give the active real window time to deliver a software frame.
            slint::Timer::single_shot(Duration::from_millis(1200), || {
                slint::quit_event_loop().unwrap();
            });
        })
        .unwrap();
    });
    slint::run_event_loop()?;
    Ok(())
}

/// Drive the archived public controls with an independent Intl oracle case list.
pub fn inventory(cases: &Path, output: &Path) -> Result {
    use crate::currency::{key, type_text, value};

    let app = NumericLocaleProbe::new()?;
    let events = Rc::new(RefCell::new(Vec::new()));
    let capture = events.clone();
    let handle = app.as_weak();
    app.on_number_event(move |next: NumericValue| {
        assert_eq!(handle.unwrap().get_model(), next);
        assert!(next.has_value);
        capture.borrow_mut().push(next.value.to_string());
    });
    app.show()?;
    let mut trace = String::new();
    for line in fs::read_to_string(cases)?.lines() {
        let [id, locale, style, currency, grouping, amount, start, end, input]: [&str; 9] = line
            .split('\t')
            .collect::<Vec<_>>()
            .try_into()
            .expect("oracle case");
        let style = match style {
            "decimal" => NumericFormatStyle::Decimal,
            "percent" => NumericFormatStyle::Percent,
            "currency" => NumericFormatStyle::Currency,
            _ => panic!("unexpected style {style}"),
        };
        let amount = amount.parse()?;
        app.invoke_focus_outside();
        update_timers_and_animations();
        app.set_locale(locale.into());
        app.set_format(NumericFormat {
            currency: currency.into(),
            ..format(style, grouping.parse()?)
        });
        app.set_model(value(amount));
        app.set_slider_value(amount);
        app.set_range_value(NumericRange {
            start: start.parse()?,
            end: end.parse()?,
        });
        update_timers_and_animations();
        let (field, slider, range) = (app.get_draft(), app.get_slider_text(), app.get_range_text());

        let (draft, committed, model, callbacks) = if input == "-" {
            ("-".into(), "-".into(), "-".to_owned(), "-".to_owned())
        } else {
            events.borrow_mut().clear();
            app.invoke_select_amount();
            key(app.window(), Key::Backspace);
            type_text(app.window(), input);
            let draft = app.get_draft();
            key(app.window(), Key::Return);
            let callbacks = if events.borrow().is_empty() {
                "-".to_owned()
            } else {
                events.borrow().join(",")
            };
            (
                draft,
                app.get_draft(),
                app.get_model().value.to_string(),
                callbacks,
            )
        };
        writeln!(
            trace,
            "{id}\t{field}\t{slider}\t{range}\t{draft}\t{committed}\t{model}\t{callbacks}"
        )?;
    }
    fs::write(output, trace)?;
    Ok(())
}
