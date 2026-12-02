use crate::{install_menu_logic, MenuLogic, MenuWindow};
use serde_json::json;
use slint::{ComponentHandle, Timer, TimerMode};
use std::path::PathBuf;
use std::time::Duration;

pub fn run(path: PathBuf, frameless: bool) -> Result<(), slint::PlatformError> {
    slint::BackendSelector::new()
        .backend_name("winit".into())
        .renderer_name("software".into())
        .select()?;
    let window = MenuWindow::new()?;
    install_menu_logic(window.global::<MenuLogic>());
    window.set_frameless(frameless);
    window.show()?;
    window.invoke_focus_combo();

    #[cfg(feature = "ime-winit-trace")]
    record_events(&window, &path);

    let timer = Timer::default();
    let weak = window.as_weak();
    let mut previous = String::new();
    timer.start(TimerMode::Repeated, Duration::from_millis(25), move || {
        let Some(window) = weak.upgrade() else { return };
        let current = json!({
            "value": window.get_combo_query().as_str(),
            "eventCount": window.get_combo_edits(),
            "focused": window.get_combo_trigger_focus(),
            "open": window.get_combo_open(),
            "highlight": window.get_combo_focus().as_str(),
            "selected": window.get_combo_key().as_str(),
            "selections": window.get_selection_count(),
            "accepts": window.get_combo_accepts(),
        })
        .to_string();
        if current != previous {
            std::fs::write(&path, &current).expect("write IME state");
            previous = current;
        }
    });
    slint::run_event_loop()
}

#[cfg(feature = "ime-winit-trace")]
fn record_events(window: &MenuWindow, path: &std::path::Path) {
    use slint::winit_030::{winit::event::WindowEvent, EventResult, WinitWindowAccessor};
    use std::io::Write;

    let mut events =
        std::fs::File::create(path.with_extension("events.jsonl")).expect("create IME trace");
    window
        .window()
        .on_winit_window_event(move |_window, event| {
            let record = match event {
                WindowEvent::Ime(event) => json!({"ime": format!("{event:?}")}),
                WindowEvent::KeyboardInput { event, .. } => json!({
                    "key": format!("{:?}", event.logical_key),
                    "state": format!("{:?}", event.state),
                }),
                _ => return EventResult::Propagate,
            };
            writeln!(events, "{record}").expect("write winit trace");
            EventResult::Propagate
        });
}
