use chrovelleaf::notifications::{DismissReason, Toast, ToastQueue, ToastVariant as QueueVariant};
use slint::platform::{Key, PointerEventButton, WindowEvent};
use slint::{ComponentHandle, LogicalPosition, Model, Timer, TimerMode, VecModel};
use std::cell::RefCell;
use std::error::Error;
use std::fs::{self, File};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::rc::Rc;
use std::time::{Duration, Instant};

slint::include_modules!();

struct Application {
    clock: Instant,
    queue: ToastQueue,
    next_key: usize,
    trace: Vec<String>,
    timer: Timer,
}

impl Default for Application {
    fn default() -> Self {
        Self {
            clock: Instant::now(),
            queue: ToastQueue::default(),
            next_key: 0,
            trace: Vec::new(),
            timer: Timer::default(),
        }
    }
}

type State = Rc<RefCell<Application>>;

fn variant(value: QueueVariant) -> ToastVariant {
    match value {
        QueueVariant::Neutral => ToastVariant::Neutral,
        QueueVariant::Info => ToastVariant::Info,
        QueueVariant::Positive => ToastVariant::Positive,
        QueueVariant::Negative => ToastVariant::Negative,
    }
}

fn publish(ui: &NotificationsWindow, state: &Application) {
    let model: Vec<_> = state
        .queue
        .entries()
        .map(|toast| ToastEntry {
            key: toast.key.as_str().into(),
            variant: variant(toast.variant),
            message: toast.message.as_str().into(),
            action_label: toast.action_label.as_str().into(),
            close_on_action: toast.close_on_action,
        })
        .collect();
    ui.set_toasts(Rc::new(VecModel::from(model)).into());
}

fn update_clock(ui: &NotificationsWindow, state: &State) {
    let deadline = {
        let mut state = state.borrow_mut();
        let elapsed = state.clock.elapsed();
        let expired = state.queue.advance(
            elapsed,
            ui.get_toast_expanded(),
            ui.get_toast_hovered(),
            ui.get_toast_focused(),
        );
        let changed = !expired.is_empty();
        for dismissed in expired {
            state
                .trace
                .push(format!("close {} timeout", dismissed.toast.key));
        }
        if changed {
            publish(ui, &state);
        }
        state.timer.stop();
        state
            .queue
            .next_deadline()
            .map(|deadline| deadline.saturating_sub(elapsed))
    };
    if let Some(delay) = deadline {
        let ui = ui.as_weak();
        let weak_state = Rc::downgrade(state);
        state
            .borrow()
            .timer
            .start(TimerMode::SingleShot, delay, move || {
                if let (Some(ui), Some(state)) = (ui.upgrade(), weak_state.upgrade()) {
                    update_clock(&ui, &state);
                }
            });
    }
}

fn post(ui: &NotificationsWindow, state: &State, toast: Toast) {
    update_clock(ui, state);
    {
        let mut state = state.borrow_mut();
        state.queue.push(toast).expect("unique toast key");
        publish(ui, &state);
    }
    update_clock(ui, state);
}

fn connect(ui: &NotificationsWindow) -> State {
    let state = State::default();
    let weak_ui = ui.as_weak();
    let context = Rc::clone(&state);
    ui.on_timer_context_changed(move || {
        if let Some(ui) = weak_ui.upgrade() {
            update_clock(&ui, &context);
        }
    });

    let weak_ui = ui.as_weak();
    let posting = Rc::clone(&state);
    ui.on_post(move |kind| {
        let Some(ui) = weak_ui.upgrade() else { return };
        let next = {
            let mut state = posting.borrow_mut();
            state.next_key += 1;
            state.next_key.to_string()
        };
        let mut toast = Toast {
            key: next,
            ..Toast::default()
        };
        match kind.as_str() {
            "timed" => {
                toast.variant = QueueVariant::Info;
                toast.message = "Changes saved".into();
                toast.timeout = Duration::from_secs(5);
            }
            "actionable" => {
                toast.variant = QueueVariant::Positive;
                toast.message = "Document archived".into();
                toast.action_label = "Undo".into();
                toast.close_on_action = true;
            }
            _ => {
                toast.variant = QueueVariant::Negative;
                toast.message = "This document could not be opened.".into();
            }
        }
        post(&ui, &posting, toast);
    });

    let actions = Rc::clone(&state);
    ui.on_action(move |key| actions.borrow_mut().trace.push(format!("action {key}")));

    let weak_ui = ui.as_weak();
    let dismissal = Rc::clone(&state);
    ui.on_dismiss(move |key, reason| {
        let Some(ui) = weak_ui.upgrade() else { return };
        update_clock(&ui, &dismissal);
        {
            let mut state = dismissal.borrow_mut();
            let (reason, label) = match reason {
                ToastDismissReason::CloseButton => (DismissReason::CloseButton, "close-button"),
                ToastDismissReason::Action => (DismissReason::Action, "action"),
            };
            if state.queue.dismiss(&key, reason).is_some() {
                state.trace.push(format!("close {key} {label}"));
                publish(&ui, &state);
            }
        }
        update_clock(&ui, &dismissal);
    });

    let weak_ui = ui.as_weak();
    let clearing = Rc::clone(&state);
    ui.on_clear(move || {
        if let Some(ui) = weak_ui.upgrade() {
            {
                let mut state = clearing.borrow_mut();
                state.queue.clear();
                state.trace.push("clear".into());
                publish(&ui, &state);
            }
            update_clock(&ui, &clearing);
        }
    });
    state
}

fn capture(ui: &NotificationsWindow, output: &Path, name: &str) {
    let pixels = ui.window().take_snapshot().expect("render winit snapshot");
    write_snapshot(&pixels, output, name);
}

fn write_snapshot(pixels: &slint::SharedPixelBuffer<slint::Rgba8Pixel>, output: &Path, name: &str) {
    let mut file = File::create(output.join(format!("{name}.rgba"))).unwrap();
    writeln!(file, "{} {}", pixels.width(), pixels.height()).unwrap();
    file.write_all(pixels.as_bytes()).unwrap();
}

fn toast_entry(key: &str, variant: ToastVariant) -> ToastEntry {
    ToastEntry {
        key: key.into(),
        variant,
        message: "Changes saved".into(),
        ..Default::default()
    }
}

#[derive(Default)]
struct VisualCase {
    name: String,
    dark: bool,
    rtl: bool,
    placement: ToastPlacement,
    entries: Vec<ToastEntry>,
    expanded: bool,
}

fn visual_cases() -> Vec<VisualCase> {
    let variants = [
        ("neutral", ToastVariant::Neutral),
        ("info", ToastVariant::Info),
        ("positive", ToastVariant::Positive),
        ("negative", ToastVariant::Negative),
    ];
    let mut cases = Vec::new();
    for (scheme, dark) in [("light", false), ("dark", true)] {
        cases.push(VisualCase {
            name: format!("alerts-{scheme}"),
            dark,
            ..Default::default()
        });
        cases.extend(variants.map(|(id, variant)| VisualCase {
            name: format!("toast-{id}-{scheme}"),
            dark,
            entries: vec![toast_entry(id, variant)],
            ..Default::default()
        }));
    }
    for (id, placement, rtl) in [
        ("top", ToastPlacement::Top, false),
        ("top-end", ToastPlacement::TopEnd, false),
        ("bottom-end", ToastPlacement::BottomEnd, false),
        ("rtl-bottom-end", ToastPlacement::BottomEnd, true),
    ] {
        cases.push(VisualCase {
            name: format!("toast-{id}"),
            placement,
            rtl,
            entries: vec![toast_entry(id, ToastVariant::Info)],
            ..Default::default()
        });
    }
    let entries = vec![
        toast_entry("lead", ToastVariant::Info),
        toast_entry("middle", ToastVariant::Neutral),
        toast_entry("old", ToastVariant::Negative),
    ];
    cases.push(VisualCase {
        name: "toast-stack".into(),
        entries: entries.clone(),
        ..Default::default()
    });
    cases.push(VisualCase {
        name: "toast-expanded".into(),
        entries,
        expanded: true,
        ..Default::default()
    });
    cases
}

fn apply_case(ui: &NotificationsWindow, case: &VisualCase) {
    ui.set_dark(case.dark);
    ui.set_rtl(case.rtl);
    ui.set_placement(case.placement);
    ui.set_toasts(Rc::new(VecModel::from(case.entries.clone())).into());
    if case.expanded {
        ui.invoke_open_notifications();
    }
    ui.window().request_redraw();
}

fn render_captures(ui: &NotificationsWindow, output: PathBuf) -> Rc<std::cell::Cell<bool>> {
    fs::create_dir_all(&output).unwrap();
    ui.set_capture_mode(true);
    let cases = visual_cases();
    apply_case(ui, &cases[0]);
    let weak = ui.as_weak();
    let timer = Rc::new(Timer::default());
    let stop = timer.clone();
    let step = std::cell::Cell::new(0);
    let settling_checks = std::cell::Cell::new(0);
    let passed = Rc::new(std::cell::Cell::new(false));
    let verdict = passed.clone();
    timer.start(TimerMode::Repeated, Duration::from_millis(550), move || {
        let ui = weak.unwrap();
        let index = step.get();
        if ui.window().has_active_animations() {
            settling_checks.set(settling_checks.get() + 1);
            if settling_checks.get() < 8 {
                return;
            }
            eprintln!("animations did not settle for {}", cases[index].name);
            stop.stop();
            slint::quit_event_loop().unwrap();
            return;
        }
        settling_checks.set(0);
        if index == 0 {
            println!(
                "fixture: winit notifications, scale {}",
                ui.window().scale_factor()
            );
        }
        capture(&ui, &output, &cases[index].name);
        if let Some(next) = cases.get(index + 1) {
            apply_case(&ui, next);
        } else {
            verdict.set(true);
            stop.stop();
            slint::quit_event_loop().unwrap();
        }
        step.set(index + 1);
    });
    passed
}
fn key(ui: &NotificationsWindow, text: impl Into<slint::SharedString>) {
    let text = text.into();
    ui.window()
        .dispatch_event(WindowEvent::KeyPressed { text: text.clone() });
    ui.window()
        .dispatch_event(WindowEvent::KeyReleased { text });
}

fn move_pointer(ui: &NotificationsWindow, x: f32, y: f32) {
    ui.window().dispatch_event(WindowEvent::PointerMoved {
        position: LogicalPosition::new(x, y),
    });
}

fn click(ui: &NotificationsWindow, x: f32, y: f32) {
    let position = LogicalPosition::new(x, y);
    ui.window().dispatch_event(WindowEvent::PointerPressed {
        position,
        button: PointerEventButton::Left,
    });
    ui.window().dispatch_event(WindowEvent::PointerReleased {
        position,
        button: PointerEventButton::Left,
    });
}

fn exercise(ui: &NotificationsWindow, state: &State) -> Rc<std::cell::Cell<bool>> {
    let weak = ui.as_weak();
    let state = state.clone();
    let timer = Rc::new(Timer::default());
    let stop = timer.clone();
    let step = std::cell::Cell::new(0);
    let passed = Rc::new(std::cell::Cell::new(false));
    let verdict = passed.clone();
    timer.start(TimerMode::Repeated, Duration::from_millis(550), move || {
        let ui = weak.unwrap();
        let window = ui.window();
        let position = window.size().to_logical(window.scale_factor());
        let mx = position.width / 2.0;
        let my = position.height - 46.0;
        let result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| match step.get() {
            0 => {
                assert!(ui.get_inline_focused(), "inline alert receives its requested initial focus");
                key(&ui, Key::Tab);
                assert!(!ui.get_inline_focused(), "Tab leaves the alert root");
                ui.invoke_post("timed".into());
            }
            1 => move_pointer(&ui, mx, my),
            2 => {
                assert!(ui.get_toast_hovered(), "toast hover pauses the timer");
                assert!(state.borrow().queue.next_deadline().is_none());
                key(&ui, Key::F6);
            }
            3 => {
                assert!(ui.get_toast_focused(), "F6 focuses the named toast region");
                move_pointer(&ui, 1.0, 1.0);
            }
            4 => {
                assert!(!ui.get_toast_hovered());
                assert!(state.borrow().queue.next_deadline().is_none(), "focus holds the timer after hover ends");
                key(&ui, Key::F6);
            }
            5 => {
                assert!(state.borrow().queue.next_deadline().is_some());
                ui.invoke_post("actionable".into());
            }
            6 => {
                assert_eq!(ui.get_toasts().row_count(), 2);
                click(&ui, mx, my - 20.0);
            }
            7 => {
                assert!(ui.get_toast_expanded(), "primary click expands the queue");
                assert_eq!(ui.get_focused_key().as_str(), "2");
                key(&ui, Key::Escape);
            }
            8 => {
                assert!(!ui.get_toast_expanded(), "Escape collapses the queue");
                ui.invoke_focus_toast("2".into());
            }
            9 => {
                key(&ui, Key::Tab);
                key(&ui, Key::Tab);
                key(&ui, Key::Space);
            }
            10 => {
                assert_eq!(&state.borrow().trace, &["action 2", "close 2 action"]);
                assert_eq!(ui.get_toasts().row_count(), 1);
                ui.invoke_post("notice".into());
                ui.invoke_open_notifications();
            }
            11 => {
                assert!(ui.get_toast_expanded());
                click(&ui, 2.0, 2.0);
            }
            12 => {
                assert!(!ui.get_toast_expanded(), "scrim click collapses the queue");
                ui.invoke_open_notifications();
            }
            13 => ui.invoke_clear(),
            14 => {
                assert!(!ui.get_toast_expanded());
                assert_eq!(ui.get_toasts().row_count(), 0);
                assert_eq!(&state.borrow().trace, &["action 2", "close 2 action", "clear"]);
                ui.invoke_focus_outside();
                ui.invoke_post("timed".into());
            }
            15..=23 => {}
            24 => {
                assert_eq!(ui.get_toasts().row_count(), 0, "the resumed window timer expires");
                assert_eq!(&state.borrow().trace, &["action 2", "close 2 action", "clear", "close 4 timeout"]);
                verdict.set(true);
                println!("fixture: notifications autofocus, hover/focus timer pause, F6, expand, Escape, action-before-close, scrim, clear, timed expiry");
                stop.stop();
                slint::quit_event_loop().unwrap();
            }
            _ => unreachable!(),
        }));
        if result.is_err() {
            stop.stop();
            slint::quit_event_loop().unwrap();
        }
        step.set(step.get() + 1);
    });
    passed
}

fn main() -> Result<(), Box<dyn Error>> {
    let args: Vec<_> = std::env::args_os().skip(1).collect();
    let ui = NotificationsWindow::new()?;
    let state = connect(&ui);
    let mut fixture_status = None;
    match args.as_slice() {
        [] => ui.set_reduced(false),
        [mode] if mode == "--exercise" => fixture_status = Some(exercise(&ui, &state)),
        [mode, output] if mode == "--capture" => {
            fixture_status = Some(render_captures(&ui, output.into()))
        }
        [mode, output] if mode == "--stack-motion" || mode == "--stack-retention" => {
            fixture_status = Some(stack_motion::run(&ui, output.into(), mode == "--stack-retention")?)
        }
        [mode, announcement] if mode == "--accessibility" && (announcement == "assertive" || announcement == "polite") => {
            ui.set_capture_mode(true);
            ui.set_polite(announcement == "polite");
            ui.set_toasts(Rc::new(VecModel::from(vec![ToastEntry {
                key: "a11y".into(), message: "Document archived".into(), action_label: "Undo".into(),
                ..Default::default()
            }])).into());
        }
        _ => {
            return Err(
                "usage: chrovelleaf-notifications [--exercise | --capture DIRECTORY | --stack-motion DIRECTORY | --stack-retention DIRECTORY | --accessibility assertive|polite]".into(),
            )
        }
    }
    ui.run()?;
    if fixture_status.is_some_and(|status| !status.get()) {
        return Err("notification fixture did not pass".into());
    }
    Ok(())
}

mod stack_motion;

#[cfg(test)]
mod host_updates;
