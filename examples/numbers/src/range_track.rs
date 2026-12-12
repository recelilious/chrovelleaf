// SPDX-License-Identifier: Apache-2.0
use crate::{NumericRange, RangeTrackProbe};
use i_slint_backend_testing::ElementHandle;
use i_slint_core::accessibility::AccessibleStringProperty;
use i_slint_core::window::WindowInner;
use slint::platform::{update_timers_and_animations, PointerEventButton, WindowEvent};
use slint::{ComponentHandle, LogicalPosition};
use std::cell::RefCell;
use std::fs;
use std::path::{Path, PathBuf};
use std::rc::Rc;
use std::time::Duration;

type Result = std::result::Result<(), Box<dyn std::error::Error>>;

fn values<const N: usize>(column: &str) -> [f32; N] {
    column
        .split(',')
        .map(|value| value.parse().expect("range-track number"))
        .collect::<Vec<_>>()
        .try_into()
        .expect("range-track number count")
}

fn range([start, end]: [f32; 2]) -> NumericRange {
    NumericRange { start, end }
}

fn pair(value: &NumericRange) -> String {
    format!("{},{}", value.start, value.end)
}

fn center(thumb: &ElementHandle) -> LogicalPosition {
    let position = thumb.absolute_position();
    let size = thumb.size();
    LogicalPosition::new(position.x + size.width / 2., position.y + size.height / 2.)
}

fn focused_name(app: &RangeTrackProbe) -> slint::SharedString {
    WindowInner::from_pub(app.window())
        .focus_item
        .borrow()
        .upgrade()
        .and_then(|item| item.accessible_string_property(AccessibleStringProperty::Label))
        .unwrap_or_default()
}

fn verify(app: &RangeTrackProbe, output: Option<&Path>) -> Result {
    let window = app.window();
    window.dispatch_event(WindowEvent::WindowActiveChanged(true));
    let events = Rc::new(RefCell::new(Vec::new()));
    let changes = events.clone();
    let handle = app.as_weak();
    app.on_range_changed(move |value| {
        assert_eq!(
            handle.unwrap().get_interval(),
            value,
            "model before changed"
        );
        changes
            .borrow_mut()
            .push(format!("change:{}", pair(&value)));
    });
    let releases = events.clone();
    let handle = app.as_weak();
    app.on_range_ended(move |value| {
        assert_eq!(
            handle.unwrap().get_interval(),
            value,
            "model before change-ended"
        );
        releases.borrow_mut().push(format!("end:{}", pair(&value)));
    });
    let lower = ElementHandle::find_by_accessible_label(app, "Interval Minimum")
        .next()
        .unwrap();
    let upper = ElementHandle::find_by_accessible_label(app, "Interval Maximum")
        .next()
        .unwrap();
    let mut trace = String::new();
    let mut observations = 0;
    for case in include_str!("../range-track-cases.tsv").lines() {
        let [id, axis, _kind, grid, initial, down_point, move_point, offset, cross, owner, down, last]: [&str; 12] =
            case.split('\t').collect::<Vec<_>>().try_into().expect("range-track case");
        let [minimum, maximum, step] = values(grid);
        let initial = range(values(initial));
        let down = range(values(down));
        let last = range(values(last));
        app.set_minimum(minimum);
        app.set_maximum(maximum);
        app.set_step(step);
        app.set_reverse(axis == "rtl");
        app.set_vertical(axis == "vertical");
        app.set_interval(range([minimum, maximum]));
        update_timers_and_animations();
        let start = center(&lower);
        let end = center(&upper);
        match axis {
            "ltr" => assert!(start.x < end.x && start.y == end.y, "{id} rail direction"),
            "rtl" => assert!(start.x > end.x && start.y == end.y, "{id} rail direction"),
            "vertical" => assert!(start.y > end.y && start.x == end.x, "{id} rail direction"),
            _ => unreachable!("unknown track axis"),
        }
        let offset: f32 = offset.parse()?;
        let point = |percent: f32, cross: f32| {
            let ratio = percent / 100.;
            if axis == "vertical" {
                LogicalPosition::new(
                    start.x + cross,
                    start.y + (end.y - start.y) * ratio - offset,
                )
            } else {
                let dx = end.x - start.x;
                LogicalPosition::new(start.x + dx * ratio + dx.signum() * offset, start.y + cross)
            }
        };
        app.invoke_focus_outside();
        app.set_interval(initial.clone());
        update_timers_and_animations();
        assert_eq!(focused_name(app), "Outside", "{id} starting focus");
        assert!(events.borrow().is_empty(), "{id} host changes");

        let mut expected = Vec::new();
        let mut observe = |phase, model: &NumericRange, expected: &[String]| {
            update_timers_and_animations();
            let focus = focused_name(app);
            let actual = if focus == "Interval Minimum" {
                "lower"
            } else if focus == "Interval Maximum" {
                "upper"
            } else {
                "outside"
            };
            assert_eq!(app.get_interval(), *model, "{id}/{phase} range");
            assert_eq!(actual, owner, "{id}/{phase} focus");
            assert_eq!(&*events.borrow(), expected, "{id}/{phase} callbacks");
            trace.push_str(&format!(
                "{id}\t{phase}\t{actual}\t{}\t{}\n",
                pair(model),
                events.borrow().join(";")
            ));
            observations += 1;
        };
        let mut position = point(down_point.parse()?, 0.);
        window.dispatch_event(WindowEvent::PointerMoved { position });
        window.dispatch_event(WindowEvent::PointerPressed {
            position,
            button: PointerEventButton::Left,
        });
        if down != initial {
            expected.push(format!("change:{}", pair(&down)));
        }
        observe("press", &down, &expected);
        if move_point != "-" {
            position = point(move_point.parse()?, cross.parse()?);
            window.dispatch_event(WindowEvent::PointerMoved { position });
            if last != down {
                expected.push(format!("change:{}", pair(&last)));
            }
            observe("move", &last, &expected);
        }
        window.dispatch_event(WindowEvent::PointerReleased {
            position,
            button: PointerEventButton::Left,
        });
        expected.push(format!("end:{}", pair(&last)));
        observe("release", &last, &expected);
        events.borrow_mut().clear();
    }
    if let Some(output) = output {
        fs::create_dir_all(output)?;
        fs::write(output.join("native-range-track.tsv"), trace)?;
    }
    println!("fixture: {observations} RangeSlider track and thumb checkpoints");
    Ok(())
}

pub fn run(output: Option<PathBuf>, frameless: bool, isolated: bool) -> Result {
    let app = RangeTrackProbe::new()?;
    app.set_frameless(frameless);
    app.show()?;
    if isolated {
        return verify(&app, output.as_deref());
    }
    let handle = app.as_weak();
    slint::Timer::single_shot(Duration::from_millis(1200), move || {
        slint::invoke_from_event_loop(move || {
            verify(&handle.unwrap(), output.as_deref()).unwrap();
            // Let the backend present the changed state and report its frame
            // before the short-lived consumer exits.
            slint::Timer::single_shot(Duration::from_millis(1200), || {
                slint::quit_event_loop().unwrap()
            });
        })
        .unwrap();
    });
    slint::run_event_loop()?;
    Ok(())
}
