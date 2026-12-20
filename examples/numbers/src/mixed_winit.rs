use crate::{
    fixture::{focus_fixture_item, mixed_paint_sample},
    window_input::bindings,
    NumericBehavior, NumericFocusModality, NumericValue,
};
use chrovelleaf::numeric_window_input::{winit, EventResult, WindowInput, WinitWindowAccessor};
use i_slint_backend_testing::ElementHandle;
use i_slint_core::{items::FocusReason, window::WindowInner};
use slint::{ComponentHandle, Timer, TimerMode};
use std::{
    cell::Cell,
    fs,
    io::Write,
    path::{Path, PathBuf},
    rc::Rc,
    time::Duration,
};
use winit::{
    event::{MouseButton, WindowEvent},
    keyboard::{Key, NamedKey},
    raw_window_handle::{HasWindowHandle, RawWindowHandle},
};

fn append(path: &Path, message: impl std::fmt::Display) {
    writeln!(
        fs::OpenOptions::new().append(true).open(path).unwrap(),
        "{message}"
    )
    .unwrap();
}

pub fn run(
    output: PathBuf,
    frameless: bool,
    retained: bool,
    dark: bool,
) -> Result<(), Box<dyn std::error::Error>> {
    fs::create_dir_all(&output)?;
    let log = output.join("winit-modality.log");
    let command = output.join("command.txt");
    fs::write(&log, "")?;
    fs::write(&command, "")?;
    let app = NumericBehavior::new()?;
    app.invoke_configure();
    app.set_focus_fixture(true);
    app.set_frameless(frameless);
    app.set_dark(dark);
    app.set_desktop_focus_fixture(retained);
    app.set_retained_sibling_fixture(retained);
    let mut state = WindowInput::default();
    let (modality, repeat) = bindings(state.state());
    app.set_window_modality(modality);
    app.set_window_stepper_repeat(repeat);
    let weak = app.as_weak();
    let event_log = log.clone();
    app.window().on_winit_window_event(move |window, event| {
        if let Some(app) = weak.upgrade() {
            let sibling = app.get_after_focused();
            match event {
                WindowEvent::CursorMoved { position, .. } => {
                    let (x, y) = (position.x, position.y);
                    append(&event_log, format_args!("cursor {x:.1} {y:.1} {sibling}"));
                }
                WindowEvent::KeyboardInput {
                    event,
                    is_synthetic,
                    ..
                } if event.logical_key == Key::Named(NamedKey::Escape) => {
                    let state = event.state;
                    append(
                        &event_log,
                        format_args!("escape {state:?} {is_synthetic} {sibling}"),
                    );
                }
                WindowEvent::KeyboardInput {
                    event,
                    is_synthetic,
                    ..
                } if retained && event.logical_key == Key::Named(NamedKey::Tab) => {
                    append(
                        &event_log,
                        format_args!("tab {:?} {is_synthetic}", event.state),
                    );
                }
                WindowEvent::MouseInput {
                    state,
                    button: MouseButton::Left,
                    ..
                } if retained => {
                    append(&event_log, format_args!("left {state:?}"));
                }
                _ => {}
            }
            let previous = state.state().pointer;
            let update = state.observe(window, event);
            app.set_stepper_key_replayed(state.stepper_key_replayed());
            if let Some(snapshot) = update {
                let (modality, repeat) = bindings(snapshot);
                app.set_pointer_restore_generation(state.pointer_restore_generation());
                app.set_window_modality(modality);
                app.set_window_stepper_repeat(repeat);
                if previous != snapshot.pointer {
                    append(&event_log, format_args!("modality {modality:?}"));
                }
            }
        }
        EventResult::Propagate
    });
    app.show()?;
    let weak = app.as_weak();
    let ready_log = log.clone();
    slint::spawn_local(async move {
        let app = weak.unwrap();
        let window = app
            .window()
            .winit_window()
            .await
            .expect("winit fixture window");
        let protocol = match window
            .window_handle()
            .expect("native fixture window")
            .as_raw()
        {
            RawWindowHandle::Wayland(_) => "wayland".into(),
            RawWindowHandle::Xlib(handle) => format!("x11 {:#x}", handle.window),
            RawWindowHandle::Xcb(handle) => format!("x11 {:#x}", handle.window),
            RawWindowHandle::Win32(_) => "win32".into(),
            other => format!("{other:?}"),
        };
        append(&ready_log, format_args!("protocol {protocol}"));
        append(&ready_log, "ready");
    })?;
    let target = ElementHandle::find_by_accessible_label(&app, "Amount")
        .next()
        .expect("Amount editor");
    let y = (target.absolute_position().y + target.size().height / 2.).round() as usize;

    if retained {
        return run_retained(&app, &output, command, y, dark);
    }

    // A timer lets the external witness ask the host to move focus without
    // injecting another input event that would change the window modality.
    let timer = Timer::default();
    let weak = app.as_weak();
    let mut last = 0;
    timer.start(TimerMode::Repeated, Duration::from_millis(16), move || {
        let Ok(message) = fs::read_to_string(&command) else {
            return;
        };
        let Some((id, action)) = message.trim().split_once(' ') else {
            return;
        };
        let Ok(id) = id.parse::<u32>() else { return };
        if id <= last {
            return;
        }
        let app = weak.unwrap();
        match action {
            "editor" => app.invoke_focus_number(),
            "sibling" => app.invoke_focus_after(),
            "sample" => {}
            _ => return,
        }
        last = id;
        let frame = app.window().take_snapshot().unwrap();
        let sample = |x| {
            let offset = (y * frame.width() as usize + x) * 4;
            &frame.as_bytes()[offset..offset + 3]
        };
        let stroke: Vec<_> = (11..16).filter(|x| sample(*x) == [75, 117, 255]).collect();
        assert!(
            stroke.is_empty() || stroke == [12, 13],
            "unexpected stroke {stroke:?}"
        );
        append(
            &log,
            format_args!(
                "sample {id} {:?} {} {} {}",
                app.get_window_modality(),
                app.get_number_focused(),
                app.get_after_focused(),
                stroke.len()
            ),
        );
    });
    slint::run_event_loop()?;
    Ok(())
}
fn run_retained(
    app: &NumericBehavior,
    output: &Path,
    command: PathBuf,
    y: usize,
    dark: bool,
) -> Result<(), Box<dyn std::error::Error>> {
    let window = app.window();
    let amount = focus_fixture_item(window, "Amount");
    let stepper = focus_fixture_item(window, "Increase Amount");
    let sliders = [
        ("slider", "Level"),
        ("lower", "Window Minimum"),
        ("upper", "Window Maximum"),
    ]
    .map(|(owner, label)| (owner, focus_fixture_item(window, label)));
    let points = output.join("points.tsv");
    fs::write(&points, "sibling\t460\t155\nblank\t580\t225\n")?;
    for (owner, label) in [("slider", "Level"), ("lower", "Window Minimum")] {
        let target = ElementHandle::find_by_accessible_label(app, label)
            .next()
            .expect("slider target");
        let position = target.absolute_position();
        let size = target.size();
        let x = (position.x + size.width / 2.).round() as i32;
        let y = (position.y + size.height / 2.).round() as i32;
        append(&points, format_args!("{owner}\t{x}\t{y}"));
    }

    let counters = Rc::new(Cell::new((0, 0)));
    let changes = counters.clone();
    app.on_number_event(move |_| changes.set((changes.get().0 + 1, changes.get().1)));
    let accepted = counters.clone();
    app.on_reentrant_sibling_focused(move |focused| {
        assert!(focused, "synchronous sibling callback must start focused");
        accepted.set((accepted.get().0, accepted.get().1 + 1));
    });
    let samples = output.join("retained-siblings.tsv");
    fs::write(
        &samples,
        "id\towner\tring\tborder\tdraft\tvalue\tchanges\taccepted\n",
    )?;
    let timer = Timer::default();
    let weak = app.as_weak();
    let mut previous = 0;
    timer.start(TimerMode::Repeated, Duration::from_millis(16), move || {
        let Ok(message) = fs::read_to_string(&command) else {
            return;
        };
        let Some((id, action)) = message.trim().split_once(' ') else {
            return;
        };
        let Ok(id) = id.parse::<u32>() else { return };
        if id <= previous {
            return;
        }
        let app = weak.unwrap();
        let window = app.window();
        let inner = WindowInner::from_pub(window);
        match action {
            "reset" => {
                app.set_reentrant_outside_action("".into());
                app.set_disabled(false);
                app.set_number(NumericValue {
                    has_value: true,
                    value: 3.,
                });
                app.set_window_modality(NumericFocusModality::Keyboard);
                app.invoke_focus_before();
                app.invoke_clear_number_focus_paint();
                counters.set((0, 0));
            }
            "stepper" => {
                inner.set_focus_item(&stepper, true, FocusReason::Programmatic);
            }
            "editor" => app.invoke_focus_number(),
            "disable" => app.set_disabled(true),
            "enable" => app.set_disabled(false),
            "sibling" => app.invoke_focus_after(),
            "slider" => app.invoke_focus_slider(),
            "range" => app.invoke_focus_range(),
            "redirect" | "clear" => {
                app.set_reentrant_outside_action(action.into());
                app.invoke_focus_after();
                app.set_reentrant_outside_action("".into());
            }
            "notify" => app.invoke_clear_number_focus_paint(),
            "sample" => {}
            "quit" => {
                slint::quit_event_loop().unwrap();
            }
            _ => panic!("Unknown retained sibling action {action:?}"),
        }
        previous = id;
        let item = inner.focus_item.borrow().upgrade();
        let owner = if item.as_ref() == Some(&amount) {
            "editor"
        } else if item.as_ref() == Some(&stepper) {
            "stepper"
        } else if app.get_before_focused() {
            "before"
        } else if app.get_after_focused() {
            "sibling"
        } else if item.is_none() {
            "body"
        } else {
            sliders
                .iter()
                .find(|(_, slider)| item.as_ref() == Some(slider))
                .map_or("other", |(owner, _)| owner)
        };
        let frame = window
            .take_snapshot()
            .expect("render retained sibling frame");
        let (ring, border) = mixed_paint_sample(&frame, y, dark);
        let (changes, accepted) = counters.get();
        let draft = app.get_draft();
        let value = app.get_number().value;
        append(
            &samples,
            format_args!(
                "{id}\t{owner}\t{ring}\t{border}\t{draft}\t{value}\t{changes}\t{accepted}"
            ),
        );
    });
    slint::run_event_loop()?;
    Ok(())
}
