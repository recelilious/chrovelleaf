// SPDX-License-Identifier: Apache-2.0

#[cfg(target_os = "windows")]
mod windows {
    use slint::winit_030::{
        winit::event::{ElementState, WindowEvent},
        EventResult, WinitWindowAccessor,
    };
    use slint::{ComponentHandle, LogicalSize};
    use std::{
        error::Error,
        fs::{File, OpenOptions},
        io::Write,
        sync::{Arc, Mutex},
        time::Duration,
    };

    slint::include_modules!();

    #[derive(Clone)]
    struct Trace(Arc<Mutex<File>>);

    impl Trace {
        fn line(&self, message: std::fmt::Arguments<'_>) {
            let mut file = self.0.lock().unwrap();
            writeln!(file, "{message}").expect("write winit input trace");
        }
    }

    pub fn run() -> Result<(), Box<dyn Error>> {
        let path = std::env::args_os().nth(1).ok_or("expected a trace path")?;
        let trace = Trace(Arc::new(Mutex::new(
            OpenOptions::new().write(true).create_new(true).open(path)?,
        )));
        let ui = LinkPointerWindow::new()?;
        ui.window().set_size(LogicalSize::new(360., 300.));
        let observer = trace.clone();
        let mut cursor = (-1, -1);
        ui.window().on_winit_window_event(move |_, event| {
            match event {
                WindowEvent::CursorMoved { position, .. } => {
                    cursor = (position.x.round() as i32, position.y.round() as i32);
                    observer.line(format_args!("move|{}|{}", cursor.0, cursor.1));
                }
                WindowEvent::MouseInput { button, state, .. } => {
                    observer.line(format_args!(
                        "mouse|{button:?}|{state:?}|{}|{}",
                        cursor.0, cursor.1
                    ));
                    if *state == ElementState::Released {
                        // This queued callback runs after the input has propagated to the control.
                        let after_dispatch = observer.clone();
                        slint::invoke_from_event_loop(move || {
                            after_dispatch.line(format_args!("released"))
                        })
                        .expect("queue release acknowledgement");
                    }
                }
                WindowEvent::ModifiersChanged(modifiers) => {
                    let keys = modifiers.state();
                    observer.line(format_args!(
                        "mods|{}",
                        flags(
                            keys.control_key(),
                            keys.shift_key(),
                            keys.alt_key(),
                            keys.super_key(),
                        )
                    ));
                }
                WindowEvent::Focused(focused) => observer.line(format_args!("focus|{focused}")),
                _ => {}
            }
            EventResult::Propagate
        });

        let routes = trace.clone();
        ui.on_host_route(move |href, target, keys| {
            let modifiers = flags(keys.control, keys.shift, keys.alt, keys.meta);
            routes.line(format_args!("route|{href}|{target}|{modifiers}"));
        });
        let activations = trace.clone();
        ui.on_host_activate(move |name| activations.line(format_args!("activate|{name}")));

        ui.show()?;
        trace.line(format_args!("ready|{}", ui.window().scale_factor()));
        // Bound the lifetime of an orphaned fixture if the desktop driver is terminated.
        slint::Timer::single_shot(Duration::from_secs(180), || {
            let _ = slint::quit_event_loop();
        });
        slint::run_event_loop()?;
        Ok(())
    }

    fn flags(control: bool, shift: bool, alt: bool, meta: bool) -> String {
        [(control, 'C'), (shift, 'S'), (alt, 'A'), (meta, 'M')]
            .into_iter()
            .filter_map(|(held, name)| held.then_some(name))
            .collect()
    }
}

fn main() -> Result<(), Box<dyn std::error::Error>> {
    #[cfg(target_os = "windows")]
    return windows::run();

    #[cfg(not(target_os = "windows"))]
    Err("the Windows pointer observer requires Win32".into())
}
