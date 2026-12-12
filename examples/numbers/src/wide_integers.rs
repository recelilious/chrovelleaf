use crate::{NumericFormat, NumericFormatStyle, NumericValue, WideIntegers};
use slint::platform::{Key, WindowEvent};
use slint::{ComponentHandle, SharedString};
use std::cell::RefCell;
use std::fmt::Write;
use std::path::Path;
use std::rc::Rc;
use std::time::Duration;

type Error = Box<dyn std::error::Error>;

pub fn run(cases: &Path, destination: &Path) -> Result<(), Error> {
    let cases = std::fs::read_to_string(cases)?;
    let mut cases = cases
        .lines()
        .map(str::to_owned)
        .collect::<Vec<_>>()
        .into_iter();
    assert!(cases.len() > 0, "fixture has no cases");
    let destination = destination.to_owned();
    let app = WideIntegers::new()?;
    assert_eq!(app.get_minimum(), -f32::MAX, "minimum default");
    assert_eq!(app.get_maximum(), f32::MAX, "maximum default");
    let weak = app.as_weak();
    let events = Rc::new(RefCell::new(Vec::new()));
    let observed = events.clone();
    let reader = weak.clone();
    app.on_committed(move |value| {
        let stored = reader.unwrap().get_model();
        assert!(value.has_value && stored.has_value);
        assert_eq!(value.value, stored.value);
        observed.borrow_mut().push(value.value);
    });
    app.show()?;
    let result = Rc::new(RefCell::new(Ok(())));
    let reported = result.clone();
    let mut receipt = String::new();
    let mut phase = Phase::Prepare;
    let timer = slint::Timer::default();
    timer.start(
        slint::TimerMode::Repeated,
        Duration::from_millis(25),
        move || {
            let app = weak.unwrap();
            let result = (|| -> Result<bool, Error> {
                phase = match std::mem::replace(&mut phase, Phase::Prepare) {
                    Phase::Prepare => {
                        let Some(line) = cases.next() else {
                            std::fs::write(&destination, &receipt)?;
                            return Ok(true);
                        };
                        app.window()
                            .dispatch_event(WindowEvent::WindowActiveChanged(true));
                        app.invoke_focus_next();
                        events.borrow_mut().clear();
                        Phase::Edit(prepare(&app, &line)?)
                    }
                    Phase::Edit(row) => {
                        if receipt.is_empty() {
                            let frame = app.window().take_snapshot()?;
                            assert!(frame.width() > 0 && frame.height() > 0);
                        }
                        Phase::Observe(edit_and_commit(&app, row, &events))
                    }
                    // Blur commits via a Slint change handler between event turns.
                    Phase::Observe(sample) => {
                        let committed = committed_state(&app, &events, &sample.id);
                        app.invoke_focus_next();
                        Phase::Verify(sample, committed)
                    }
                    Phase::Verify(sample, committed) => {
                        finish(&app, sample, committed, &events, &mut receipt)?;
                        Phase::Prepare
                    }
                };
                Ok(false)
            })();
            if !matches!(result, Ok(false)) {
                *reported.borrow_mut() = result.map(|_| ());
                slint::quit_event_loop().unwrap();
            }
        },
    );
    slint::run_event_loop()?;
    result.replace(Ok(()))
}

struct Edit {
    id: String,
    text: String,
    enter: bool,
    whole_replacement: bool,
}

enum Phase {
    Prepare,
    Edit(Edit),
    Observe(Sample),
    Verify(Sample, Commit),
}

struct Sample {
    id: String,
    initial: SharedString,
    slider: SharedString,
    range: SharedString,
    draft: SharedString,
}

#[derive(Debug, PartialEq)]
struct Commit {
    text: SharedString,
    model: f32,
    events: Vec<f32>,
}

fn prepare(app: &WideIntegers, line: &str) -> Result<Edit, Error> {
    let fields: Vec<_> = line.split('\t').collect();
    let [id, locale, style, currency, grouping, initial, minimum, maximum, step, edit, trigger, maximum_digits, whole_replacement] =
        fields.as_slice()
    else {
        return Err(format!("invalid fixture row: {line}").into());
    };
    app.set_locale((*locale).into());
    app.set_options(NumericFormat {
        style: match *style {
            "decimal" => NumericFormatStyle::Decimal,
            "currency" => NumericFormatStyle::Currency,
            "percent" => NumericFormatStyle::Percent,
            _ => return Err(format!("unknown style: {style}").into()),
        },
        currency: (*currency).into(),
        use_grouping: grouping.parse()?,
        minimum_fraction_digits: -1,
        maximum_fraction_digits: maximum_digits.parse()?,
    });
    app.set_minimum(minimum.parse()?);
    app.set_maximum(maximum.parse()?);
    app.set_step(step.parse()?);
    app.set_model(NumericValue {
        has_value: true,
        value: initial.parse()?,
    });
    Ok(Edit {
        id: (*id).to_owned(),
        text: (*edit).to_owned(),
        enter: match *trigger {
            "enter" => true,
            "blur" => false,
            _ => return Err(format!("unknown trigger: {trigger}").into()),
        },
        whole_replacement: whole_replacement.parse()?,
    })
}

fn edit_and_commit(app: &WideIntegers, edit: Edit, events: &RefCell<Vec<f32>>) -> Sample {
    let id = edit.id;
    let initial_text = app.get_display();
    let slider = app.get_slider_display();
    let range = app.get_range_display();
    assert!(events.borrow().is_empty(), "{id}: host change callback");

    app.invoke_focus_editor();
    assert!(app.get_editor_focused(), "{id}: no editor focus");
    app.invoke_select_text();
    if edit.whole_replacement {
        key(app, SharedString::from(edit.text));
    } else {
        key(app, Key::Backspace);
        for character in edit.text.chars() {
            key(app, SharedString::from(character.to_string()));
        }
    }
    let draft = app.get_display();
    assert!(events.borrow().is_empty(), "{id}: early callback");
    if edit.enter {
        key(app, Key::Return);
        assert!(app.get_editor_focused(), "{id}: Enter changed focus");
    } else {
        app.invoke_focus_next();
        assert!(!app.get_editor_focused(), "{id}: blur stayed in editor");
    }
    Sample {
        id,
        initial: initial_text,
        slider,
        range,
        draft,
    }
}

fn committed_state(app: &WideIntegers, events: &RefCell<Vec<f32>>, id: &str) -> Commit {
    let model = app.get_model();
    assert!(model.has_value, "{id}: model became empty");
    Commit {
        text: app.get_display(),
        model: model.value,
        events: events.borrow().clone(),
    }
}

fn finish(
    app: &WideIntegers,
    sample: Sample,
    committed: Commit,
    events: &RefCell<Vec<f32>>,
    receipt: &mut String,
) -> Result<(), Error> {
    let Sample {
        id,
        initial,
        slider,
        range,
        draft,
    } = sample;
    assert_eq!(
        committed_state(app, events, &id),
        committed,
        "{id}: commit changed on departure"
    );
    let events = committed
        .events
        .iter()
        .map(|value| f64::from(*value).to_string())
        .collect::<Vec<_>>()
        .join(",");
    writeln!(
        receipt,
        "{id}\t{initial}\t{slider}\t{range}\t{draft}\t{}\t{}\t{events}",
        committed.text,
        f64::from(committed.model)
    )?;
    Ok(())
}

fn key(app: &WideIntegers, text: impl Into<SharedString>) {
    let text = text.into();
    app.window()
        .dispatch_event(WindowEvent::KeyPressed { text: text.clone() });
    app.window()
        .dispatch_event(WindowEvent::KeyReleased { text });
}
