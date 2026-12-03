use super::{capture, click, key, NotificationsWindow, ToastEntry, ToastVariant};
use slint::platform::Key;
use slint::{ComponentHandle, Model, Timer, VecModel};
use std::cell::{Cell, RefCell};
use std::collections::VecDeque;
use std::fs::{self, File};
use std::io::{self, Write};
use std::path::PathBuf;
use std::rc::Rc;
use std::time::{Duration, Instant};

const SAMPLES: &[u64] = &[0, 100, 200, 300, 400, 600];

fn publish(ui: &NotificationsWindow, keys: &[&str]) {
    let entries = keys
        .iter()
        .map(|key| {
            let (variant, message, action_label) = match *key {
                "lead" => (ToastVariant::Info, "Changes saved", "Undo"),
                "middle" => (ToastVariant::Positive, "Second message", ""),
                "old" => (ToastVariant::Negative, "Older message", ""),
                "new" => (ToastVariant::Neutral, "New message", ""),
                _ => unreachable!(),
            };
            ToastEntry {
                key: (*key).into(),
                variant,
                message: message.into(),
                action_label: action_label.into(),
                ..Default::default()
            }
        })
        .collect::<Vec<_>>();
    ui.set_toasts(Rc::new(VecModel::from(entries)).into());
}

fn show_all(ui: &NotificationsWindow) {
    ui.invoke_focus_toast(ui.get_toasts().row_data(0).unwrap().key);
    key(ui, Key::Tab);
    key(ui, Key::Return);
    assert!(ui.get_toast_expanded(), "Show all expands by keyboard");
}

fn focus(ui: &NotificationsWindow, expanded: bool, focused_key: &str) {
    assert_eq!(ui.get_toast_expanded(), expanded);
    assert!(ui.get_toast_focused());
    assert_eq!(ui.get_focused_key().as_str(), focused_key);
}

#[derive(Default)]
struct Events {
    actions: Cell<usize>,
    dismissals: Cell<usize>,
    outside: Cell<usize>,
}

impl Events {
    fn observe(ui: &NotificationsWindow) -> Rc<Self> {
        let events = Rc::new(Self::default());
        let observed = events.clone();
        ui.on_action(move |key| {
            assert_eq!(key.as_str(), "lead");
            observed.actions.set(observed.actions.get() + 1);
        });
        let observed = events.clone();
        ui.on_dismiss(move |_, _| observed.dismissals.set(observed.dismissals.get() + 1));
        let observed = events.clone();
        ui.on_outside_click(move || observed.outside.set(observed.outside.get() + 1));
        events
    }
}

fn undo(ui: &NotificationsWindow) {
    // The expanded lead spans the width cap (336 px) in this fixed-size fixture.
    click(ui, 744.0, 554.0);
}

#[derive(Clone, Copy)]
enum Step {
    Reset(bool),
    Expand,
    Escape,
    Arrival,
    RemoveLead,
    Undo(bool),
    Outside(bool),
    End {
        expanded: bool,
        key: &'static str,
        rows: usize,
    },
    Frame {
        name: &'static str,
        ms: u64,
    },
}

fn plan() -> VecDeque<(u64, Step)> {
    use Step::*;
    let mut steps = Vec::new();
    let mut start = 0;
    for reduced in [false, true] {
        for name in ["expand", "collapse", "arrival", "dismissal", "reversal"] {
            steps.push((start, Reset(reduced)));
            let expand = start + 650;
            steps.push((expand, Expand));
            let (transition, expanded, key, rows) = match name {
                "expand" => {
                    steps.push((expand + 150, Undo(false)));
                    steps.push((expand + 470, Undo(true)));
                    (expand, true, "lead", 3)
                }
                "collapse" => {
                    let collapse = expand + 650;
                    steps.push((collapse, Escape));
                    steps.push((collapse + 470, Outside(reduced)));
                    steps.push((collapse + 650, Outside(true)));
                    (collapse, false, "", 3)
                }
                "arrival" => {
                    steps.push((expand + 120, Arrival));
                    (expand + 120, true, "lead", 4)
                }
                "dismissal" => {
                    let collapse = expand + 650;
                    steps.push((collapse, Escape));
                    steps.push((collapse + 120, RemoveLead));
                    (collapse + 120, false, "", 2)
                }
                "reversal" => {
                    steps.push((expand + 120, Escape));
                    (expand + 120, false, "", 3)
                }
                _ => unreachable!(),
            };
            if matches!(name, "arrival" | "dismissal" | "reversal") {
                let before = match name {
                    "arrival" => "arrival-before",
                    "dismissal" => "dismissal-before",
                    _ => "reversal-before",
                };
                let mutation = steps.pop().unwrap();
                steps.push((
                    transition,
                    Frame {
                        name: before,
                        ms: 120,
                    },
                ));
                steps.push(mutation);
            }
            for &ms in SAMPLES {
                steps.push((transition + ms, Frame { name, ms }));
            }
            steps.push((
                transition + 690,
                End {
                    expanded,
                    key,
                    rows,
                },
            ));
            start = transition + 750;
        }
    }
    steps.sort_by_key(|(time, _)| *time);
    steps.into()
}

struct Capture {
    clock: Instant,
    origin: Instant,
    scheduled_origin: u64,
    output: PathBuf,
    index: File,
    steps: VecDeque<(u64, Step)>,
    events: Rc<Events>,
    passed: Rc<Cell<bool>>,
}

impl Capture {
    fn step(&mut self, ui: &NotificationsWindow, scheduled_time: u64, step: Step) {
        match step {
            Step::Reset(reduced) => {
                ui.set_toasts(Default::default());
                ui.set_reduced(reduced);
                publish(ui, &["lead", "middle", "old"]);
            }
            Step::Expand => {
                self.origin = Instant::now();
                self.scheduled_origin = scheduled_time;
                show_all(ui);
                focus(ui, true, "lead");
            }
            Step::Escape => {
                self.origin = Instant::now();
                self.scheduled_origin = scheduled_time;
                key(ui, Key::Escape);
                focus(ui, false, "");
            }
            Step::Arrival | Step::RemoveLead => {
                self.origin = Instant::now();
                self.scheduled_origin = scheduled_time;
                if matches!(step, Step::Arrival) {
                    publish(ui, &["new", "lead", "middle", "old"]);
                } else {
                    publish(ui, &["middle", "old"]);
                }
            }
            Step::Undo(allowed) => {
                let before = self.events.actions.get();
                undo(ui);
                assert_eq!(self.events.actions.get() - before, usize::from(allowed));
                self.probe(ui, "undo", allowed);
            }
            Step::Outside(allowed) => {
                let before = self.events.outside.get();
                click(ui, 10.0, 10.0);
                assert_eq!(self.events.outside.get() - before, usize::from(allowed));
                self.probe(ui, "outside", allowed);
            }
            Step::End {
                expanded,
                key,
                rows,
            } => {
                focus(ui, expanded, key);
                assert_eq!(ui.get_toasts().row_count(), rows);
                assert_eq!(self.events.dismissals.get(), 0);
            }
            Step::Frame { name, ms } => {
                let mode = if ui.get_reduced() {
                    "reduced"
                } else {
                    "normal"
                };
                let elapsed = self.origin.elapsed().as_millis();
                let file = format!("{mode}-{name}-{ms}");
                writeln!(
                    self.index,
                    "{file}\t{ms}\t{elapsed}\t{}\t{}\t{}\t{}\t{}",
                    ui.get_toast_expanded(),
                    ui.get_toast_focused(),
                    ui.get_focused_key(),
                    ui.get_toasts().row_count(),
                    self.events.actions.get()
                )
                .unwrap();
                capture(ui, &self.output, &file);
            }
        }
    }

    fn probe(&mut self, ui: &NotificationsWindow, name: &str, allowed: bool) {
        let mode = if ui.get_reduced() {
            "reduced"
        } else {
            "normal"
        };
        println!(
            "{mode}: {name} allowed={allowed} at {} ms",
            self.origin.elapsed().as_millis()
        );
    }
}

fn advance(ui: slint::Weak<NotificationsWindow>, capture: Rc<RefCell<Capture>>) {
    let Some((when, step)) = capture.borrow_mut().steps.pop_front() else {
        capture.borrow().passed.set(true);
        println!("fixture: Show all endpoints, interruption, focus and pointer shield in both motion modes");
        slint::quit_event_loop().unwrap();
        return;
    };
    let scheduled_origin = capture.borrow().scheduled_origin;
    let delay = {
        let capture = capture.borrow();
        if matches!(step, Step::Frame { .. } | Step::Undo(_) | Step::Outside(_)) {
            Duration::from_millis(when - scheduled_origin).saturating_sub(capture.origin.elapsed())
        } else {
            Duration::from_millis(when).saturating_sub(capture.clock.elapsed())
        }
    };
    Timer::single_shot(delay, move || {
        let result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            capture.borrow_mut().step(&ui.unwrap(), when, step);
        }));
        if result.is_ok() {
            advance(ui, capture);
        } else {
            slint::quit_event_loop().unwrap();
        }
    });
}

pub(super) fn run(ui: &NotificationsWindow, output: PathBuf) -> io::Result<Rc<Cell<bool>>> {
    fs::create_dir_all(&output)?;
    let mut index = File::create(output.join("frames.tsv"))?;
    writeln!(
        index,
        "frame\trequested_ms\telapsed_ms\texpanded\tfocus_within\tfocused_key\trows\tactions"
    )?;
    ui.set_capture_mode(true);
    ui.set_stack_motion_mode(true);
    let passed = Rc::new(Cell::new(false));
    let capture = Capture {
        clock: Instant::now(),
        origin: Instant::now(),
        scheduled_origin: 0,
        output,
        index,
        steps: plan(),
        events: Events::observe(ui),
        passed: passed.clone(),
    };
    advance(ui.as_weak(), Rc::new(RefCell::new(capture)));
    Ok(passed)
}

#[cfg(test)]
#[test]
fn external_models_and_stack_motion_preserve_focus_and_pointer_lifetime() {
    fn elapse(ms: u64) {
        i_slint_backend_testing::mock_elapsed_time(Duration::from_millis(ms));
        slint::platform::update_timers_and_animations();
    }

    i_slint_backend_testing::init_integration_test_with_mock_time();
    // The testing backend can only be initialized once per test process.
    super::host_updates::external_models_reconcile_focus_and_release_the_clock_without_dismissals();
    let ui = NotificationsWindow::new().unwrap();
    ui.set_capture_mode(true);
    ui.set_stack_motion_mode(true);
    ui.show().unwrap();
    let events = Events::observe(&ui);
    for reduced in [false, true] {
        ui.set_toasts(Default::default());
        elapse(2);
        ui.set_reduced(reduced);
        publish(&ui, &["lead", "middle", "old"]);
        elapse(650);
        show_all(&ui);
        focus(&ui, true, "lead");
        elapse(120);
        let before = events.actions.get();
        undo(&ui);
        assert_eq!(events.actions.get(), before);
        publish(&ui, &["new", "lead", "middle", "old"]);
        elapse(2);
        focus(&ui, true, "lead");
        elapse(450);
        click(&ui, 744.0, 490.0);
        assert_eq!(events.actions.get(), before + 1);
        key(&ui, Key::Escape);
        focus(&ui, false, "");

        let outside = events.outside.get();
        elapse(390);
        click(&ui, 10.0, 10.0);
        assert_eq!(events.outside.get(), outside);
        elapse(40);
        click(&ui, 10.0, 10.0);
        assert_eq!(events.outside.get(), outside + usize::from(reduced));
        elapse(200);
        click(&ui, 10.0, 10.0);
        assert_eq!(events.outside.get(), outside + usize::from(reduced) + 1);

        show_all(&ui);
        elapse(120);
        key(&ui, Key::Escape);
        focus(&ui, false, "");
        publish(&ui, &["lead", "middle", "old"]);
        elapse(2);
        focus(&ui, false, "");
        elapse(650);
        assert_eq!(events.dismissals.get(), 0);
    }
}
