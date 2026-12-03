// SPDX-License-Identifier: Apache-2.0
use serde_json::{json, Value};
use slint::{
    platform::{Key, PointerEventButton, WindowEvent},
    ComponentHandle, LogicalPosition, PlatformError, SharedString, Timer, Window,
};
use std::{fs, future::poll_fn, path::PathBuf, task::Poll, time::Duration};

include!(concat!(env!("OUT_DIR"), "/layout.rs"));

async fn settle() {
    let mut scheduled = false;
    poll_fn(|cx| {
        if scheduled {
            return Poll::Ready(());
        }
        scheduled = true;
        let waker = cx.waker().clone();
        Timer::single_shot(Duration::from_millis(80), move || waker.wake());
        Poll::Pending
    })
    .await;
}

fn key(window: &Window, text: impl Into<SharedString>) {
    let text = text.into();
    window.dispatch_event(WindowEvent::KeyPressed { text: text.clone() });
    window.dispatch_event(WindowEvent::KeyReleased { text });
}

fn click(window: &Window, x: f32, y: f32) {
    let position = LogicalPosition::new(x, y);
    let button = PointerEventButton::Left;
    window.dispatch_event(WindowEvent::PointerMoved { position });
    window.dispatch_event(WindowEvent::PointerPressed { position, button });
    window.dispatch_event(WindowEvent::PointerReleased { position, button });
}

fn center(window: &Window, bounds: OverlayAnchor) {
    click(
        window,
        bounds.x + bounds.width / 2.0,
        bounds.y + bounds.height / 2.0,
    );
}

fn bounds(rect: &OverlayAnchor) -> Value {
    json!({"x": rect.x, "y": rect.y, "width": rect.width, "height": rect.height})
}

fn check_panel(frame: &OverlayAnchor, panel: &OverlayAnchor, near_bottom: bool) {
    assert!(
        (panel.x - frame.x).abs() <= 1.0,
        "anchor x: {panel:?} versus {frame:?}"
    );
    assert_eq!(panel.width, frame.width);
    assert!(
        panel.height > frame.height,
        "panel is clipped to trigger size: {panel:?}"
    );
    let gap = if near_bottom {
        frame.y - panel.y - panel.height
    } else {
        panel.y - frame.y - frame.height
    };
    assert!(
        (gap - 6.0).abs() <= 1.0,
        "wrong side or anchor gap: {gap}, frame {frame:?}, panel {panel:?}"
    );
}

async fn exercise(ui: &LayoutWindow, legacy: bool, near_bottom: bool) -> Value {
    ui.set_legacy(legacy);
    ui.set_near_bottom(near_bottom);
    ui.set_picker_value("".into());
    ui.set_combo_selection("".into());
    settle().await;
    let window = ui.window();

    ui.invoke_focus_picker();
    key(window, Key::DownArrow);
    settle().await;
    assert!(
        ui.get_picker_open(),
        "keyboard opens Picker, fixed={legacy}, bottom={near_bottom}, trigger-focused={}, frame={:?}",
        ui.get_picker_restored(),
        ui.get_picker_frame()
    );
    assert_eq!(ui.get_picker_focus(), "birch");
    let picker_frame = ui.get_picker_frame();
    let picker_panel = ui.get_picker_panel();
    check_panel(&picker_frame, &picker_panel, near_bottom);
    key(window, Key::Escape);
    settle().await;
    assert!(!ui.get_picker_open());
    assert!(ui.get_picker_restored());

    let selection_count = ui.get_picker_selections();
    center(window, picker_frame.clone());
    settle().await;
    assert!(
        ui.get_picker_open(),
        "pointer opens Picker at its layout frame"
    );
    let row = ui.get_picker_panel();
    click(window, row.x + 24.0, row.y + 8.0 + 16.0);
    settle().await;
    assert_eq!(ui.get_picker_value(), "birch");
    assert_eq!(ui.get_picker_selections(), selection_count + 1);
    assert!(!ui.get_picker_open());

    let outside_presses = ui.get_outside_presses();
    center(window, picker_frame.clone());
    settle().await;
    assert!(ui.get_picker_open());
    click(window, 600.0, 26.0);
    settle().await;
    assert!(!ui.get_picker_open());
    assert_eq!(ui.get_outside_presses(), outside_presses);
    click(window, 600.0, 26.0);
    assert_eq!(ui.get_outside_presses(), outside_presses + 1);

    ui.invoke_focus_combo();
    key(window, Key::DownArrow);
    settle().await;
    assert!(ui.get_combo_open());
    assert!(
        ui.get_combo_restored(),
        "ComboBox keeps focus on its editor"
    );
    assert_eq!(ui.get_combo_focus(), "birch");
    let combo_frame = ui.get_combo_frame();
    let combo_panel = ui.get_combo_panel();
    check_panel(&combo_frame, &combo_panel, near_bottom);
    key(window, Key::Escape);
    settle().await;
    assert!(ui.get_combo_restored());
    let selection_count = ui.get_combo_selections();
    for character in ["m", "a"] {
        key(window, character);
    }
    settle().await;
    assert!(ui.get_combo_open());
    assert_eq!(ui.get_combo_value(), "ma");
    key(window, Key::DownArrow);
    assert_eq!(ui.get_combo_focus(), "maple");
    key(window, Key::Return);
    settle().await;
    assert_eq!(ui.get_combo_selection(), "maple");
    assert_eq!(ui.get_combo_value(), "Maple");
    assert_eq!(ui.get_combo_selections(), selection_count + 1);
    assert!(!ui.get_combo_open());
    json!({
        "picker": {"frame": bounds(&picker_frame), "panel": bounds(&picker_panel), "selected": "birch", "restored": true, "outsideDismissed": true},
        "combo": {"frame": bounds(&combo_frame), "panel": bounds(&combo_panel), "selected": "maple", "editorStayedFocused": true},
    })
}

fn main() -> Result<(), PlatformError> {
    let mut args = std::env::args_os().skip(1);
    let output = PathBuf::from(args.next().expect("provide the report output directory"));
    let frameless = args.any(|arg| arg == "--frameless");
    slint::BackendSelector::new()
        .backend_name("winit".into())
        .renderer_name("software".into())
        .select()?;
    let ui = LayoutWindow::new()?;
    ui.set_frameless(frameless);
    chrovelleaf::install_menu_logic!(ui.global::<MenuLogic>());
    let weak = ui.as_weak();
    slint::spawn_local(async move {
        settle().await;
        let ui = weak.unwrap();
        assert!(ui.get_inline_y() > ui.get_command_y());
        assert!(
            ui.get_inline_height() > 120.0,
            "inline suggestions participate in layout"
        );
        assert!(ui.get_following_y() > ui.get_inline_y() + ui.get_inline_height());
        center(ui.window(), ui.get_action_frame());
        settle().await;
        assert!(ui.get_action_open());
        key(ui.window(), Key::Escape);
        settle().await;
        assert!(!ui.get_action_open());

        let mut observations = json!({});
        for (position, near_bottom) in [("top", false), ("bottom", true)] {
            let flow = exercise(&ui, false, near_bottom).await;
            let fixed = exercise(&ui, true, near_bottom).await;
            assert_eq!(flow, fixed, "flow and fixed viewport differ at {position}");
            observations[position] = json!({"flow": flow, "fixed": fixed});
        }
        fs::create_dir_all(&output).unwrap();
        fs::write(
            output.join("observed.json"),
            serde_json::to_vec_pretty(&json!({
                "platform": std::env::consts::OS,
                "backend": "winit/software",
                "input": "Slint WindowEvent",
                "cases": observations,
                "inlineLayout": true,
                "actionPointerDismissal": true,
            }))
            .unwrap(),
        )
        .unwrap();
        println!("Nested and positioned menu layout cases passed.");
        slint::quit_event_loop().unwrap();
    })
    .expect("schedule the layout trace");
    ui.run()
}
