// SPDX-License-Identifier: Apache-2.0

use std::{
    cell::Cell, error::Error, fs, future::poll_fn, path::Path, rc::Rc, task::Poll, time::Duration,
};

use slint::{
    platform::{Key, PointerEventButton, WindowEvent},
    ComponentHandle, LogicalPosition,
};

slint::include_modules!();

async fn wait(milliseconds: u64) {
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

fn key(ui: &OverlaysFixture, key: Key, shift: bool) {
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

fn pointer(ui: &OverlaysFixture, x: f32, y: f32, event: Option<bool>, button: PointerEventButton) {
    let position = LogicalPosition::new(x, y);
    let event = match event {
        Some(true) => WindowEvent::PointerPressed { position, button },
        Some(false) => WindowEvent::PointerReleased { position, button },
        None => WindowEvent::PointerMoved { position },
    };
    ui.window().dispatch_event(event);
}

async fn verify(ui: &OverlaysFixture) {
    use PointerEventButton::{Left, Right};

    ui.global::<ChrovelleafTheme>().set_reduced_motion(true);
    ui.set_scenario(0);
    ui.invoke_focus_origin();
    key(ui, Key::Return, false);
    wait(35).await;
    assert!(ui.get_dialog_open() && ui.get_dialog_focused());
    for (shift, first) in [(false, true), (false, false), (false, true), (true, false)] {
        key(ui, Key::Tab, shift);
        wait(20).await;
        assert_eq!(
            ui.get_first_focused(),
            first,
            "first focus after Tab ({shift})"
        );
        assert_eq!(
            ui.get_last_focused(),
            !first,
            "last focus after Tab ({shift})"
        );
    }
    ui.set_block_escape(true);
    key(ui, Key::Escape, false);
    assert!(ui.get_dialog_open());
    ui.set_block_escape(false);
    key(ui, Key::Escape, false);
    wait(25).await;
    assert!(!ui.get_dialog_open() && ui.get_origin_focused());
    assert_eq!(ui.get_trace(), "open close closed ");
    println!("dialog: initial, forward/reverse wrap, Escape policy and return focus");

    ui.set_dismissible(true);
    ui.invoke_show_case();
    wait(25).await;
    pointer(ui, 17.0, 17.0, Some(true), Right);
    pointer(ui, 17.0, 17.0, Some(false), Right);
    assert!(ui.get_dialog_open());
    pointer(ui, 17.0, 17.0, Some(true), Left);
    assert!(ui.get_dialog_open());
    pointer(ui, 320.0, 220.0, None, Left);
    pointer(ui, 320.0, 220.0, Some(false), Left);
    assert!(ui.get_dialog_open(), "outside down, inside up");
    pointer(ui, 320.0, 220.0, Some(true), Left);
    pointer(ui, 17.0, 17.0, None, Left);
    pointer(ui, 17.0, 17.0, Some(false), Left);
    assert!(ui.get_dialog_open(), "inside down, outside up");
    pointer(ui, 17.0, 17.0, Some(true), Left);
    assert_eq!(ui.get_background_activations(), 0);
    pointer(ui, 17.0, 17.0, Some(false), Left);
    assert!(!ui.get_dialog_open());
    assert_eq!(ui.get_background_activations(), 0);
    ui.invoke_show_case();
    wait(25).await;
    key(ui, Key::Tab, false);
    key(ui, Key::Return, false);
    assert!(!ui.get_dialog_open(), "dismiss button");
    ui.set_dismissible(false);
    println!(
        "outside: right-click, both drag directions, release, backdrop isolation, close button"
    );

    ui.set_scenario(9);
    ui.invoke_show_case();
    wait(25).await;
    key(ui, Key::Tab, false);
    key(ui, Key::Return, false);
    wait(25).await;
    assert!(ui.get_nested_open() && ui.get_nested_focused() && ui.get_dialog_open());
    ui.window().dispatch_event(WindowEvent::KeyPressed {
        text: Key::Escape.into(),
    });
    assert!(!ui.get_nested_open() && ui.get_dialog_open());
    assert!(ui.get_nested_origin_focused());
    ui.window().dispatch_event(WindowEvent::KeyPressRepeated {
        text: Key::Escape.into(),
    });
    assert!(ui.get_dialog_open(), "repeat after closing nested");
    ui.window().dispatch_event(WindowEvent::KeyReleased {
        text: Key::Escape.into(),
    });
    key(ui, Key::Escape, false);
    assert!(!ui.get_dialog_open() && ui.get_origin_focused());
    println!("nested: active layer, held Escape and independent return targets");

    ui.set_scenario(0);
    for hidden in [false, true] {
        ui.invoke_show_case();
        wait(20).await;
        ui.set_disabled_origin(!hidden);
        ui.set_hidden_origin(hidden);
        key(ui, Key::Escape, false);
        assert!(ui.get_fallback_focused());
        ui.set_disabled_origin(false);
        ui.set_hidden_origin(false);
    }

    let trace = ui.get_trace();
    ui.set_dialog_open(true);
    wait(20).await;
    assert!(ui.get_dialog_focused());
    ui.set_dialog_open(false);
    assert_eq!(ui.get_trace(), trace);
    println!("binding: silent host updates and return fallback when origin is disabled or hidden");

    ui.set_scenario(1);
    ui.set_alert_variant(AlertDialogVariant::Destructive);
    ui.invoke_show_case();
    wait(25).await;
    key(ui, Key::Return, false);
    assert!(!ui.get_alert_open());
    assert!(ui.get_trace().ends_with("open close closed primary "));
    println!("alert: primary autofocus and close before action");

    ui.set_scenario(4);
    ui.invoke_show_case();
    for (requested, x, y, expected) in [
        (OverlayPlacement::Top, 282.0, 12.0, OverlayPlacement::Bottom),
        (
            OverlayPlacement::Bottom,
            282.0,
            395.0,
            OverlayPlacement::Top,
        ),
        (OverlayPlacement::Left, 12.0, 196.0, OverlayPlacement::Right),
        (
            OverlayPlacement::Right,
            568.0,
            196.0,
            OverlayPlacement::Left,
        ),
    ] {
        ui.set_placement(requested);
        ui.set_anchor_x(x);
        ui.set_anchor_y(y);
        assert_eq!(ui.get_actual_placement(), expected);
    }
    ui.set_flip(false);
    assert_eq!(ui.get_actual_placement(), OverlayPlacement::Right);
    ui.set_flip(true);
    ui.set_anchor_x(282.0);
    ui.set_anchor_y(196.0);
    ui.set_placement(OverlayPlacement::Bottom);
    ui.set_aligned_start(true);
    assert_eq!(ui.get_left_edge(), 282.0);
    ui.set_rtl(true);
    assert_eq!(ui.get_left_edge(), 16.0);
    ui.set_no_arrow(true);
    assert_eq!(ui.get_top_edge(), 236.0);
    ui.set_popover_open(false);
    assert_eq!(ui.get_popover_opacity(), 0.0);
    println!("popover: four edge flips, disabled flip, live anchor reflow, RTL and reduced motion");

    ui.set_rtl(false);
    ui.set_aligned_start(false);
    ui.set_no_arrow(false);
    ui.global::<ChrovelleafTheme>().set_reduced_motion(false);
    ui.set_popover_open(true);
    wait(85).await;
    let entrance = ui.get_popover_opacity();
    assert!(
        0.0 < entrance && entrance < 1.0,
        "animated entrance {entrance}"
    );
    ui.set_popover_open(false);
    wait(55).await;
    let exit = ui.get_popover_opacity();
    assert!(0.0 < exit && exit < 1.0, "animated exit {exit}");
    ui.set_popover_open(true);
    wait(240).await;
    assert_eq!(ui.get_popover_opacity(), 1.0);
    ui.set_popover_open(false);
    wait(230).await;
    println!("motion: entrance interrupted by close, then reopened during exit");

    ui.set_scenario(8);
    ui.invoke_focus_before();
    pointer(ui, 290.0, 206.0, None, Left);
    wait(700).await;
    assert!(!ui.get_tooltip_open());
    wait(880).await;
    assert!(ui.get_tooltip_open());
    pointer(ui, 5.0, 5.0, None, Left);
    wait(225).await;
    assert!(ui.get_tooltip_open());
    wait(340).await;
    assert!(!ui.get_tooltip_open());
    key(ui, Key::Tab, false);
    wait(25).await;
    assert!(ui.get_origin_focused() && ui.get_tooltip_open());
    key(ui, Key::Escape, false);
    assert!(!ui.get_tooltip_open() && ui.get_origin_focused());
    ui.invoke_focus_before();
    pointer(ui, 290.0, 206.0, None, Left);
    wait(1550).await;
    assert!(ui.get_tooltip_open());
    pointer(ui, 290.0, 206.0, Some(true), Left);
    wait(20).await;
    assert!(
        !ui.get_tooltip_open(),
        "pointer press dismisses showing tooltip"
    );
    pointer(ui, 290.0, 206.0, Some(false), Left);
    println!(
        "tooltip: cold hover, leave delay, immediate keyboard focus, Escape and pointer press"
    );

    ui.set_scenario(6);
    pointer(ui, 290.0, 204.0, None, Left);
    pointer(ui, 290.0, 204.0, Some(true), Left);
    assert!(!ui.get_help_open());
    pointer(ui, 290.0, 204.0, Some(false), Left);
    wait(25).await;
    assert!(ui.get_help_open());
    key(ui, Key::Escape, false);
    assert!(!ui.get_help_open());

    ui.set_scenario(7);
    ui.invoke_show_case();
    wait(25).await;
    assert!(ui.get_container_open());
    key(ui, Key::Escape, false);
    assert!(
        !ui.get_container_open()
            && ui
                .get_trace()
                .ends_with("container-open container-dismissed ")
    );
    println!("contextual help and dialog container: committed opening and Escape dismissal");
}

async fn capture(ui: &OverlaysFixture, output: &Path) -> Result<(), Box<dyn Error>> {
    fs::create_dir_all(output)?;
    let scale = ui.window().scale_factor();
    let mut geometry = String::from("theme,scale,case,x,y,width,height\n");
    for (theme, dark) in [("light", false), ("dark", true)] {
        ui.global::<ChrovelleafTheme>().set_dark(dark);
        ui.global::<ChrovelleafTheme>().set_reduced_motion(true);
        for (name, scenario, placement, x, y, takeover, rtl) in [
            (
                "dialog",
                0,
                OverlayPlacement::Bottom,
                282.0,
                196.0,
                false,
                false,
            ),
            (
                "alert",
                1,
                OverlayPlacement::Bottom,
                282.0,
                196.0,
                false,
                false,
            ),
            (
                "custom",
                2,
                OverlayPlacement::Bottom,
                282.0,
                196.0,
                false,
                false,
            ),
            (
                "fullscreen",
                3,
                OverlayPlacement::Bottom,
                282.0,
                196.0,
                false,
                false,
            ),
            (
                "fullscreen-fullscreenTakeover",
                3,
                OverlayPlacement::Bottom,
                282.0,
                196.0,
                true,
                false,
            ),
            (
                "popover",
                4,
                OverlayPlacement::Bottom,
                282.0,
                196.0,
                false,
                false,
            ),
            (
                "help-popover",
                5,
                OverlayPlacement::Bottom,
                282.0,
                196.0,
                false,
                false,
            ),
            (
                "help",
                6,
                OverlayPlacement::Bottom,
                282.0,
                196.0,
                false,
                false,
            ),
            (
                "container",
                7,
                OverlayPlacement::Bottom,
                282.0,
                196.0,
                false,
                false,
            ),
            (
                "tooltip",
                8,
                OverlayPlacement::Top,
                282.0,
                196.0,
                false,
                false,
            ),
            (
                "popover-top-12",
                4,
                OverlayPlacement::Top,
                282.0,
                12.0,
                false,
                false,
            ),
            (
                "popover-bottom-395",
                4,
                OverlayPlacement::Bottom,
                282.0,
                395.0,
                false,
                false,
            ),
            (
                "popover-left-12",
                4,
                OverlayPlacement::Left,
                12.0,
                196.0,
                false,
                false,
            ),
            (
                "popover-right-568",
                4,
                OverlayPlacement::Right,
                568.0,
                196.0,
                false,
                false,
            ),
            (
                "popover-bottom-start-1-1",
                4,
                OverlayPlacement::Bottom,
                282.0,
                196.0,
                false,
                true,
            ),
        ] {
            ui.set_scenario(scenario);
            ui.set_placement(placement);
            ui.set_anchor_x(x);
            ui.set_anchor_y(y);
            ui.set_takeover(takeover);
            ui.set_rtl(rtl);
            ui.set_aligned_start(rtl);
            ui.set_no_arrow(rtl);
            ui.invoke_show_case();
            wait(45).await;
            let snapshot = ui.window().take_snapshot()?;
            assert_eq!(
                (snapshot.width(), snapshot.height()),
                ((640.0 * scale) as u32, (440.0 * scale) as u32)
            );
            fs::write(
                output.join(format!("{theme}-{scale}-{name}.rgba")),
                snapshot.as_bytes(),
            )?;
            let panel = ui.get_surface_bounds();
            geometry.push_str(&format!(
                "{theme},{scale},{name},{},{},{},{}\n",
                panel.x, panel.y, panel.width, panel.height
            ));
            ui.set_dialog_open(false);
            ui.set_alert_open(false);
            ui.set_custom_open(false);
            ui.set_fullscreen_open(false);
            ui.set_popover_open(false);
            ui.set_help_popover_open(false);
            ui.set_help_open(false);
            ui.set_container_open(false);
            ui.set_tooltip_open(false);
            ui.invoke_focus_before();
        }
    }
    fs::write(output.join(format!("geometry-{scale}.csv")), geometry)?;
    println!("captured light and dark at scale {scale}");
    Ok(())
}

fn main() -> Result<(), Box<dyn Error>> {
    slint::BackendSelector::new()
        .backend_name("winit".into())
        .renderer_name("software".into())
        .select()?;
    let ui = OverlaysFixture::new()?;
    let mut args = std::env::args().skip(1);
    let mode = args.next();
    if mode.as_deref() == Some("--probe") {
        ui.global::<ChrovelleafTheme>().set_reduced_motion(true);
        ui.set_dialog_open(true);
        return Ok(ui.run()?);
    }
    if mode.as_deref() == Some("--demo") {
        let name = args.next().ok_or("pass an overlay demo name")?;
        let number = match name.as_str() {
            "dialog" => 0,
            "alert" => 1,
            "custom" => 2,
            "fullscreen" | "takeover" => 3,
            "popover" => 4,
            "help-popover" => 5,
            "help" => 6,
            "container" => 7,
            "tooltip" => 8,
            "nested" => 9,
            _ => return Err(format!("unknown overlay demo {name}").into()),
        };
        ui.set_scenario(number);
        ui.set_takeover(name == "takeover");
        return Ok(ui.run()?);
    }
    if mode.is_none() {
        return Ok(ui.run()?);
    }
    let weak = ui.as_weak();
    slint::spawn_local(async move {
        let ui = weak.unwrap();
        wait(160).await;
        match mode.as_deref() {
            Some("--verify") => verify(&ui).await,
            Some("--capture") => capture(&ui, Path::new(&args.next().expect("capture directory")))
                .await
                .expect("capture overlay fixture"),
            _ => panic!("expected --probe, --verify or --capture <directory>"),
        }
        slint::quit_event_loop().expect("quit overlay fixture");
    })?;
    ui.run()?;
    Ok(())
}
