// SPDX-License-Identifier: Apache-2.0
use slint::{ComponentHandle, PhysicalPosition};

slint::include_modules!();

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let mut args = std::env::args_os().skip(1);
    let mut smoke = false;
    let mut frameless = false;
    #[cfg(feature = "window-input")]
    let mut trace = None;
    while let Some(arg) = args.next() {
        match arg.to_str() {
            Some("--smoke") => smoke = true,
            Some("--frameless") => frameless = true,
            #[cfg(feature = "window-input")]
            Some("--trace") => {
                use std::{cell::RefCell, fs::File, rc::Rc};
                let path = args.next().ok_or("--trace needs an output path")?;
                trace = Some(Rc::new(RefCell::new(File::create(path)?)));
            }
            _ => return Err(format!("unknown argument: {arg:?}").into()),
        }
    }
    let first = window("A", 3., frameless, 72)?;
    let second = window("B", 9., frameless, 420)?;
    #[cfg(feature = "window-input")]
    {
        input::observe(&first, trace.clone());
        input::observe(&second, trace);
    }
    first.show()?;
    second.show()?;
    if smoke {
        slint::Timer::single_shot(std::time::Duration::from_secs(6), || {
            slint::quit_event_loop().expect("finish the window smoke test");
        });
    }
    slint::run_event_loop()?;
    Ok(())
}

fn window(
    marker: &str,
    value: f32,
    frameless: bool,
    x: i32,
) -> Result<AppWindow, slint::PlatformError> {
    let window = AppWindow::new()?;
    window.set_marker(marker.into());
    window.set_amount(NumericValue {
        has_value: true,
        value,
    });
    window.set_frameless(frameless);
    window.window().set_position(PhysicalPosition::new(x, 88));
    Ok(window)
}

#[cfg(feature = "window-input")]
mod input {
    use super::AppWindow;
    use chrovelleaf::numeric_window_input::{
        winit::{
            event::{ElementState, WindowEvent},
            keyboard::{Key, NamedKey},
        },
        EventResult, NumberFieldTabOrigin, WindowInput, WindowInputState, WinitWindowAccessor,
    };
    use slint::ComponentHandle;
    use std::{cell::RefCell, fmt::Display, fs::File, io::Write, rc::Rc};

    type Trace = Option<Rc<RefCell<File>>>;

    fn write(trace: &Trace, row: impl Display) {
        if let Some(trace) = trace {
            writeln!(trace.borrow_mut(), "{row}").expect("write the consumer trace");
        }
    }

    fn apply(app: &AppWindow, state: WindowInputState, trace: &Trace) {
        app.set_pointer(state.pointer);
        app.set_active(state.active);
        app.set_repeat_generation(state.repeat_generation);
        write(
            trace,
            format_args!(
                "state {} {} {} {}",
                app.get_marker(),
                state.pointer,
                state.active,
                state.repeat_generation
            ),
        );
    }

    pub fn observe(app: &AppWindow, trace: Trace) {
        let mut input = WindowInput::default();
        let origin = NumberFieldTabOrigin::default();
        let pending = origin.clone();
        let owner = app.as_weak();
        app.on_remember_tab_origin(move || {
            if let Some(app) = owner.upgrade() {
                pending.remember(app.window(), app.get_focus_generation());
            }
        });
        app.set_tracking(true);
        apply(app, input.state(), &trace);
        let marker = app.get_marker();
        let changes = trace.clone();
        app.on_amount_changed(move |value| write(&changes, format_args!("value {marker} {value}")));
        let weak = app.as_weak();
        app.window().on_winit_window_event(move |window, event| {
            let Some(app) = weak.upgrade() else {
                return EventResult::Propagate;
            };
            let update = input.observe(window, event);
            app.set_stepper_key_replayed(input.stepper_key_replayed());
            if let Some(state) = update {
                app.set_pointer_restore_generation(input.pointer_restore_generation());
                apply(&app, state, &trace);
            }
            // Both edges of the application's shortcut belong to the host.
            let shortcut = matches!(event, WindowEvent::KeyboardInput { event, is_synthetic: false, .. }
                if event.logical_key == Key::Named(NamedKey::F6));
            if let Some(visible) = input.observe_retained_outline(window, event, !shortcut) {
                app.invoke_set_amount_outline(visible);
            }
            if input.resume_numberfield_tab(window, event, !shortcut, &origin, || app.get_focus_generation()) {
                return EventResult::PreventDefault;
            }
            if shortcut && matches!(event, WindowEvent::KeyboardInput { event, .. }
                if !event.repeat && event.state == ElementState::Pressed)
            {
                let count = app.get_host_commands() + 1;
                app.set_host_commands(count);
                write(&trace, format_args!("host {} {count}", app.get_marker()));
                return EventResult::PreventDefault;
            }
            EventResult::Propagate
        });
    }
}
