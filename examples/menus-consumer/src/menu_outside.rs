// SPDX-License-Identifier: Apache-2.0
use super::*;

pub(super) async fn run(mut p: Probe<'_>, mode: &str, path: &str) -> Value {
    let app = p.view;
    let window = app.window();
    app.invoke_dismiss();
    p.until("previous exit", |s| s["painted"] == false).await;
    app.set_focus_on_close(path == "callback");
    app.set_shape(if path == "nested" { "nested" } else { "row" }.into());
    app.set_mode(match mode {
        "context" => MenuTriggerMode::ContextMenu,
        "long-press" => MenuTriggerMode::LongPress,
        _ => MenuTriggerMode::Press,
    });
    app.invoke_focus_before();
    *p.callbacks.borrow_mut() = Callbacks::default();
    p.open(mode).await;
    p.until("menu entered", |s| s["opacity"] == 1.).await;
    let bounds = app.get_popup();
    let row = |y| (bounds.x + bounds.width / 2., bounds.y + y);
    let mouse = |(x, y)| pointer_move(window, x, y);
    if mode == "keyboard" {
        key(window, Key::DownArrow, None);
    } else {
        mouse(row(88.));
    }
    if path == "nested" {
        p.until("branch", |s| s["focus"] == "Branch").await;
        key(window, Key::RightArrow, None);
        p.until("child", |s| s["focus"] == "Child first").await;
        wait(250).await;
    } else {
        p.until("second enabled row", |s| s["focus"] == "Bravo")
            .await;
    }
    if path == "host-focused" {
        app.invoke_focus_after();
    }
    p.mark("ready");
    let outside = (85., 64.);
    let start = match path {
        "trigger" => (234., 64.),
        "leave-row" => row(24.),
        "disabled" => row(56.),
        _ => outside,
    };
    let end = match path {
        "enter-row" => row(24.),
        "enter-disabled" => row(56.),
        "enter-padding" => row(4.),
        "leave-row" => outside,
        _ => start,
    };
    let primary = PointerEventButton::Left;
    let button = if path == "secondary" {
        PointerEventButton::Right
    } else {
        primary
    };
    mouse(start);
    pointer(window, true, button, start.0, start.1);
    p.mark("down");
    if start != end {
        mouse(end);
    }
    pointer(window, false, button, end.0, end.1);
    p.mark("up");
    if path == "exit-host" {
        p.until("exit before second click", |s| {
            s["open"] == false && partial(s)
        })
        .await;
        mouse((363., 64.));
        pointer(window, true, primary, 363., 64.);
        pointer(window, false, primary, 363., 64.);
        p.mark("second");
    }
    wait(75).await;
    p.mark("during");
    wait(275).await;
    p.mark("settled");
    Value::Object(p.states)
}
