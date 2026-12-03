// SPDX-License-Identifier: Apache-2.0
use crate::{install_menu_logic, MenuLogic, TriggerModesWindow};
use i_slint_core::input::BackendMouseEvent;
use serde_json::{json, Value};
use slint::{
    platform::{Key, PointerEventButton, WindowEvent},
    ComponentHandle, LogicalPosition, PlatformError, Timer, Window,
};
use std::{
    fs,
    future::poll_fn,
    path::{Path, PathBuf},
    task::Poll,
    time::Duration,
};

pub(crate) async fn wait(ms: u64) {
    let mut woke = false;
    poll_fn(|cx| {
        if woke {
            return Poll::Ready(());
        }
        woke = true;
        let waker = cx.waker().clone();
        Timer::single_shot(Duration::from_millis(ms), move || waker.wake());
        Poll::Pending
    })
    .await;
}

pub(crate) fn key(window: &Window, key: impl Into<slint::SharedString>, modifier: Option<Key>) {
    if let Some(m) = modifier {
        window.dispatch_event(WindowEvent::KeyPressed { text: m.into() });
    }
    let text = key.into();
    window.dispatch_event(WindowEvent::KeyPressed { text: text.clone() });
    window.dispatch_event(WindowEvent::KeyReleased { text });
    if let Some(m) = modifier {
        window.dispatch_event(WindowEvent::KeyReleased { text: m.into() });
    }
}

pub(crate) fn pointer(window: &Window, down: bool, button: PointerEventButton, x: f32, y: f32) {
    let position = LogicalPosition::new(x, y);
    window.dispatch_event(if down {
        WindowEvent::PointerPressed { position, button }
    } else {
        WindowEvent::PointerReleased { position, button }
    });
}

fn touch(window: &Window, down: bool, x: f32, y: f32) {
    // The public WindowEvent pointer variants carry no touch ID. Exercise the pinned backend
    // event path directly in this fixture without injecting input into the operating system.
    let position = slint::private_unstable_api::re_exports::LogicalPoint::new(x, y);
    let button = PointerEventButton::Left;
    window.dispatch_event(WindowEvent::internal(if down {
        BackendMouseEvent::Pressed {
            position,
            button,
            click_count: 0,
            touch_finger_id: 1,
        }
    } else {
        BackendMouseEvent::Released {
            position,
            button,
            click_count: 0,
            touch_finger_id: 1,
        }
    }));
}

pub(crate) fn pointer_move(window: &Window, x: f32, y: f32) {
    window.dispatch_event(WindowEvent::PointerMoved {
        position: LogicalPosition::new(x, y),
    });
}

pub(crate) fn capture(window: &Window, directory: &Path, density: &str, name: &str) {
    let frame = window
        .take_snapshot()
        .expect("software-rendered MenuTrigger fixture");
    let file = fs::File::create(directory.join(format!("{density}-{name}.png"))).unwrap();
    let mut encoder = png::Encoder::new(file, frame.width(), frame.height());
    encoder.set_color(png::ColorType::Rgba);
    encoder.set_depth(png::BitDepth::Eight);
    encoder
        .write_header()
        .unwrap()
        .write_image_data(frame.as_bytes())
        .unwrap();
}

fn record(bounds: crate::OverlayAnchor, focus: &str) -> Value {
    json!({"bounds": {"x": bounds.x, "y": bounds.y, "width": bounds.width, "height": bounds.height},
           "focus": focus})
}

async fn trace(ui: &TriggerModesWindow, directory: &Path, coarse: bool) -> Value {
    use PointerEventButton::{Left, Right};
    let density = if coarse { "coarse" } else { "fine" };
    let window = ui.window();
    let mut result = json!({});
    ui.set_coarse(coarse);
    wait(80).await;

    pointer_move(window, 133.0, 70.0);
    pointer(window, true, Right, 133.0, 70.0);
    wait(80).await;
    assert!(!ui.get_point_open(), "open on secondary release");
    pointer_move(window, 141.0, 73.0);
    pointer(window, false, Right, 141.0, 73.0);
    wait(80).await;
    assert!(ui.get_point_open());
    assert!(
        ui.get_point_focused_key().is_empty(),
        "focus the menu container"
    );
    result["right"] = record(ui.get_point_bounds(), "menu");
    capture(window, directory, density, "right");
    key(window, Key::DownArrow, None);
    assert_eq!(ui.get_point_focused_key(), "first");
    key(window, Key::Escape, None);
    assert!(!ui.get_point_open() && ui.get_point_restored());

    pointer_move(window, 133.0, 70.0);
    pointer(window, true, Right, 133.0, 70.0);
    pointer_move(window, 490.0, 145.0);
    pointer(window, false, Right, 490.0, 145.0);
    assert!(
        !ui.get_point_open(),
        "secondary release outside the trigger"
    );
    pointer(window, true, Right, 490.0, 145.0);
    pointer_move(window, 133.0, 70.0);
    pointer(window, false, Right, 133.0, 70.0);
    wait(80).await;
    assert!(
        ui.get_point_open(),
        "secondary down outside and release inside"
    );
    assert!(ui.get_point_focused_key().is_empty());
    result["enteredRight"] = record(ui.get_point_bounds(), "menu");
    capture(window, directory, density, "enteredRight");
    key(window, Key::Escape, None);
    wait(80).await;
    assert!(!ui.get_point_open() && !ui.get_point_restored());

    for (name, shortcut, modifier) in [
        ("shiftF10", Key::F10, Some(Key::Shift)),
        ("menuKey", Key::Menu, None),
    ] {
        ui.invoke_focus_point();
        key(window, shortcut, modifier);
        wait(80).await;
        assert!(ui.get_point_open());
        assert!(ui.get_point_focused_key().is_empty());
        result[name] = record(ui.get_point_bounds(), "menu");
        if name == "shiftF10" {
            capture(window, directory, density, name);
        }
        key(window, Key::Escape, None);
        assert!(ui.get_point_restored());
    }

    pointer_move(window, 605.0, 437.0);
    pointer(window, true, Right, 605.0, 437.0);
    pointer(window, false, Right, 605.0, 437.0);
    wait(80).await;
    assert!(ui.get_edge_open());
    result["edge"] = record(ui.get_edge_bounds(), "menu");
    capture(window, directory, density, "edge");
    pointer_move(window, 20.0, 20.0);
    pointer(window, true, Right, 20.0, 20.0);
    assert!(
        !ui.get_edge_open(),
        "secondary outside press dismisses before its release"
    );
    pointer(window, false, Right, 20.0, 20.0);

    ui.invoke_focus_point();
    pointer_move(window, 140.0, 177.0);
    pointer(window, true, Right, 140.0, 177.0);
    assert!(!ui.get_point_restored() && !ui.get_disabled_point_focused());
    assert!(!ui.get_disabled_point_open());
    pointer(window, false, Right, 140.0, 177.0);
    wait(80).await;
    assert!(
        ui.get_disabled_point_open(),
        "the disabled context target still accepts secondary release"
    );
    assert!(ui.get_disabled_point_focused_key().is_empty());
    result["disabledRight"] = record(ui.get_disabled_point_bounds(), "menu");
    capture(window, directory, density, "disabledRight");
    key(window, Key::Escape, None);
    wait(80).await;
    assert!(!ui.get_disabled_point_open());
    assert!(!ui.get_point_restored() && !ui.get_disabled_point_focused());

    pointer_move(window, 450.0, 177.0);
    pointer(window, true, Left, 450.0, 177.0);
    pointer(window, false, Left, 450.0, 177.0);
    assert!(!ui.get_disabled_press_open());
    result["disabledPressOpens"] = json!(false);

    ui.invoke_focus_point();
    key(window, Key::Tab, None);
    assert!(ui.get_hold_restored());
    key(window, Key::Tab, None);
    assert!(
        ui.get_edge_focused(),
        "Tab skips the three disabled buttons"
    );
    ui.invoke_focus_point();
    for shortcut in [Key::UpArrow, Key::DownArrow, Key::Return, Key::Space] {
        key(window, shortcut, Some(Key::Alt));
        assert!(!ui.get_disabled_hold_open() && ui.get_point_restored());
    }
    pointer_move(window, 295.0, 177.0);
    pointer(window, true, Left, 295.0, 177.0);
    wait(200).await;
    assert!(!ui.get_disabled_hold_open());
    assert!(!ui.get_point_restored() && !ui.get_disabled_hold_focused());
    wait(400).await;
    assert!(ui.get_disabled_hold_open());
    assert_eq!(ui.get_disabled_hold_focused_key(), "first");
    result["disabledHold"] = record(ui.get_disabled_hold_bounds(), "First");
    capture(window, directory, density, "disabledHold");
    pointer(window, false, Left, 295.0, 177.0);
    assert!(ui.get_disabled_hold_open());
    key(window, Key::Escape, None);
    wait(80).await;
    assert!(!ui.get_disabled_hold_open());
    assert!(!ui.get_point_restored() && !ui.get_disabled_hold_focused());
    result["disabledHold"]["restored"] = json!("none");

    pointer_move(window, 141.0, 73.0);
    pointer(window, true, Left, 141.0, 73.0);
    pointer(window, false, Left, 141.0, 73.0);
    pointer_move(window, 295.0, 73.0);
    pointer(window, true, Left, 295.0, 73.0);
    wait(200).await;
    pointer(window, false, Left, 295.0, 73.0);
    wait(350).await;
    assert!(!ui.get_hold_open(), "early release cancels the hold");
    for plain in [Key::Return, Key::Space, Key::DownArrow, Key::UpArrow] {
        ui.invoke_focus_point();
        key(window, plain, None);
        ui.invoke_focus_hold();
        key(window, plain, None);
        assert!(!ui.get_point_open() && !ui.get_hold_open());
    }
    for (name, shortcut, expected, focus) in [
        ("altDown", Key::DownArrow, "first", "First"),
        ("altUp", Key::UpArrow, "last", "Last"),
        ("altEnter", Key::Return, "first", "First"),
        ("altSpace", Key::Space, "first", "First"),
    ] {
        ui.invoke_focus_hold();
        key(window, shortcut, Some(Key::Alt));
        wait(80).await;
        assert!(ui.get_hold_open(), "{name}");
        assert_eq!(ui.get_hold_focused_key(), expected, "{name}");
        result[name] = record(ui.get_hold_bounds(), focus);
        if name == "altDown" {
            capture(window, directory, density, name);
        }
        key(window, Key::Escape, None);
        assert!(!ui.get_hold_open() && ui.get_hold_restored());
    }

    pointer_move(window, 295.0, 73.0);
    pointer(window, true, Left, 295.0, 73.0);
    wait(300).await;
    assert!(!ui.get_hold_open(), "before the hold threshold");
    wait(270).await;
    assert!(ui.get_hold_open());
    assert_eq!(ui.get_hold_focused_key(), "first");
    result["hold"] = record(ui.get_hold_bounds(), "First");
    capture(window, directory, density, "hold");
    pointer(window, false, Left, 295.0, 73.0);
    assert!(ui.get_hold_open());
    key(window, Key::Escape, None);
    assert!(ui.get_hold_restored());

    pointer(window, true, Left, 295.0, 73.0);
    wait(200).await;
    pointer(window, true, Right, 295.0, 73.0);
    pointer(window, false, Right, 295.0, 73.0);
    wait(400).await;
    assert!(
        ui.get_hold_open(),
        "secondary release leaves the primary hold armed"
    );
    assert_eq!(ui.get_hold_focused_key(), "first");
    result["mixedHold"] = record(ui.get_hold_bounds(), "First");
    capture(window, directory, density, "mixedHold");
    pointer(window, false, Left, 295.0, 73.0);
    key(window, Key::Escape, None);
    assert!(ui.get_hold_restored());

    pointer(window, true, Left, 295.0, 73.0);
    wait(90).await;
    pointer_move(window, 490.0, 145.0);
    wait(550).await;
    assert!(!ui.get_hold_open());
    pointer_move(window, 295.0, 73.0);
    wait(300).await;
    assert!(!ui.get_hold_open(), "reentry starts a new hold");
    wait(270).await;
    assert!(ui.get_hold_open());
    assert_eq!(ui.get_hold_focused_key(), "first");
    result["reenter"] = record(ui.get_hold_bounds(), "First");
    pointer(window, false, Left, 295.0, 73.0);
    key(window, Key::Escape, None);

    pointer(window, true, Left, 295.0, 73.0);
    wait(100).await;
    ui.set_hold_enabled(false);
    wait(530).await;
    pointer(window, false, Left, 295.0, 73.0);
    ui.set_hold_enabled(true);
    assert!(!ui.get_hold_open(), "disabling cancels an in-flight hold");

    ui.set_hold_uses_press(true);
    wait(80).await;
    ui.invoke_focus_hold();
    window.dispatch_event(WindowEvent::KeyPressed {
        text: Key::Return.into(),
    });
    ui.set_hold_uses_press(false);
    wait(80).await;
    window.dispatch_event(WindowEvent::KeyReleased {
        text: Key::Return.into(),
    });
    assert!(
        !ui.get_hold_open(),
        "switching modes cancels the armed activation"
    );
    ui.set_hold_uses_press(true);
    wait(80).await;
    key(window, Key::Return, None);
    assert!(ui.get_hold_open(), "ordinary activation can arm again");
    wait(80).await;
    key(window, Key::Escape, None);
    ui.set_hold_uses_press(false);
    wait(80).await;

    if coarse {
        touch(window, true, 295.0, 73.0);
        wait(100).await;
        window.dispatch_event(WindowEvent::internal(BackendMouseEvent::Exit));
        wait(550).await;
        assert!(!ui.get_hold_open(), "cancelled touch keeps the menu closed");
        touch(window, true, 295.0, 73.0);
        wait(570).await;
        assert!(ui.get_hold_open(), "synthetic touch hold opens");
        assert_eq!(ui.get_hold_focused_key(), "first");
        result["touchHold"] = record(ui.get_hold_bounds(), "First");
        capture(window, directory, density, "touchHold");
        touch(window, false, 295.0, 73.0);
        assert!(ui.get_hold_open());
        key(window, Key::Escape, None);
        ui.invoke_focus_point();
        touch(window, true, 295.0, 177.0);
        wait(160).await;
        assert!(!ui.get_disabled_hold_open());
        assert!(ui.get_point_restored() && !ui.get_disabled_hold_focused());
        wait(440).await;
        assert!(ui.get_disabled_hold_open());
        assert_eq!(ui.get_disabled_hold_focused_key(), "first");
        result["disabledTouchHold"] = record(ui.get_disabled_hold_bounds(), "First");
        capture(window, directory, density, "disabledTouchHold");
        touch(window, false, 295.0, 177.0);
        assert!(ui.get_disabled_hold_open());
        key(window, Key::Escape, None);
        wait(80).await;
        assert!(!ui.get_disabled_hold_open());
        assert!(ui.get_point_restored() && !ui.get_disabled_hold_focused());
        result["disabledTouchHold"]["restored"] = json!("previous");
        touch(window, true, 141.0, 73.0);
        wait(570).await;
        assert!(ui.get_point_open());
        assert!(ui.get_point_focused_key().is_empty());
        result["touchContext"] = record(ui.get_point_bounds(), "menu");
        capture(window, directory, density, "touchContext");
        touch(window, false, 141.0, 73.0);
        assert!(ui.get_point_open());
        key(window, Key::Escape, None);
    }
    result["cancellation"] = json!("passed");
    println!("{density}: MenuTrigger modes passed");
    result
}

pub fn run(directory: PathBuf, frameless: bool) -> Result<(), PlatformError> {
    let ui = TriggerModesWindow::new()?;
    ui.set_frameless(frameless);
    install_menu_logic(ui.global::<MenuLogic>());
    let weak = ui.as_weak();
    slint::spawn_local(async move {
        let ui = weak.upgrade().expect("fixture is alive");
        fs::create_dir_all(&directory).unwrap();
        let fine = trace(&ui, &directory, false).await;
        let coarse = trace(&ui, &directory, true).await;
        let report = json!({"backend":"winit/software","platform":std::env::consts::OS,
            "input":"directed mouse/keyboard and synthetic backend touch",
            "triggerModes":{"fine":fine,"coarse":coarse}});
        fs::write(
            directory.join("observed.json"),
            serde_json::to_vec_pretty(&report).unwrap(),
        )
        .unwrap();
        slint::quit_event_loop().unwrap();
    })
    .expect("schedule the trigger trace");
    ui.run()
}
