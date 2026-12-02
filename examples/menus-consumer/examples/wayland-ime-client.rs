#[cfg(target_os = "linux")]
include!(concat!(env!("OUT_DIR"), "/wayland-ime.rs"));

#[cfg(target_os = "linux")]
fn main() -> Result<(), Box<dyn std::error::Error>> {
    use i_slint_backend_winit::{winit::event::WindowEvent, EventResult, WinitWindowAccessor};
    use serde_json::json;
    use slint::{ComponentHandle, Timer, TimerMode};
    use std::{cell::Cell, path::PathBuf, rc::Rc, time::Duration};

    let mut args = std::env::args_os().skip(1);
    let field = args.next().ok_or("pass combo or search")?;
    let stop = PathBuf::from(args.next().ok_or("pass a stop marker path")?);
    if field != "combo" && field != "search" {
        return Err("expected combo or search".into());
    }

    slint::BackendSelector::new()
        .backend_name("winit".into())
        .renderer_name("software".into())
        .select()?;
    let window = WaylandImeWindow::new()?;
    window.set_use_search(field == "search");
    window.show()?;
    let delivered = Rc::new(Cell::new(0u64));
    let sequence = Rc::clone(&delivered);
    window
        .window()
        .on_winit_window_event(move |_window, event| {
            match event {
                WindowEvent::Ime(event) => {
                    let next = sequence.get() + 1;
                    sequence.set(next);
                    println!("{}", json!({"ime": format!("{event:?}"), "sequence": next}));
                }
                WindowEvent::Focused(focused) => println!("{}", json!({"windowFocused": focused})),
                _ => {}
            }
            EventResult::Propagate
        });
    window.invoke_focus_editor();

    let timer = Timer::default();
    let weak = window.as_weak();
    let mut previous = String::new();
    let blur = stop.with_extension("blur");
    let mut blurred = false;
    timer.start(TimerMode::Repeated, Duration::from_millis(20), move || {
        let window = weak.unwrap();
        if !blurred && blur.exists() {
            window.invoke_blur_editor();
            blurred = true;
        }
        let state = json!({
            "processed": delivered.get(),
            "value": window.get_value().as_str(),
            "focused": window.get_editor_focused(),
            "edits": window.get_edits(),
            "actions": window.get_actions(),
        })
        .to_string();
        if state != previous {
            println!("{state}");
            previous = state;
        }
        if stop.exists() {
            slint::quit_event_loop().expect("stop the private IME client");
        }
    });
    slint::run_event_loop()?;
    Ok(())
}

#[cfg(not(target_os = "linux"))]
fn main() {
    eprintln!("This fixture requires Linux Wayland.");
    std::process::exit(1);
}
