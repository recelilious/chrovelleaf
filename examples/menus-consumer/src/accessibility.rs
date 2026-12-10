// SPDX-License-Identifier: Apache-2.0

use crate::{install_menu_logic, AccessibleMenuWindow, MenuLogic};
use slint::{
    platform::{Key, PointerEventButton, WindowEvent},
    ComponentHandle, LogicalPosition, SharedString, Timer, TimerMode,
};
use std::{fs, path::PathBuf, time::Duration};

pub fn run(command_file: PathBuf) -> Result<(), slint::PlatformError> {
    slint::BackendSelector::new()
        .backend_name("winit".into())
        .renderer_name("software".into())
        .select()?;
    let app = AccessibleMenuWindow::new()?;
    install_menu_logic(app.global::<MenuLogic>());
    let weak = app.as_weak();
    let input = Timer::default();
    input.start(TimerMode::Repeated, Duration::from_millis(20), move || {
        let Ok(command) = fs::read_to_string(&command_file) else {
            return;
        };
        if let Some(app) = weak.upgrade() {
            if command.trim() == "observe" {
                let mut path = command_file.as_os_str().to_os_string();
                path.push(".state.json");
                let state = serde_json::json!({
                    "menuOpen": app.get_commands_open(),
                    "submenuOpen": app.get_submenu_open(),
                    "focusedKey": app.get_command_focus().as_str(),
                    "count": app.get_action_count(),
                    "action": app.get_last_action().as_str(),
                });
                fs::write(path, state.to_string()).expect("publish menu state");
            } else {
                send_input(&app, command.trim());
            }
        }
        fs::remove_file(&command_file).expect("acknowledge dispatched fixture input");
    });
    app.run()
}

fn send_input(app: &AccessibleMenuWindow, command: &str) {
    let send = |event| app.window().dispatch_event(event);
    let key = |text: SharedString| {
        send(WindowEvent::KeyPressed { text: text.clone() });
        send(WindowEvent::KeyReleased { text });
    };
    let click = |x, y| {
        let position = LogicalPosition::new(x, y);
        let button = PointerEventButton::Left;
        send(WindowEvent::PointerMoved { position });
        send(WindowEvent::PointerPressed { position, button });
        send(WindowEvent::PointerReleased { position, button });
    };
    match command {
        "down" => key(Key::DownArrow.into()),
        "right" => key(Key::RightArrow.into()),
        "escape" => key(Key::Escape.into()),
        "type-m" => key("m".into()),
        "picker-down" => click(280.0, 53.0),
        "picker-oak" => {
            let row_height = (app.get_picker_height() - 16.0) / 4.0;
            click(
                app.get_picker_x() + 18.0,
                app.get_picker_y() + 8.0 + 3.5 * row_height,
            );
        }
        other => panic!("unknown fixture input {other}"),
    };
}
