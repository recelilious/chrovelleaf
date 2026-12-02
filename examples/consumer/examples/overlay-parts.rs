// SPDX-License-Identifier: Apache-2.0
use std::{
    cell::{Cell, RefCell},
    error::Error,
    future::poll_fn,
    rc::Rc,
    task::Poll,
    time::Duration,
};

use slint::{
    platform::{Key, WindowEvent},
    ComponentHandle,
};

slint::include_modules!();

async fn settle(milliseconds: u64) {
    let ready = Rc::new(Cell::new(false));
    let mut started = false;
    poll_fn(|context| {
        if ready.get() {
            return Poll::Ready(());
        }
        if !started {
            started = true;
            let ready = ready.clone();
            let wake = context.waker().clone();
            slint::Timer::single_shot(Duration::from_millis(milliseconds), move || {
                ready.set(true);
                wake.wake();
            });
        }
        Poll::Pending
    })
    .await;
}

fn key(ui: &OverlayPartsFixture, key: Key, shift: bool) {
    let window = ui.window();
    if shift {
        window.dispatch_event(WindowEvent::KeyPressed {
            text: Key::Shift.into(),
        });
    }
    window.dispatch_event(WindowEvent::KeyPressed { text: key.into() });
    window.dispatch_event(WindowEvent::KeyReleased { text: key.into() });
    if shift {
        window.dispatch_event(WindowEvent::KeyReleased {
            text: Key::Shift.into(),
        });
    }
}

async fn record(
    ui: &OverlayPartsFixture,
    trace: &mut String,
    case: &str,
    step: &str,
    events: &RefCell<Vec<slint::SharedString>>,
    container_changes: &RefCell<Vec<bool>>,
) {
    settle(45).await;
    let event_log = events.borrow();
    let events = event_log
        .iter()
        .map(|event| event.as_str())
        .collect::<Vec<_>>();
    let change_log = container_changes.borrow();
    let changes = change_log
        .iter()
        .map(|open| if *open { "open" } else { "close" })
        .collect::<Vec<_>>();
    let opacity = ui.get_surface_opacity();
    assert!(
        opacity == 0.0 || opacity == 1.0,
        "{case}/{step}: unsettled surface {opacity}"
    );
    assert!(
        opacity == 0.0 || ui.get_surface_in_viewport(),
        "{case}/{step}: clipped surface"
    );
    let pressed = case == "dialog-trigger" && ui.get_trigger_pressed();
    use std::fmt::Write;
    writeln!(
        trace,
        "{case}\t{step}\t{}\t{}\t{}\t{pressed}\t{}\t{}",
        ui.get_owner_open(),
        opacity == 1.0,
        ui.get_focus_target(),
        events.join(","),
        changes.join(","),
    )
    .unwrap();
}

async fn capture(ui: &OverlayPartsFixture) -> String {
    let events = Rc::new(RefCell::new(Vec::new()));
    ui.on_activation_event({
        let events = events.clone();
        move |event| events.borrow_mut().push(event)
    });
    let container_changes = Rc::new(RefCell::new(Vec::new()));
    ui.on_container_open_change({
        let container_changes = container_changes.clone();
        move |open| container_changes.borrow_mut().push(open)
    });
    let size = ui.window().size();
    let theme = ui.global::<ChrovelleafTheme>();
    let target = if cfg!(target_os = "windows") {
        "windows"
    } else if cfg!(all(
        target_os = "linux",
        feature = "wayland",
        not(feature = "x11")
    )) {
        "wayland"
    } else if cfg!(all(
        target_os = "linux",
        feature = "x11",
        not(feature = "wayland")
    )) {
        "x11"
    } else {
        "other"
    };
    let mut trace = format!(
        "overlay-parts-v1\t{target}\t{}\t{}\t{}\t{}\t{}\t{}\tkeyboard\n",
        size.width,
        size.height,
        ui.window().scale_factor(),
        theme.get_font_family(),
        if theme.get_dark() { "dark" } else { "light" },
        if theme.get_reduced_motion() {
            "reduce"
        } else {
            "no-preference"
        },
    );

    for (index, case, actions) in [
        (
            0,
            "dialog-container",
            &[
                ("origin", Some(Key::Tab), false),
                ("child-presented", Some(Key::Return), false),
                ("child-dismissed", Some(Key::Return), false),
                ("child-presented-again", Some(Key::Return), false),
                ("host-removed-child", None, false),
            ][..],
        ),
        (
            1,
            "dialog-trigger",
            &[
                ("origin", Some(Key::Tab), false),
                ("activated", Some(Key::Return), false),
                ("escape", Some(Key::Escape), false),
            ][..],
        ),
        (
            2,
            "tooltip-trigger",
            &[
                ("keyboard-focus", Some(Key::Tab), false),
                ("escape", Some(Key::Escape), false),
                ("leave-after-escape", Some(Key::Tab), false),
                ("keyboard-refocus", Some(Key::Tab), true),
                ("blur", Some(Key::Tab), false),
            ][..],
        ),
    ] {
        ui.set_part(index);
        events.borrow_mut().clear();
        container_changes.borrow_mut().clear();
        ui.invoke_focus_before();
        record(ui, &mut trace, case, "before", &events, &container_changes).await;
        for &(step, input, shift) in actions {
            match input {
                Some(input) => key(ui, input, shift),
                None => ui.invoke_host_remove_child(),
            }
            record(ui, &mut trace, case, step, &events, &container_changes).await;
        }
    }
    trace
}

fn main() -> Result<(), Box<dyn Error>> {
    let mut args = std::env::args().skip(1).peekable();
    let frameless = args.next_if(|arg| arg == "--frameless").is_some();
    let output = args.next().ok_or("capture output TSV path required")?;
    slint::BackendSelector::new()
        .backend_name("winit".into())
        .renderer_name("software".into())
        .select()?;
    let ui = OverlayPartsFixture::new()?;
    ui.set_frameless(frameless);
    let theme = ui.global::<ChrovelleafTheme>();
    theme.set_reduced_motion(true);
    theme.set_dark(false);
    theme.set_font_family("Arial".into());
    let weak = ui.as_weak();
    slint::spawn_local(async move {
        settle(160).await;
        let ui = weak.unwrap();
        std::fs::write(output, capture(&ui).await).expect("write overlay parts trace");
        // Keep the window mapped for the WSLg smoke runner's frame report.
        settle(1200).await;
        slint::quit_event_loop().expect("quit overlay parts fixture");
    })?;
    ui.run()?;
    Ok(())
}
