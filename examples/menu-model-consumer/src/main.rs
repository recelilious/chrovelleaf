#![deny(deprecated)]

use slint::{
    platform::{
        software_renderer::{MinimalSoftwareWindow, RepaintBufferType},
        Key, Platform, WindowAdapter, WindowEvent,
    },
    ComponentHandle, Model, ModelRc, SharedString, VecModel,
};
use std::{rc::Rc, time::Duration};

slint::include_modules!();

struct Offscreen;

impl Platform for Offscreen {
    fn create_window_adapter(&self) -> Result<Rc<dyn WindowAdapter>, slint::PlatformError> {
        Ok(MinimalSoftwareWindow::new(RepaintBufferType::NewBuffer))
    }
}

fn key(window: &AppWindow, text: impl Into<SharedString>) {
    let text = text.into();
    window
        .window()
        .dispatch_event(WindowEvent::KeyPressed { text: text.clone() });
    window
        .window()
        .dispatch_event(WindowEvent::KeyReleased { text });
}

fn check_public_overrides(window: &AppWindow) {
    let logic = window.global::<MenuLogic>();
    logic.on_visible_rows(|rows, parent, query| {
        ModelRc::new(VecModel::from(
            rows.iter()
                .filter(|row| parent.is_empty() && query == "native" && row.key == "copper")
                .collect::<Vec<_>>(),
        ))
    });
    chrovelleaf::install_menu_logic!(
        window.global::<MenuLogic>(),
        MaterialRow,
        MaterialKind,
        MaterialMovement,
    );
    let rows = logic.invoke_visible_rows(window.get_materials(), "".into(), "native".into());
    assert_eq!(rows.row_count(), 1);
    assert_eq!(rows.row_data(0).unwrap().key, "copper");
    assert_eq!(
        logic.invoke_navigate(rows, "".into(), MaterialMovement::First, "".into(), false),
        "copper"
    );

    logic.on_visible_rows(|_, _, _| ModelRc::default());
    assert_eq!(
        logic
            .invoke_visible_rows(window.get_materials(), "".into(), "map".into())
            .row_count(),
        0
    );
}

fn main() -> Result<(), slint::PlatformError> {
    slint::platform::set_platform(Box::new(Offscreen)).expect("set the platform");
    let window = AppWindow::new()?;
    chrovelleaf::install_menu_logic!(
        window.global::<MenuLogic>(),
        crate::MaterialRow,
        crate::MaterialKind,
        crate::MaterialMovement,
    );
    window.window().set_size(slint::PhysicalSize::new(320, 280));
    window.show()?;
    window
        .window()
        .dispatch_event(WindowEvent::WindowActiveChanged(true));
    window.invoke_focus_input();

    for letter in ["M", "a", "p"] {
        key(&window, letter);
    }
    std::thread::sleep(Duration::from_millis(8));
    slint::platform::update_timers_and_animations();
    assert_eq!(window.get_query(), "Map");
    assert!(window.get_open());
    let displayed: Vec<_> = window.get_displayed().iter().map(|row| row.key).collect();
    assert_eq!(
        displayed,
        ["wood", "maple", "maple-burl", "veneer", "laminate"]
    );

    key(&window, Key::DownArrow);
    assert_eq!(window.get_focused_key(), "maple");
    key(&window, Key::DownArrow);
    assert_eq!(window.get_focused_key(), "laminate");
    key(&window, Key::Return);
    assert_eq!(window.get_selected_key(), "laminate");
    assert_eq!(window.get_query(), "Laminate");
    assert_eq!(window.get_accepted_value(), "Laminate");
    assert_eq!(window.get_selection_count(), 1);
    assert!(!window.get_open());

    let logic = window.global::<MenuLogic>();
    let keys = logic.invoke_toggle_key(ModelRc::default(), "maple".into());
    assert!(logic.invoke_contains_key(keys.clone(), "maple".into()));
    assert_eq!(logic.invoke_toggle_key(keys, "maple".into()).row_count(), 0);

    check_public_overrides(&AppWindow::new()?);
    println!("Menu model consumer passed grouped filtering, ArrowDown/Enter, and host overrides.");
    Ok(())
}
