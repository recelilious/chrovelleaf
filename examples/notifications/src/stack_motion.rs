use super::{click, key, write_snapshot, NotificationsWindow, ToastEntry, ToastVariant};
use slint::platform::Key;
use slint::{ComponentHandle, Model, Rgba8Pixel, SharedPixelBuffer, Timer, VecModel};
use std::cell::{Cell, RefCell};
use std::collections::VecDeque;
use std::fs::{self, File};
use std::io::{self, Write};
use std::path::PathBuf;
use std::rc::Rc;
use std::sync::mpsc::{sync_channel, SyncSender};
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant};

const SAMPLES: &[u64] = &[0, 100, 200, 300, 400, 600];
const MIN_PREDECESSOR_PIXELS: usize = 320;
const MAX_PREDECESSOR_MS: u64 = 315;

fn predecessor_pixels(name: &str, image: &SharedPixelBuffer<Rgba8Pixel>) -> Option<usize> {
    // Inside each target row, away from its corners and the viewport edges.
    // These colors are absent from that band before the previous model update.
    let (top, bottom) = match name {
        "repeat-remove-before" => (546, 583),
        "replace-replacement-before" | "repeat-replacement-before" => (472, 508),
        _ => return None,
    };
    let width = image.width() as usize;
    assert_eq!((width, image.height()), (1320, 600));
    let bytes = image.as_bytes();
    let backdrop = i32::from(bytes[4 * (300 * width + 20)]);
    let mut count = 0;
    for y in top..bottom {
        let start = 4 * (y * width + 520);
        let end = 4 * (y * width + 800);
        for pixel in bytes[start..end].chunks_exact(4) {
            let (r, g, b) = (
                i32::from(pixel[0]),
                i32::from(pixel[1]),
                i32::from(pixel[2]),
            );
            let matches = match name {
                "repeat-remove-before" => {
                    // Blue #3b63fb fading over the gray scrim stays on the
                    // blue–scrim line. The neutral card darkens that blend.
                    (backdrop - r) * 192 - (b - r) * (backdrop - 59) >= 12 * 192
                        && g <= backdrop - 12
                }
                // The old green #05834e and the neutral backdrop have zero
                // projection here. Red contributes even through a crossfade.
                "replace-replacement-before" => (r - b) * 53 + (g - b) * 73 >= 14 * 126,
                // Blue #3b63fb contributes 40 green units per 192 blue
                // units above red. A green row adds green beyond that ratio.
                _ => (g - r) * 192 - (b - r) * 40 >= 18 * 192,
            };
            count += usize::from(matches);
        }
    }
    Some(count)
}

fn publish(ui: &NotificationsWindow, keys: &[&str]) {
    let entries = keys
        .iter()
        .map(|key| {
            let (variant, message, action_label) = match *key {
                "lead" => (ToastVariant::Info, "Changes saved", "Undo"),
                "middle" => (ToastVariant::Positive, "Second message", ""),
                "old" => (ToastVariant::Negative, "Older message", ""),
                "new" => (ToastVariant::Neutral, "New message", ""),
                "arrival" => (ToastVariant::Neutral, "Incoming message", "Archive"),
                "replacement" => (ToastVariant::Neutral, "Replacement message", "Review"),
                "repeat-replacement" => (ToastVariant::Positive, "Replacement message", "Review"),
                "edited-replacement" => (
                    ToastVariant::Neutral,
                    "Updated replacement message",
                    "Details",
                ),
                "new-details" => (ToastVariant::Positive, "New details message", "Details"),
                _ => unreachable!(),
            };
            ToastEntry {
                key: key.strip_prefix("edited-").unwrap_or(*key).into(),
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
    last_action: RefCell<(slint::SharedString, slint::SharedString)>,
    dismissals: Cell<usize>,
    outside: Cell<usize>,
}

impl Events {
    fn observe(ui: &NotificationsWindow) -> Rc<Self> {
        let events = Rc::new(Self::default());
        let observed = events.clone();
        let window = ui.as_weak();
        ui.on_action(move |key| {
            let entry = window
                .unwrap()
                .get_toasts()
                .iter()
                .find(|entry| entry.key == key)
                .expect("action key belongs to the live queue");
            *observed.last_action.borrow_mut() = (key, entry.action_label);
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
    click(ui, 714.0, 554.0);
}

#[derive(Clone, Copy)]
enum Step {
    Reset(bool),
    Expand,
    Escape,
    Publish(&'static [&'static str]),
    ReadPredecessor,
    Undo(bool),
    Outside(bool),
    PointerAction {
        label: &'static str,
        allowed: bool,
    },
    KeyboardAction {
        key: &'static str,
        label: &'static str,
    },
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
                    steps.push((expand + 120, Publish(&["new", "lead", "middle", "old"])));
                    (expand + 120, true, "lead", 4)
                }
                "dismissal" => {
                    let collapse = expand + 650;
                    steps.push((collapse, Escape));
                    steps.push((collapse + 120, Publish(&["middle", "old"])));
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

fn retention_plan() -> VecDeque<(u64, Step)> {
    const ARRIVAL: &[&str] = &["arrival", "lead", "middle", "old"];
    const REMOVE: &[&str] = &["middle", "old"];
    const REMOVE_MIDDLE: &[&str] = &["lead", "old"];
    const REPLACE: &[&str] = &["replacement", "lead", "old"];
    const REPEAT_REMOVE: &[&str] = &["arrival", "middle", "old"];
    const REPEAT_REPLACE: &[&str] = &["repeat-replacement", "arrival", "middle", "old"];
    const SCENARIOS: &[(&str, &str, &[&[&str]], &str)] = &[
        ("remove-remove", "remove-remove-before", &[REMOVE], ""),
        (
            "replace-remove",
            "replace-remove-before",
            &[REMOVE_MIDDLE],
            "lead",
        ),
        (
            "replace-replacement",
            "replace-replacement-before",
            &[REMOVE_MIDDLE, REPLACE],
            "lead",
        ),
        (
            "arrival-arrival",
            "arrival-arrival-before",
            &[ARRIVAL],
            "lead",
        ),
        (
            "repeat-arrival",
            "repeat-arrival-before",
            &[ARRIVAL],
            "lead",
        ),
        (
            "repeat-remove",
            "repeat-remove-before",
            &[ARRIVAL, REPEAT_REMOVE],
            "arrival",
        ),
        (
            "repeat-replacement",
            "repeat-replacement-before",
            &[ARRIVAL, REPEAT_REMOVE, REPEAT_REPLACE],
            "arrival",
        ),
    ];
    let mut steps = VecDeque::new();
    let mut start = 0;
    for reduced in [false, true] {
        for &(name, before, queue, key) in SCENARIOS {
            let expanded = name != "remove-remove";
            steps.push_back((start, Step::Reset(reduced)));
            start += 650;
            steps.push_back((start, Step::Expand));
            if !expanded {
                start += 650;
                steps.push_back((start, Step::Escape));
            }
            for (position, &entries) in queue.iter().enumerate() {
                start += 120;
                if position + 1 == queue.len() {
                    steps.push_back((
                        start,
                        Step::Frame {
                            name: before,
                            ms: 120,
                        },
                    ));
                }
                steps.push_back((start, Step::Publish(entries)));
                if position + 1 < queue.len() {
                    steps.push_back((start + 35, Step::ReadPredecessor));
                }
            }
            for ms in [0, 120, 260, 400, 520] {
                steps.push_back((start + ms, Step::Frame { name, ms }));
            }
            steps.push_back((
                start + 570,
                Step::End {
                    expanded,
                    key,
                    rows: queue.last().unwrap().len(),
                },
            ));
            start += 660;
        }
    }
    for reduced in [false, true] {
        use Step::{Escape, Expand, KeyboardAction, PointerAction, Publish, Reset};
        steps.extend([
            (start, Reset(reduced)),
            (start + 650, Expand),
            (start + 1150, Publish(&["replacement", "lead", "old"])),
            (
                start + 1700,
                PointerAction {
                    label: "Review",
                    allowed: true,
                },
            ),
            (
                start + 1750,
                Publish(&["edited-replacement", "lead", "old"]),
            ),
            (
                start + 1900,
                PointerAction {
                    label: "Review",
                    allowed: false,
                },
            ),
            (
                start + 1940,
                KeyboardAction {
                    key: "replacement",
                    label: "Details",
                },
            ),
            (start + 2400, Escape),
            (start + 3050, Reset(reduced)),
            (start + 3700, Expand),
            (
                start + 4250,
                PointerAction {
                    label: "Undo",
                    allowed: true,
                },
            ),
            (start + 4300, Publish(&["new-details", "middle", "old"])),
            (
                start + 4450,
                PointerAction {
                    label: "Undo",
                    allowed: false,
                },
            ),
            (
                start + 4490,
                KeyboardAction {
                    key: "new-details",
                    label: "Details",
                },
            ),
        ]);
        start += 5100;
    }
    steps
}

type CapturedFrame = (String, SharedPixelBuffer<Rgba8Pixel>);

struct Capture {
    clock: Instant,
    origin: Instant,
    scheduled_origin: u64,
    output: PathBuf,
    index: File,
    writer: Option<(SyncSender<CapturedFrame>, JoinHandle<()>)>,
    steps: VecDeque<(u64, Step)>,
    events: Rc<Events>,
    passed: Rc<Cell<bool>>,
    retention: bool,
}

impl Capture {
    fn step(&mut self, ui: &NotificationsWindow, scheduled_time: u64, step: Step) {
        match step {
            Step::Reset(reduced) => {
                if ui.get_toast_expanded() {
                    key(ui, Key::Escape);
                }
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
            Step::Publish(entries) => {
                self.origin = Instant::now();
                self.scheduled_origin = scheduled_time;
                publish(ui, entries);
            }
            Step::ReadPredecessor => {
                ui.window()
                    .take_snapshot()
                    .expect("render the preceding publication");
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
            Step::PointerAction { label, allowed } => {
                let before = self.events.actions.get();
                // The pre-edit click checks this coordinate against the live old affordance.
                click(ui, 714.0, 554.0);
                assert_eq!(
                    self.events.actions.get() - before,
                    usize::from(allowed),
                    "pointer {label}"
                );
                if allowed {
                    assert_eq!(self.events.last_action.borrow().1.as_str(), label);
                }
                self.probe(ui, &format!("pointer {label}"), allowed);
            }
            Step::KeyboardAction {
                key: toast_key,
                label,
            } => {
                let before = self.events.actions.get();
                ui.invoke_focus_toast(toast_key.into());
                key(ui, Key::Tab);
                key(ui, Key::Return);
                assert_eq!(self.events.actions.get(), before + 1, "keyboard {label}");
                let observed = self.events.last_action.borrow();
                assert_eq!(
                    (observed.0.as_str(), observed.1.as_str()),
                    (toast_key, label)
                );
                assert_eq!(self.events.dismissals.get(), 0);
                self.probe(ui, &format!("keyboard {label} {toast_key}"), true);
            }
            Step::End {
                expanded,
                key,
                rows,
            } => {
                focus(ui, expanded, key);
                assert_eq!(ui.get_toasts().row_count(), rows);
                assert_eq!(self.events.dismissals.get(), 0);
                if self.retention {
                    assert_eq!(self.events.actions.get(), 0);
                }
            }
            Step::Frame { name, ms } => {
                let mode = if ui.get_reduced() {
                    "reduced"
                } else {
                    "normal"
                };
                let elapsed = self.origin.elapsed().as_millis();
                let pixels = ui.window().take_snapshot().expect("render winit snapshot");
                if self.retention {
                    if let Some(witness) = predecessor_pixels(name, &pixels) {
                        if witness < MIN_PREDECESSOR_PIXELS {
                            let retry = self.origin.elapsed().as_millis() as u64 + 16;
                            if retry > MAX_PREDECESSOR_MS {
                                write_snapshot(
                                    &pixels,
                                    &self.output,
                                    &format!("rejected-{mode}-{name}-{elapsed}"),
                                );
                                panic!("{mode} {name} never painted the preceding publication before {MAX_PREDECESSOR_MS} ms ({witness} qualifying pixels)");
                            }
                            self.steps.push_front((self.scheduled_origin + retry, step));
                            return;
                        }
                        println!(
                            "{mode}: {name} painted {witness} predecessor pixels at {elapsed} ms"
                        );
                    }
                }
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
                self.writer
                    .as_ref()
                    .unwrap()
                    .0
                    .send((file, pixels))
                    .unwrap();
            }
        }
    }

    fn finish_writing(&mut self) -> bool {
        let (queue, writer) = self.writer.take().unwrap();
        drop(queue);
        writer.join().is_ok()
    }

    fn probe(&self, ui: &NotificationsWindow, name: &str, allowed: bool) {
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
        let mut capture = capture.borrow_mut();
        if capture.finish_writing() {
            capture.passed.set(true);
            if capture.retention {
                println!("fixture: retained paint after removal, replacement, arrival and repeated interruptions");
            } else {
                println!("fixture: Show all endpoints, interruption, focus and pointer shield in both motion modes");
            }
        }
        slint::quit_event_loop().unwrap();
        return;
    };
    let scheduled_origin = capture.borrow().scheduled_origin;
    let delay = {
        let capture = capture.borrow();
        if capture.retention && matches!(step, Step::Frame { ms: 0, .. }) {
            // Give the model tracker and paint transition one event-loop turn
            // before capturing the first software frame of this publication.
            Duration::from_millis(16)
        } else if matches!(step, Step::Frame { .. } | Step::Undo(_) | Step::Outside(_)) {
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
            capture.borrow_mut().finish_writing();
            slint::quit_event_loop().unwrap();
        }
    });
}

pub(super) fn run(
    ui: &NotificationsWindow,
    output: PathBuf,
    retention: bool,
) -> io::Result<Rc<Cell<bool>>> {
    fs::create_dir_all(&output)?;
    let mut index = File::create(output.join("frames.tsv"))?;
    writeln!(
        index,
        "frame\trequested_ms\telapsed_ms\texpanded\tfocus_within\tfocused_key\trows\tactions"
    )?;
    ui.set_capture_mode(true);
    ui.set_stack_motion_mode(true);
    let passed = Rc::new(Cell::new(false));
    // Keep full-frame disk writes off the event loop being timed.
    let (queue, frames) = sync_channel::<CapturedFrame>(4);
    let destination = output.clone();
    let writer = thread::spawn(move || {
        for (name, pixels) in frames {
            write_snapshot(&pixels, &destination, &name);
        }
    });
    let capture = Capture {
        clock: Instant::now(),
        origin: Instant::now(),
        scheduled_origin: 0,
        output,
        index,
        writer: Some((queue, writer)),
        steps: if retention { retention_plan() } else { plan() },
        events: Events::observe(ui),
        passed: passed.clone(),
        retention,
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

    fn action_center(ui: &NotificationsWindow, label: &str) -> (f32, f32) {
        let action = i_slint_backend_testing::ElementHandle::find_by_accessible_label(ui, label)
            .next()
            .expect("live button");
        let position = action.absolute_position();
        let size = action.size();
        (
            position.x + size.width / 2.0,
            position.y + size.height / 2.0,
        )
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
        click(&ui, 714.0, 490.0);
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

        // Remove an actionable card in place, then interrupt the exit with an
        // insertion while its passive copy is still painted.
        use i_slint_backend_testing::{AccessibleRole, ElementHandle, ElementQuery};
        let host = Rc::new(VecModel::from(ui.get_toasts().iter().collect::<Vec<_>>()));
        ui.set_toasts(host.clone().into());
        show_all(&ui);
        elapse(120);
        assert_eq!(
            ElementHandle::find_by_accessible_label(&ui, "Undo").count(),
            1
        );
        let undo_center = action_center(&ui, "Undo");
        host.remove(0);
        elapse(2);
        elapse(2);
        elapse(120);
        assert!(ElementHandle::find_by_accessible_label(&ui, "Undo")
            .next()
            .is_none());
        let layers = || {
            ElementQuery::from_root(&ui)
                .match_descendants()
                .match_inherits("ToastPaintLayer")
        };
        assert!(
            !layers().find_all().is_empty(),
            "passive exit layers remain painted"
        );
        assert!(layers()
            .match_descendants()
            .match_accessible_role(AccessibleRole::Button)
            .find_all()
            .is_empty());
        let actions = events.actions.get();
        click(&ui, undo_center.0, undo_center.1);
        assert_eq!(events.actions.get(), actions);
        host.insert(
            0,
            ToastEntry {
                key: "replacement".into(),
                message: "Replacement message".into(),
                action_label: "Review".into(),
                ..Default::default()
            },
        );
        elapse(2);
        elapse(2);
        elapse(120);
        assert!(ElementHandle::find_by_accessible_label(&ui, "Undo")
            .next()
            .is_none());
        assert_eq!(
            ElementHandle::find_by_accessible_label(&ui, "Review").count(),
            1
        );
        ui.invoke_focus_toast("replacement".into());
        key(&ui, Key::Tab);
        key(&ui, Key::Return);
        assert_eq!(events.actions.get(), actions + 1);
        assert_eq!(events.last_action.borrow().1.as_str(), "Review");
        elapse(190);
        assert!(
            !layers().find_all().is_empty(),
            "the previous retirement deadline cannot clear a new publication"
        );
        elapse(250);
        assert!(
            layers().find_all().is_empty(),
            "retirement releases its paint"
        );
        assert_eq!(events.dismissals.get(), 0);
        assert_eq!(events.actions.get(), actions + 1);

        // A replacement at the same index and length still publishes new paint.
        ui.invoke_focus_toast("replacement".into());
        let review_center = action_center(&ui, "Review");
        host.set_row_data(
            0,
            ToastEntry {
                key: "replacement".into(),
                message: "Unpainted intermediate edit".into(),
                action_label: "Transient action".into(),
                ..Default::default()
            },
        );
        host.set_row_data(
            0,
            ToastEntry {
                key: "replacement".into(),
                message: "Updated replacement message".into(),
                action_label: "Details".into(),
                ..Default::default()
            },
        );
        elapse(2);
        elapse(2);
        elapse(120);
        focus(&ui, true, "replacement");
        assert!(!layers().find_all().is_empty());
        assert!(ElementHandle::find_by_accessible_label(&ui, "Review")
            .next()
            .is_none());
        assert_eq!(
            ElementHandle::find_by_accessible_label(&ui, "Details").count(),
            1
        );
        assert!(
            ElementHandle::find_by_accessible_label(&ui, "Transient action")
                .next()
                .is_none()
        );
        click(&ui, review_center.0, review_center.1);
        assert_eq!(events.actions.get(), actions + 1);
        key(&ui, Key::Tab);
        key(&ui, Key::Return);
        assert_eq!(events.actions.get(), actions + 2);
        assert_eq!(events.last_action.borrow().1.as_str(), "Details");
        assert_eq!(events.dismissals.get(), 0);
    }
}
