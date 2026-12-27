// SPDX-License-Identifier: Apache-2.0
use chrovelleaf::windows_host::{
    winit::{
        event::{ElementState, WindowEvent},
        keyboard::{Key, NamedKey},
    },
    EventResult, WindowsHost,
};
use slint::ComponentHandle;

mod ui {
    slint::include_modules!();
}

fn main() -> Result<(), slint::PlatformError> {
    let app = ui::PrintWindow::new()?;
    chrovelleaf::install_menu_logic!(
        app.global::<ui::MenuLogic>(),
        ui::MenuRow,
        ui::MenuRowKind,
        ui::MenuMovement,
    );
    let host = WindowsHost::new(&app, |app| app.get_focus_generation())
        .with_numberfield_input_allowed(|app| !app.get_overlay_open())
        .with_retained_outline(|app, visible| app.invoke_set_outline(visible));
    let origin = host.tab_origin();
    app.on_remember_tab_origin(move || origin.remember());

    host.run(
        |app, input| {
            app.set_pointer(input.pointer);
            app.set_active(input.active);
            app.set_repeat_generation(input.repeat_generation);
        },
        |app, snapshot| {
            app.global::<ui::ChrovelleafTheme>()
                .set_system_preferences(chrovelleaf::preferences::to_slint!(ui, snapshot));
        },
        |app, _, event| {
            // The app owns F6. Leave Tab, Escape and menu navigation to the host.
            if let WindowEvent::KeyboardInput {
                event,
                is_synthetic: false,
                ..
            } = event
            {
                if event.logical_key == Key::Named(NamedKey::F6) {
                    if !app.get_overlay_open()
                        && !event.repeat
                        && event.state == ElementState::Pressed
                    {
                        app.set_locked(!app.get_locked());
                    }
                    return EventResult::PreventDefault;
                }
            }
            EventResult::Propagate
        },
    )
}
