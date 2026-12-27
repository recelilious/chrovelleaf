// SPDX-License-Identifier: Apache-2.0
use crate::{
    fixture::{focus_fixture_item, mixed_paint_sample},
    NumericBehavior, NumericFocusModality,
};
use i_slint_backend_testing::ElementHandle;
use i_slint_core::{items::FocusReason, window::WindowInner};
use slint::{ComponentHandle, Timer, TimerMode};
use std::{
    fs,
    path::{Path, PathBuf},
    time::Duration,
};

type Result = std::result::Result<(), Box<dyn std::error::Error>>;

// The callback queue is normally sampled after the driver's round trip.
// For a held key we also need the value at the exact pre-dispatch edge.
struct HoldTrace {
    start: std::time::Instant,
    file: std::cell::RefCell<fs::File>,
    increase: std::cell::OnceCell<i_slint_core::item_tree::ItemWeak>,
}

impl HoldTrace {
    fn record(&self, app: &NumericBehavior, event: &str, value: f32) {
        use std::io::Write;
        let input = app.get_window_stepper_repeat();
        let increase = self.increase.get().and_then(|item| item.upgrade());
        let on_increase = increase.is_some()
            && WindowInner::from_pub(app.window())
                .focus_item
                .borrow()
                .upgrade()
                == increase;
        writeln!(
            self.file.borrow_mut(),
            "{}\t{}\t{}\t{}\t{}\t{}\t{}\t{}",
            self.start.elapsed().as_micros(),
            event,
            value,
            input.active,
            input.generation,
            app.get_before_focused(),
            on_increase,
            app.get_stepper_key_replayed(),
        )
        .expect("write stepper input edge");
    }
}

fn atomic_write(path: &Path, text: &str) -> std::io::Result<()> {
    let temporary = path.with_extension("writing");
    fs::write(&temporary, text)?;
    fs::rename(temporary, path)
}

pub fn run(
    output: PathBuf,
    dark: bool,
    window_input: bool,
    tab_blur: bool,
    frameless: bool,
    opaque_blank_surface: bool,
) -> Result {
    let app = NumericBehavior::new()?;
    app.invoke_configure();
    app.set_desktop_focus_fixture(true);
    app.set_focus_fixture(true);
    app.set_tab_blur_fixture(tab_blur);
    app.set_dark(dark);
    app.set_frameless(frameless);
    let retained = std::env::args_os().any(|flag| flag == "--retained-outline");
    let tab_origin = std::env::args_os().any(|flag| flag == "--tab-origin");
    let tab_scope = std::env::args_os().any(|flag| flag == "--tab-scope");
    app.set_tab_decoration(tab_scope);
    if tab_scope && !tab_origin {
        return Err("--tab-scope requires --tab-origin".into());
    }
    if tab_origin && (!window_input || !tab_blur || retained) {
        return Err("--tab-origin requires --window-input --tab-blur alone".into());
    }
    if retained && !window_input {
        return Err("--retained-outline requires --window-input".into());
    }
    app.set_retained_outline_integration(retained || tab_origin);
    if opaque_blank_surface {
        let channel = if dark { 17 } else { 255 };
        app.set_desktop_background(slint::Color::from_rgb_u8(channel, channel, channel).into());
    }
    let hold = if window_input && std::env::args_os().any(|flag| flag == "--record-hold") {
        Some(std::rc::Rc::new(HoldTrace {
            start: std::time::Instant::now(),
            file: std::cell::RefCell::new(fs::File::create(output.join("hold.tsv"))?),
            increase: Default::default(),
        }))
    } else {
        None
    };
    if window_input {
        #[cfg(feature = "window-input")]
        watch_window(&app, &output, hold.clone(), retained, tab_origin)?;
        #[cfg(not(feature = "window-input"))]
        return Err("Build the desktop fixture with --features fixture,window-input".into());
    }
    app.show()?;
    #[cfg(all(feature = "window-input", target_os = "linux"))]
    if window_input {
        use chrovelleaf::numeric_window_input::{
            winit::raw_window_handle::{HasWindowHandle, RawWindowHandle},
            WinitWindowAccessor,
        };
        let weak = app.as_weak();
        let output = output.clone();
        slint::spawn_local(async move {
            let app = weak.unwrap();
            let window = app
                .window()
                .winit_window()
                .await
                .expect("desktop fixture window");
            let protocol = match window
                .window_handle()
                .expect("native window handle")
                .as_raw()
            {
                RawWindowHandle::Wayland(_) => "wayland".into(),
                RawWindowHandle::Xlib(handle) => format!("x11 {:#x}", handle.window),
                RawWindowHandle::Xcb(handle) => format!("x11 {:#x}", handle.window),
                other => panic!("Unexpected desktop fixture window {other:?}"),
            };
            atomic_write(&output.join("protocol.txt"), &protocol)
                .expect("record native window handle");
        })?;
    }

    let amount = focus_fixture_item(app.window(), "Amount");
    let increase = focus_fixture_item(app.window(), "Increase Amount");
    if let Some(log) = &hold {
        log.increase.get_or_init(|| increase.downgrade());
    }
    let decrease = focus_fixture_item(app.window(), "Decrease Amount");
    let first = tab_blur.then(|| focus_fixture_item(app.window(), "First"));
    let last = tab_blur.then(|| focus_fixture_item(app.window(), "Last"));
    let center = |label| {
        let item = ElementHandle::find_by_accessible_label(&app, label)
            .next()
            .expect("numeric desktop fixture target");
        let (position, size) = (item.absolute_position(), item.size());
        [position.x + size.width / 2., position.y + size.height / 2.]
    };
    let editor = center("Amount");
    let y = editor[1].round() as usize;
    if tab_origin {
        atomic_write(
            &output.join("tab-origin.json"),
            &format!(r#"{{"pid":{},"enabled":true}}"#, std::process::id()),
        )?;
    }
    if retained {
        atomic_write(
            &output.join("retained-outline.json"),
            &format!(r#"{{"pid":{},"enabled":true}}"#, std::process::id()),
        )?;
    }
    atomic_write(
        &output.join("ready.json"),
        &format!(
            r#"{{"pid":{},"editor":{:?},"increase":{:?},"decrease":{:?},"label":[41,46],"before":[26,18],"after":[460,155],"blank":[580,225]}}"#,
            std::process::id(),
            editor,
            center("Increase Amount"),
            center("Decrease Amount")
        ),
    )?;

    let pending = std::rc::Rc::new(std::cell::RefCell::new(Vec::new()));
    let callback = pending.clone();
    let weak = app.as_weak();
    app.on_number_event(move |value| {
        if let Some(log) = &hold {
            log.record(&weak.unwrap(), "change", value.value);
        }
        callback.borrow_mut().push(value.value);
    });
    let timer = Timer::default();
    let weak = app.as_weak();
    let mut next = 0;
    timer.start(TimerMode::Repeated, Duration::from_millis(16), move || {
        let Ok(text) = fs::read_to_string(output.join(format!("{next}.req"))) else { return };
        let app = weak.unwrap();
        let window = app.window();
        let inner = WindowInner::from_pub(window);
        let action = text.trim();
        match action {
            "reset" | "reset-keyboard" => {
                app.set_tab_action("".into());
                app.set_tab_neighbor(false);
                app.set_tab_hide_field(false);
                app.set_disabled(false);
                app.set_number(crate::NumericValue { has_value: true, value: 3. });
                if !window_input {
                    app.set_window_modality(if action == "reset-keyboard" {
                        NumericFocusModality::Keyboard
                    } else { NumericFocusModality::Local });
                }
                app.invoke_focus_before();
                app.invoke_clear_number_focus_paint();
                pending.borrow_mut().clear();
            }
            "setup-stepper" => { inner.set_focus_item(&increase, true, FocusReason::Programmatic); }
            "setup-editor" => app.invoke_focus_number(),
            "insert" | "remove" | "hide" | "shortcut" if tab_origin => {
                app.set_tab_neighbor(action == "remove");
                app.set_tab_action(action.into());
            }
            "popup-cycle" if tab_origin => app.invoke_cycle_tab_popup(),
            "disable" => app.set_disabled(true),
            "enable" => app.set_disabled(false),
            "host-before" => app.invoke_focus_before(),
            "outside" => app.invoke_focus_after(),
            "outside-clear" => app.invoke_focus_after_then_clear(),
            "notify" => app.invoke_clear_number_focus_paint(),
            "sample" | "inactive" | "quit" => {}
            _ => panic!("Unknown desktop focus command {action:?}"),
        }
        if tab_scope && app.get_explicit_blurs() != 0 {
            assert_eq!(app.get_explicit_blurs(), 1, "Tab sent a second FocusOut to the cleared sibling");
        }
        if tab_scope && action == "outside-clear" {
            assert_eq!(app.get_explicit_blurs(), 1, "the sibling must actually blur");
        }
        let target = inner.focus_item.borrow().upgrade();
        let focus = if target.as_ref() == Some(&amount) { "editor" }
            else if target.as_ref() == Some(&increase) { "increase" }
            else if target.as_ref() == Some(&decrease) { "decrease" }
            else if app.get_before_focused() { "before" }
            else if app.get_after_focused() { "after" }
            else if target.is_some() && target == first { "first" }
            else if target.is_some() && target == last { "last" }
            else if target.is_none() { "body" }
            else { "other" };
        let (ring, border) = if action == "sample" {
            let frame = window.take_snapshot().expect("software focus frame");
            let (ring, border) = mixed_paint_sample(&frame, y, dark);
            (ring.to_string(), format!("[{border}]"))
        } else { ("null".into(), "null".into()) };
        let response = format!(r#"{{"focus":"{focus}","ring":{ring},"border":{border},"draft":{:?},"value":{},"disabled":{},"changes":{:?}}}"#,
            app.get_draft().as_str(), app.get_number().value, app.get_disabled(), pending.borrow().as_slice());
        if action == "sample" || action == "inactive" { pending.borrow_mut().clear(); }
        atomic_write(&output.join(format!("{next}.json")), &response).expect("write focus observation");
        next += 1;
        if action == "quit" { slint::quit_event_loop().unwrap(); }
    });
    slint::run_event_loop()?;
    Ok(())
}

#[cfg(feature = "window-input")]
fn watch_window(
    app: &NumericBehavior,
    output: &Path,
    hold: Option<std::rc::Rc<HoldTrace>>,
    retained: bool,
    tab_origin: bool,
) -> Result {
    use crate::window_input::bindings;
    use chrovelleaf::numeric_window_input::{
        winit::{
            event::{ElementState, WindowEvent},
            keyboard::{Key, NamedKey},
        },
        EventResult, WindowInput, WinitWindowAccessor,
    };
    use std::io::Write;

    let mut trace = fs::File::create(output.join("winit.log"))?;
    let mut state = WindowInput::default();
    let origin = tab_origin.then(|| crate::window_input::install_tab_origin(app));
    if std::env::args_os().any(|flag| flag == "--tab-scope") {
        let pending = origin.as_ref().expect("scope requires tab handoff").clone();
        let owner = app.as_weak();
        app.on_remember_before_clear(move || {
            if let Some(app) = owner.upgrade() {
                pending.remember_before_clear(app.window(), app.get_focus_generation());
            }
        });
    }
    let (modality, repeat) = bindings(state.state());
    app.set_window_modality(modality);
    app.set_window_stepper_repeat(repeat);
    let weak = app.as_weak();
    app.window().on_winit_window_event(move |window, event| {
        let Some(app) = weak.upgrade() else {
            return EventResult::Propagate;
        };
        let update = state.observe(window, event);
        let mut allowed = true;
        if tab_origin && matches!(event, WindowEvent::KeyboardInput { event, is_synthetic: false, .. }
            if event.state == ElementState::Pressed && event.logical_key == Key::Named(NamedKey::Tab)) {
            // Mutate the tree in the host callback, before Slint dispatch.
            match app.get_tab_action().as_str() {
                "insert" => app.set_tab_neighbor(true),
                "remove" => app.set_tab_neighbor(false),
                "hide" => app.set_tab_hide_field(true),
                "shortcut" => allowed = false,
                _ => {}
            }
            app.set_tab_action("".into());
        }
        if retained || tab_origin {
            if let Some(visible) = state.observe_retained_outline(window, event, allowed) {
                app.invoke_set_number_outline(visible);
            }
        }
        app.set_stepper_key_replayed(state.stepper_key_replayed());
        if let Some(snapshot) = update {
            let (modality, repeat) = bindings(snapshot);
            app.set_pointer_restore_generation(state.pointer_restore_generation());
            app.set_window_modality(modality);
            app.set_window_stepper_repeat(repeat);
        }
        if let Some(log) = &hold {
            let edge = match event {
                WindowEvent::Focused(true) => Some("active"),
                WindowEvent::Focused(false) => Some("inactive"),
                WindowEvent::Occluded(true) => Some("occluded"),
                WindowEvent::Occluded(false) => Some("exposed"),
                WindowEvent::KeyboardInput { .. } => Some("key"),
                _ => None,
            };
            if let Some(edge) = edge {
                log.record(&app, edge, app.get_number().value);
            }
        }
        if matches!(
            event,
            WindowEvent::Focused(_)
                | WindowEvent::CursorEntered { .. }
                | WindowEvent::CursorLeft { .. }
                | WindowEvent::CursorMoved { .. }
                | WindowEvent::MouseInput { .. }
                | WindowEvent::KeyboardInput { .. }
        ) {
            writeln!(trace, "{event:?} {:?}", bindings(state.state()).0)
                .expect("write winit input record");
        }
        if let Some(origin) = &origin {
            if state
                .resume_numberfield_tab(window, event, allowed, origin, || app.get_focus_generation())
                || !allowed
            {
                return EventResult::PreventDefault;
            }
        }
        EventResult::Propagate
    });
    Ok(())
}
