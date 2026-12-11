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
    window_key(ui.window(), key, shift);
}

fn window_key(window: &slint::Window, key: Key, shift: bool) {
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
    window_pointer(ui.window(), x, y, event, button);
}

fn window_pointer(
    window: &slint::Window,
    x: f32,
    y: f32,
    event: Option<bool>,
    button: PointerEventButton,
) {
    let position = LogicalPosition::new(x, y);
    let event = match event {
        Some(true) => WindowEvent::PointerPressed { position, button },
        Some(false) => WindowEvent::PointerReleased { position, button },
        None => WindowEvent::PointerMoved { position },
    };
    window.dispatch_event(event);
}

async fn verify_popover_hit_testing(ui: &PopoverHitTestingFixture, live: bool, stock_forced: bool) {
    use i_slint_backend_testing::ElementHandle;

    let pointer =
        |x, y, pressed| window_pointer(ui.window(), x, y, pressed, PointerEventButton::Left);
    let click_child_point = || {
        pointer(ui.get_child_x(), ui.get_child_y(), Some(true));
        pointer(ui.get_child_x(), ui.get_child_y(), Some(false));
    };
    let wheel = || {
        ui.window().dispatch_event(WindowEvent::PointerScrolled {
            position: LogicalPosition::new(ui.get_scroll_x(), ui.get_scroll_y()),
            delta_x: 0.0,
            delta_y: -48.0,
        })
    };
    let escape = || window_key(ui.window(), Key::Escape, false);
    let payload = Rc::new("independent drag");
    let mut data = ui.get_drag_data();
    data.set_user_data(payload.clone());
    ui.set_drag_data(data);
    ui.on_payload_received(move |value| {
        assert_eq!(
            value.user_data().unwrap().downcast::<&str>().ok(),
            Some(payload.clone())
        );
    });

    ui.set_open(true);
    wait(260).await;
    assert!(ui.get_child_focused());
    click_child_point();
    wheel();
    assert_eq!((ui.get_child_actions(), ui.get_under_actions()), (1, 0));
    assert_eq!((ui.get_inner_scroll(), ui.get_under_scroll()), (-48.0, 0.0));

    if stock_forced {
        escape();
        wait(25).await;
        assert!(ui.get_child_focused() && ui.get_surface_opacity() > 0.0);
        click_child_point();
        wheel();
        assert_eq!((ui.get_child_actions(), ui.get_under_actions()), (2, 0));
        assert_eq!((ui.get_inner_scroll(), ui.get_under_scroll()), (-96.0, 0.0));
        println!(
            "stock Slint forced live: arbitrary Button and Flickable still consume click and wheel"
        );
        return;
    }

    pointer(ui.get_child_x(), ui.get_child_y(), Some(true));
    assert!(ui.get_child_pressed());
    escape();
    assert!(!ui.get_open());
    pointer(ui.get_child_x(), ui.get_child_y(), Some(false));
    assert!(!ui.get_child_pressed());
    assert_eq!((ui.get_child_actions(), ui.get_under_actions()), (1, 0));
    assert_eq!(ui.get_dismissals(), 1);
    wait(25).await;
    assert!((0.0..1.0).contains(&ui.get_surface_opacity()) && ui.get_surface_opacity() > 0.0);
    assert_eq!(ui.get_child_focused(), live);
    assert_eq!(ui.get_origin_focused(), !live);
    ui.set_renamed(true);
    assert_eq!(
        ElementHandle::find_by_accessible_label(ui, "Updated independent child").count(),
        usize::from(live)
    );
    let before_scroll = ui.get_inner_scroll();
    click_child_point();
    wheel();
    assert_eq!((ui.get_child_actions(), ui.get_under_actions()), (1, 1));
    assert_eq!(
        (ui.get_inner_scroll(), ui.get_under_scroll()),
        (before_scroll, -48.0)
    );

    pointer(45.0, 120.0, Some(true));
    pointer(62.0, 120.0, None);
    pointer(ui.get_scroll_x(), ui.get_scroll_y(), None);
    pointer(ui.get_scroll_x(), ui.get_scroll_y(), Some(false));
    assert_eq!((ui.get_child_drops(), ui.get_under_drops()), (0, 1));

    if live {
        ui.invoke_focus_child();
        escape();
        assert_eq!(ui.get_dismissals(), 1);
        window_key(ui.window(), Key::Tab, false);
        assert!(ui.get_next_focused());
        ui.invoke_focus_child();
        window_key(ui.window(), Key::Return, false);
        assert_eq!(ui.get_child_actions(), 2);
        let opacity = ui.get_surface_opacity();
        ui.set_open(true);
        assert!(ui.get_child_focused() && (ui.get_surface_opacity() - opacity).abs() < 0.15);
        click_child_point();
        wheel();
        assert_eq!((ui.get_child_actions(), ui.get_under_actions()), (3, 1));
        assert_eq!(
            (ui.get_inner_scroll(), ui.get_under_scroll()),
            (-96.0, -48.0)
        );
        wait(240).await;

        pointer(ui.get_delayed_x(), ui.get_delayed_y(), Some(true));
        wait(160).await;
        assert_eq!(
            ui.get_delayed_presses(),
            1,
            "fixture reaches Flickable's delayed child"
        );
        pointer(ui.get_delayed_x(), ui.get_delayed_y(), Some(false));
        assert_eq!(ui.get_delayed_actions(), 1);
        ui.invoke_focus_child();
        pointer(ui.get_delayed_x(), ui.get_delayed_y(), Some(true));
        assert_eq!(
            ui.get_delayed_presses(),
            1,
            "Flickable has queued the next press"
        );
        escape();
        assert!(ui.get_child_focused());
        wait(160).await;
        assert!(ui.get_surface_opacity() > 0.0);
        pointer(ui.get_delayed_x(), ui.get_delayed_y(), Some(false));
        assert_eq!((ui.get_delayed_presses(), ui.get_delayed_actions()), (1, 1));
        wait(100).await;
        assert!(ui.get_origin_focused());
    } else {
        assert!(ui.get_under_focused());
    }
    assert_eq!(
        ElementHandle::find_by_accessible_label(ui, "Updated independent child").count(),
        0
    );

    ui.set_reduced(true);
    ui.set_open(true);
    wait(45).await;
    escape();
    assert!(ui.get_origin_focused());
    assert_eq!(ui.get_surface_opacity(), 0.0);
    println!("default Popover: live={live}, nested button, independent scroll, drag payload, focus and reduced motion");
}

async fn verify_popover_drag_negotiation(ui: &PopoverHitTestingFixture) {
    use i_slint_core::{
        input::BackendDragEvent,
        items::{AllowedDragActions, DragAction, DropEvent},
        window::WindowInner,
    };

    let pointer =
        |x, y, pressed| window_pointer(ui.window(), x, y, pressed, PointerEventButton::Left);
    ui.set_open(true);
    wait(260).await;
    pointer(ui.get_child_x(), ui.get_child_y(), None);
    assert!(ui.get_child_hovered() && !ui.get_under_hovered());
    ui.set_open(false);
    wait(28).await;
    assert!(
        !ui.get_child_hovered() && ui.get_under_hovered(),
        "stationary pointer after close"
    );
    ui.set_open(true);
    wait(28).await;
    assert!(
        ui.get_child_hovered() && !ui.get_under_hovered(),
        "stationary pointer after reversal"
    );

    let payload = Rc::new("negotiated drag payload");
    let mut data = ui.get_drag_data();
    data.set_user_data(payload.clone());
    ui.set_drag_data(data.clone());
    ui.on_payload_received(move |received| {
        assert_eq!(
            received.user_data().unwrap().downcast::<&str>().ok(),
            Some(payload.clone())
        );
    });
    let allowed = AllowedDragActions {
        copy: true,
        move_: true,
        link: false,
    };
    let window = WindowInner::from_pub(ui.window());
    let event_at = |x, y| {
        let mut event = DropEvent::default();
        event.position = LogicalPosition::new(x, y);
        event.proposed_action = DragAction::Move;
        event.data = data.clone();
        event
    };

    for backend in [false, true] {
        for accepts in [false, true] {
            for moves in [false, true] {
                ui.set_accept_under_drop(accepts);
                ui.set_open(true);
                wait(240).await;
                let (x, y) = (ui.get_scroll_x(), ui.get_scroll_y());
                let before = (
                    ui.get_child_drops(),
                    ui.get_under_drops(),
                    ui.get_under_negotiations(),
                );
                let completions = ui.get_drag_completions();

                if backend {
                    assert_eq!(
                        window.process_drag_event(BackendDragEvent::Move {
                            event: event_at(x, y),
                            allowed
                        }),
                        Some(DragAction::Move)
                    );
                } else {
                    pointer(ui.get_drag_x(), ui.get_drag_y(), Some(true));
                    pointer(ui.get_drag_x() + 14.0, ui.get_drag_y(), None);
                    pointer(x, y, None);
                }
                assert!(ui.get_inner_has_drag());
                ui.set_open(false);
                // Let boundary notifications run without moving the pointer or inventing a drag move.
                wait(25).await;
                assert!(ui.get_surface_opacity() > 0.0);

                let release_x = if moves { x + 2.0 } else { x };
                if moves {
                    if backend {
                        assert_eq!(
                            window.process_drag_event(BackendDragEvent::Move {
                                event: event_at(release_x, y),
                                allowed
                            }),
                            accepts.then_some(DragAction::Copy)
                        );
                    } else {
                        pointer(release_x, y, None);
                    }
                }
                let completed = if backend {
                    window
                        .process_drag_event(BackendDragEvent::Drop {
                            event: event_at(release_x, y),
                            allowed,
                        })
                        .unwrap_or(DragAction::None)
                } else {
                    pointer(release_x, y, Some(false));
                    assert_eq!(ui.get_drag_completions(), completions + 1);
                    ui.get_completed_action()
                };
                let expect_drop = accepts && moves;
                let expected = if expect_drop {
                    DragAction::Copy
                } else {
                    DragAction::None
                };
                assert_eq!(
                    (ui.get_child_drops(), ui.get_under_drops()),
                    (before.0, before.1 + i32::from(expect_drop)),
                    "backend={backend}, accepts={accepts}, moves={moves}"
                );
                assert_eq!(ui.get_under_negotiations() > before.2, moves);
                assert_eq!(completed, expected);
                if expect_drop {
                    assert_eq!(ui.get_under_drop_action(), DragAction::Copy);
                }
                assert!(!ui.get_inner_has_drag());
                println!("exit drag backend={backend} accepts={accepts} moves={moves} operation={completed:?}");
                wait(210).await;
            }
        }
    }
}

async fn verify_popover_live_exit(ui: &PopoverLiveExitFixture) {
    use i_slint_backend_testing::ElementHandle;

    let pointer = |press| {
        window_pointer(
            ui.window(),
            ui.get_first_x(),
            ui.get_first_y(),
            Some(press),
            PointerEventButton::Left,
        );
    };
    let click = || {
        pointer(true);
        pointer(false);
    };
    let escape = || window_key(ui.window(), Key::Escape, false);

    ui.set_open(true);
    wait(260).await;
    assert!(ui.get_first_focused() && ui.get_pointer_interactive());
    click();
    assert_eq!(
        (ui.get_first_activations(), ui.get_under_activations()),
        (1, 0)
    );
    pointer(true);
    assert!(ui.get_first_pressed());
    escape();
    assert!(!ui.get_open() && !ui.get_pointer_interactive() && !ui.get_first_pressed());
    pointer(false);
    assert_eq!(
        (ui.get_first_activations(), ui.get_under_activations()),
        (1, 0)
    );
    assert_eq!(ui.get_dismissals(), 1);

    wait(24).await;
    assert!(ui.get_surface_opacity() > 0.0 && ui.get_surface_opacity() < 1.0);
    assert!(ui.get_first_focused());
    escape();
    assert_eq!(ui.get_dismissals(), 1);
    ui.set_changed(true);
    click();
    assert_eq!(
        (ui.get_first_activations(), ui.get_under_activations()),
        (1, 1)
    );
    assert!(ui.get_under_focused());
    ui.window().dispatch_event(WindowEvent::PointerScrolled {
        position: LogicalPosition::new(ui.get_first_x(), ui.get_first_y()),
        delta_x: 0.0,
        delta_y: -24.0,
    });
    assert_eq!(ui.get_under_scrolls(), 1);

    ui.invoke_focus_first();
    assert!(ui.get_first_focused());
    window_key(ui.window(), Key::Tab, false);
    assert!(ui.get_next_focused());
    ui.invoke_focus_first();
    window_key(ui.window(), Key::Return, false);
    assert_eq!(ui.get_first_activations(), 2);
    ElementHandle::find_by_accessible_label(ui, "Updated child")
        .next()
        .expect("the updated live button has an accessibility node")
        .invoke_accessible_default_action();
    assert_eq!(ui.get_first_activations(), 3);

    window_key(ui.window(), Key::Tab, false);
    assert!(ui.get_next_focused());
    let partial_opacity = ui.get_surface_opacity();
    ui.set_open(true);
    assert!(
        ui.get_pointer_interactive() && (ui.get_surface_opacity() - partial_opacity).abs() < 0.15
    );
    wait(30).await;
    assert!(ui.get_next_focused());
    click();
    assert_eq!(
        (ui.get_first_activations(), ui.get_under_activations()),
        (4, 1)
    );

    wait(220).await;
    ui.set_changed(false);
    let activations = ui.get_first_activations();
    ui.window().dispatch_event(WindowEvent::KeyPressed {
        text: Key::Return.into(),
    });
    ui.set_open(false);
    ui.window().dispatch_event(WindowEvent::KeyReleased {
        text: Key::Return.into(),
    });
    assert_eq!(ui.get_first_activations(), activations + 1);
    wait(45).await;
    ui.set_changed(true);
    ui.set_occluded(true);
    let image = ui
        .window()
        .take_snapshot()
        .expect("live popover framebuffer");
    let scale = ui.window().scale_factor();
    let y = (ui.get_marker_y() * scale).round() as usize;
    let sample = |offset: f32| {
        let x = ((ui.get_marker_x() + offset) * scale).round() as usize;
        image.as_slice()[y * image.width() as usize + x]
    };
    let covered = sample(30.0);
    let exposed = sample(90.0);
    assert_eq!((covered.r, covered.g, covered.b), (0, 170, 0));
    assert!(
        exposed.b > exposed.r.saturating_add(30),
        "updated blue survives under the fading surface"
    );
    ui.set_occluded(false);
    wait(220).await;
    assert!(ui.get_origin_focused());
    assert_eq!(
        ElementHandle::find_by_accessible_label(ui, "Updated child").count(),
        0
    );

    #[cfg(feature = "overlay-exit-paint")]
    {
        ui.set_open(true);
        wait(250).await;
        ui.set_open(false);
        wait(24).await;
        click();
        wait(220).await;
        assert!(ui.get_under_focused() && !ui.get_origin_focused());
    }

    ui.set_reduced(true);
    ui.set_open(true);
    wait(25).await;
    ui.set_open(false);
    wait(22).await;
    assert!(ui.get_origin_focused() && ui.get_surface_opacity() == 0.0);
    assert_eq!(
        ElementHandle::find_by_accessible_label(ui, "Updated child").count(),
        0
    );
    println!("fixture: live popover pointer-through, keyboard and AX actions, updated paint, reversal and focus");
}

async fn verify_modal_live_exit(ui: &ModalLiveExitFixture) {
    use i_slint_backend_testing::ElementHandle;

    ui.set_open(true);
    wait(320).await;
    assert!(ui.get_first_focused());
    window_key(ui.window(), Key::Escape, false);
    assert!(!ui.get_open() && ui.get_first_focused());
    ui.set_changed(true);
    wait(18).await;
    assert!(ui.get_surface_opacity() > 0.0 && ui.get_surface_opacity() < 1.0);
    assert_eq!(ui.get_dismissals(), 1);
    ui.window().dispatch_event(WindowEvent::KeyPressed {
        text: Key::Escape.into(),
    });
    assert_eq!(
        ui.get_app_escape_presses(),
        0,
        "a new Escape inside the exiting dialog stays in its scope"
    );
    ui.window().dispatch_event(WindowEvent::KeyPressRepeated {
        text: Key::Escape.into(),
    });
    ui.window().dispatch_event(WindowEvent::KeyReleased {
        text: Key::Escape.into(),
    });
    assert_eq!(ui.get_app_escape_repeats(), 1);
    assert_eq!(ui.get_dismissals(), 1);
    assert!(!ui.get_open() && ui.get_first_focused());
    assert_eq!(
        ElementHandle::find_by_accessible_label(ui, "Updated child").count(),
        1
    );
    window_key(ui.window(), Key::Tab, false);
    assert!(ui.get_next_focused());
    ui.invoke_focus_child();
    assert!(ui.get_first_focused());
    window_key(ui.window(), Key::Return, false);
    assert_eq!(ui.get_activations(), 1);
    for event in [Some(true), Some(false)] {
        window_pointer(
            ui.window(),
            ui.get_first_x(),
            ui.get_first_y(),
            event,
            PointerEventButton::Left,
        );
    }
    assert_eq!(ui.get_activations(), 2);
    ui.invoke_focus_child();
    window_key(ui.window(), Key::Tab, false);
    ui.set_open(true);
    wait(20).await;
    assert!(ui.get_next_focused());
    wait(250).await;
    ui.set_changed(false);
    ui.set_open(false);
    ui.set_changed(true);
    wait(35).await;
    let image = ui.window().take_snapshot().expect("live modal framebuffer");
    let scale = ui.window().scale_factor();
    let x = (ui.get_marker_x() * scale).round() as usize;
    let y = (ui.get_marker_y() * scale).round() as usize;
    let pixel = image.as_slice()[y * image.width() as usize + x];
    assert!(pixel.b > pixel.r.saturating_add(25));
    wait(240).await;
    assert!(ui.get_origin_focused());
    assert_eq!(
        ElementHandle::find_by_accessible_label(ui, "Updated child").count(),
        0
    );
    ui.set_reduced(true);
    ui.set_open(true);
    wait(30).await;
    ui.set_open(false);
    wait(20).await;
    assert!(ui.get_origin_focused() && ui.get_surface_opacity() == 0.0);
    #[cfg(feature = "overlay-exit-paint")]
    {
        ui.set_reduced(false);
        ui.set_open(true);
        wait(320).await;
        window_key(ui.window(), Key::Escape, false);
        wait(20).await;
        assert!(!ui.get_open() && ui.get_surface_opacity() > 0.0);
        ui.invoke_focus_outside();
        assert!(ui.get_outside_focused());
        ui.window().dispatch_event(WindowEvent::KeyPressed {
            text: Key::Escape.into(),
        });
        ui.window().dispatch_event(WindowEvent::KeyPressRepeated {
            text: Key::Escape.into(),
        });
        ui.window().dispatch_event(WindowEvent::KeyReleased {
            text: Key::Escape.into(),
        });
        assert_eq!(ui.get_app_escape_presses(), 1);
        assert_eq!(ui.get_app_escape_repeats(), 2);
        assert_eq!(ui.get_dismissals(), 2);
        wait(240).await;
        assert!(ui.get_outside_focused() && !ui.get_origin_focused());
    }
    ui.set_reduced(false);
    ui.set_keyboard_dismiss_disabled(true);
    ui.set_open(true);
    wait(320).await;
    ui.set_open(false);
    wait(18).await;
    assert!(ui.get_surface_opacity() > 0.0 && ui.get_first_focused());
    let presses = ui.get_app_escape_presses();
    let dismissals = ui.get_dismissals();
    window_key(ui.window(), Key::Escape, false);
    assert_eq!(ui.get_app_escape_presses(), presses + 1);
    assert_eq!(ui.get_dismissals(), dismissals);
    wait(180).await;
    println!(
        "fixture: modal child paint, updated AX name, pointer, Tab, scoped Escape, reversal and return focus"
    );
}

#[cfg(feature = "overlay-exit-paint")]
fn exit_paint_pixels(ui: &OverlayExitFixture, stage: &str) -> usize {
    let image = ui
        .window()
        .take_snapshot()
        .expect("overlay exit framebuffer");
    let red = image
        .as_bytes()
        .chunks_exact(4)
        .filter(|pixel| pixel[0] > 200 && pixel[1] < 150 && pixel[2] < 150)
        .count();
    println!(
        "fixture: {stage} opacity={} redPixels={red}",
        ui.get_surface_opacity()
    );
    red
}

#[cfg(feature = "overlay-exit-paint")]
fn verify_partial_exit_alpha(ui: &OverlayExitFixture, stage: &str) {
    let before = ui.get_surface_opacity();
    let frame = ui
        .window()
        .take_snapshot()
        .expect("partial overlay framebuffer");
    let after = ui.get_surface_opacity();
    assert!(
        before > 0.0 && after > 0.0 && before < 1.0 && after < 1.0,
        "{stage}"
    );
    let scale = ui.window().scale_factor();
    let pixel = |x: f32, y: f32| {
        frame.as_slice()
            [(y * scale).round() as usize * frame.width() as usize + (x * scale).round() as usize]
    };
    let panel = pixel(ui.get_panel_pixel_x(), ui.get_panel_pixel_y());
    let content = pixel(ui.get_marker_x(), ui.get_marker_y());
    println!("fixture: {stage} opacity {before}..{after} panel={panel:?} content={content:?}");
    // The new background is blue. The white chrome preserves equal red and green,
    // with minor blue loss from the shadows. Opaque red content attenuates blue once.
    assert!(
        panel.b >= 235 && panel.r.abs_diff(panel.g) <= 3,
        "stale backdrop in {stage}"
    );
    let expected_blue = 255.0 * (1.0 - after);
    let tolerance = 13.0 + 255.0 * (after - before).abs();
    assert!(
        (f32::from(content.b) - expected_blue).abs() <= tolerance,
        "incorrect content alpha in {stage}"
    );
}

#[cfg(feature = "overlay-exit-paint")]
async fn verify_exit_paint(ui: &OverlayExitFixture, sample_calls: &Cell<u32>) {
    use i_slint_backend_testing::ElementHandle;

    ui.set_open(true);
    wait(250).await;
    let full = exit_paint_pixels(ui, "open");
    let scale = ui.window().scale_factor();
    let marker_area = ((120.0 * scale).round() * (36.0 * scale).round()) as usize;
    assert!(full >= marker_area * 95 / 100);
    assert!(ui.get_action_focused());
    assert_eq!(
        ElementHandle::find_by_accessible_label(ui, "Child").count(),
        1
    );

    let calls_before_exit = sample_calls.get();
    ui.invoke_dismiss();
    assert_eq!(sample_calls.get(), calls_before_exit + 2);
    wait(20).await;
    let exit = exit_paint_pixels(ui, "exit20");
    assert!(
        ui.get_surface_opacity() > 0.0,
        "paint remains while the exit is staged or running"
    );
    assert!(ui.get_origin_focused());
    assert_eq!(
        ElementHandle::find_by_accessible_label(ui, "Child").count(),
        0
    );
    ui.invoke_focus_action();
    assert!(!ui.get_action_focused());
    ui.invoke_focus_origin();
    window_key(ui.window(), Key::Tab, false);
    assert!(ui.get_under_focused() && !ui.get_action_focused());
    let (x, y) = (ui.get_action_x(), ui.get_action_y());
    for event in [Some(true), Some(false)] {
        window_pointer(ui.window(), x, y, event, PointerEventButton::Left);
    }
    assert_eq!(ui.get_background_activations(), 1);
    assert_eq!(ui.get_child_activations(), 0);
    assert!(exit >= full * 95 / 100, "the child disappeared during exit");

    ui.set_open(true);
    wait(20).await;
    assert!(exit_paint_pixels(ui, "reopen") >= full * 95 / 100);
    wait(220).await;
    assert!(exit_paint_pixels(ui, "settled") >= marker_area * 95 / 100);

    ui.invoke_retain_exit_paint();
    ui.set_open(false);
    wait(20).await;
    assert!(exit_paint_pixels(ui, "controlled-exit") >= full * 95 / 100);
    wait(220).await;
    assert_eq!(exit_paint_pixels(ui, "finished"), 0);

    ui.set_open(true);
    ui.set_reduced_motion(true);
    wait(25).await;
    let calls_before_reduced_motion = sample_calls.get();
    ui.invoke_dismiss();
    wait(20).await;
    assert_eq!(sample_calls.get(), calls_before_reduced_motion);
    assert_eq!(exit_paint_pixels(ui, "reduced-motion"), 0);
    assert_eq!(ui.get_surface_opacity(), 0.0);
    assert!(ui.get_origin_focused() && !ui.get_action_focused());

    ui.set_reduced_motion(false);
    ui.set_clip_case(true);
    ui.set_open(true);
    wait(250).await;
    let clipped = exit_paint_pixels(ui, "clipped-open");
    assert!(clipped > 0 && clipped < marker_area * 85 / 100);
    ui.invoke_dismiss();
    wait(20).await;
    let clipped_exit = exit_paint_pixels(ui, "clipped-exit");
    assert!(clipped_exit >= clipped * 95 / 100 && clipped_exit <= clipped * 105 / 100);

    wait(220).await;
    ui.set_clip_case(false);
    ui.set_translucent(true);
    ui.set_backdrop_color(slint::Color::from_rgb_u8(0, 255, 0));
    ui.set_open(true);
    wait(250).await;
    ui.invoke_dismiss();
    // A close-to-open reversal shortens with the distance remaining. Sample
    // the actual exit before reversing so the rise has a visible interior.
    let start = std::time::Instant::now();
    while ui.get_surface_opacity() > 0.55 {
        assert!(
            start.elapsed() < Duration::from_secs(2),
            "exit did not start"
        );
        wait(5).await;
    }
    let at_reverse = ui.get_surface_opacity();
    assert!(at_reverse > 0.0, "missed the intermediate exit frame");
    ui.set_open(true);
    while ui.get_surface_opacity() <= at_reverse {
        assert!(
            start.elapsed() < Duration::from_secs(2),
            "reopen did not rise"
        );
        wait(5).await;
    }
    assert!(
        ui.get_surface_opacity() < 0.97,
        "first reversal must still be in progress"
    );
    ui.invoke_dismiss();
    ui.set_backdrop_color(slint::Color::from_rgb_u8(0, 0, 255));
    wait(20).await;
    verify_partial_exit_alpha(ui, "second-exit");
    ui.set_open(true);
    wait(20).await;
    verify_partial_exit_alpha(ui, "second-reversal");

    let other = OverlayExitFixture::new().expect("second window");
    other.set_frameless(ui.get_frameless());
    other
        .global::<OverlayExitCapture>()
        .on_sample(chrovelleaf::overlays::exit_paint_sampler(other.as_weak()));
    let disposed_sampler = chrovelleaf::overlays::exit_paint_sampler(other.as_weak());
    other.show().expect("show second window");
    other.set_open(true);
    wait(250).await;
    other.invoke_dismiss();
    wait(20).await;
    assert!(exit_paint_pixels(&other, "second-window-exit") > 0);
    assert!(ui.get_open());
    other.hide().expect("hide second window");
    drop(other);
    assert_eq!(disposed_sampler(0.0, 0.0, 1.0, 1.0, false).size().width, 0);
    assert_eq!(disposed_sampler(0.0, 0.0, 1.0, 1.0, true).size().width, 0);
    println!("fixture: independent windows and disposed sampler passed");

    verify_dynamic_exit_paint(ui).await;
}

#[cfg(feature = "overlay-exit-paint")]
async fn verify_dynamic_exit_paint(ui: &OverlayExitFixture) {
    ui.set_translucent(false);
    ui.set_backdrop_color(slint::Color::from_rgb_u8(255, 255, 255));
    wait(250).await;
    let scale = ui.window().scale_factor();
    let x = (ui.get_marker_x() * scale).round() as usize;
    let y = (ui.get_marker_y() * scale).round() as usize;
    let sample = || {
        let frame = ui
            .window()
            .take_snapshot()
            .expect("dynamic exit framebuffer");
        frame.as_slice()[y * frame.width() as usize + x]
    };
    assert!(sample().g < 5, "settled marker should be red");

    // Change paint and dismiss in the same event-loop turn. There has been no
    // presented blue frame that the adapter could use as a cache.
    ui.set_marker_color(slint::Color::from_argb_u8(192, 0, 0, 255));
    window_key(ui.window(), Key::Escape, false);
    assert!(!ui.get_open());
    ui.set_marker_color(slint::Color::from_rgb_u8(0, 255, 0));
    wait(20).await;

    let verify_blue = |stage| {
        let pixel = sample();
        let opacity = ui.get_surface_opacity();
        println!("fixture: dynamic {stage} opacity={opacity} pixel={pixel:?}");
        assert_eq!(pixel.a, 255);
        assert!(pixel.r.abs_diff(pixel.g) <= 4 && pixel.b >= 245, "{stage}");
        assert!(
            (f32::from(pixel.r) - (255.0 - 192.0 * opacity)).abs() <= 12.0,
            "{stage}"
        );
        opacity
    };
    assert!(verify_blue("first") > 0.8);
    for _ in 0..7 {
        if ui.get_surface_opacity() < 0.92 {
            break;
        }
        wait(12).await;
    }
    assert!((0.1..0.92).contains(&verify_blue("intermediate")));
    wait(250).await;
    assert_eq!(sample(), slint::Rgba8Pixel::new(255, 255, 255, 255));

    ui.set_open(true);
    wait(250).await;
    assert!(
        sample().r < 5 && sample().g > 250,
        "reopening should paint the live green marker"
    );
}

fn handover_step(ui: &TooltipHandoverFixture, step: &str, expected: &str, paint: &str) {
    let open = match (ui.get_a_open(), ui.get_b_open()) {
        (false, false) => "",
        (true, false) => "a",
        (false, true) => "b",
        (true, true) => "ab",
    };
    assert_eq!(open, expected, "{step}");
    let (a, b) = (ui.get_a_opacity(), ui.get_b_opacity());
    match (paint, expected) {
        ("instant", "a") => assert_eq!((a, b), (1.0, 0.0), "{step}"),
        ("instant", "b") => assert_eq!((a, b), (0.0, 1.0), "{step}"),
        ("enter", "a") => assert!(a < 1.0, "{step}: opacity {a}"),
        ("enter", "b") => assert!(b < 1.0, "{step}: opacity {b}"),
        ("exit", "") => assert!(a > 0.0, "{step}: opacity {a}"),
        ("exit-b", "") => assert!(b > 0.0, "{step}: opacity {b}"),
        _ => {}
    }
    let paint = if paint.is_empty() {
        String::new()
    } else {
        format!(r#","paint":"{paint}""#)
    };
    println!(r#"handover {{ "step":"{step}", "open":"{open}"{paint} }}"#);
}

async fn verify_tooltip_handover(ui: &TooltipHandoverFixture, frameless: bool) {
    use PointerEventButton::Left;
    let target = |x, y, event| window_pointer(ui.window(), x, y, event, Left);
    target(64.0, 114.0, None);
    wait(150).await;
    handover_step(ui, "cold-wait", "", "");
    target(144.0, 114.0, None);
    wait(235).await;
    handover_step(ui, "replace-pending", "", "");
    wait(150).await;
    handover_step(ui, "cold-open", "b", "enter");
    target(64.0, 114.0, None);
    wait(33).await;
    handover_step(ui, "pointer-handover", "a", "instant");
    target(5.0, 64.0, None);
    wait(85).await;
    handover_step(ui, "delayed-leave", "a", "");
    target(64.0, 114.0, None);
    wait(125).await;
    handover_step(ui, "reenter", "a", "instant");
    target(5.0, 64.0, None);
    wait(185).await;
    handover_step(ui, "ordinary-exit", "", "exit");
    target(64.0, 114.0, None);
    wait(34).await;
    handover_step(ui, "reverse-exit", "a", "instant");
    target(144.0, 114.0, None);
    wait(34).await;
    handover_step(ui, "warm-replacement", "b", "instant");
    target(144.0, 114.0, Some(true));
    wait(15).await;
    target(144.0, 114.0, Some(false));
    wait(35).await;
    handover_step(ui, "press-dismiss", "", "exit-b");
    target(5.0, 64.0, None);
    wait(525).await;
    target(64.0, 114.0, None);
    wait(70).await;
    handover_step(ui, "cooldown-expired", "", "");
    target(64.0, 114.0, Some(true));
    wait(15).await;
    target(64.0, 114.0, Some(false));
    wait(380).await;
    handover_step(ui, "pending-press", "", "");

    target(5.0, 64.0, None);
    wait(15).await;
    target(64.0, 114.0, None);
    wait(385).await;
    assert!(ui.get_a_open());
    target(64.0, 214.0, None);
    wait(85).await;
    assert!(
        ui.get_a_open() && !ui.get_independent_open(),
        "independent host stays cold"
    );
    wait(315).await;
    assert!(!ui.get_a_open() && ui.get_independent_open());
    println!("fixture: independent host uses its own warm-up");

    let keyboard = TooltipHandoverFixture::new().expect("second tooltip window");
    keyboard.set_frameless(frameless);
    keyboard.show().expect("show second tooltip window");
    wait(150).await;
    keyboard.invoke_focus_before();
    window_key(keyboard.window(), Key::Tab, false);
    wait(33).await;
    handover_step(&keyboard, "cold-focus", "a", "enter");
    window_key(keyboard.window(), Key::Tab, false);
    wait(33).await;
    handover_step(&keyboard, "focus-handover", "b", "instant");
    window_key(keyboard.window(), Key::Escape, false);
    wait(33).await;
    handover_step(&keyboard, "escape-dismiss", "", "");
    keyboard.hide().expect("hide second tooltip window");
}

async fn verify_horizontal_placement(ui: &OverlaysFixture, sample_pixels: bool) {
    use OverlayPlacement::{Left, Right};

    ui.set_scenario(4);
    ui.global::<ChrovelleafTheme>().set_reduced_motion(true);

    ui.global::<ChrovelleafTheme>().set_dark(true);
    ui.set_tall_popover(true);
    ui.set_anchor_y(196.0);
    ui.invoke_show_case();
    wait(30).await;
    for (requested, anchor_x, flip, side, left, visible) in [
        (Right, 282.0, true, Right, 368.0, 272.0),
        (Left, 288.0, true, Left, -64.0, 272.0),
        (Left, 282.0, true, Right, 368.0, 272.0),
        (Right, 288.0, true, Left, -64.0, 272.0),
        (Right, 282.0, false, Right, 368.0, 272.0),
        (Left, 282.0, false, Left, -70.0, 266.0),
        (Right, 541.0, false, Right, 627.0, 13.0),
        (Left, 29.0, false, Left, -323.0, 13.0),
        (Right, 542.0, false, Right, 628.0, 12.0),
        (Left, 28.0, false, Left, -324.0, 12.0),
        (Right, 553.0, false, Right, 639.0, 1.0),
        (Left, 17.0, false, Left, -335.0, 1.0),
        (Right, 568.0, false, Right, 654.0, 0.0),
        (Left, 12.0, false, Left, -340.0, 0.0),
    ] {
        ui.set_placement(requested);
        ui.set_anchor_x(anchor_x);
        ui.set_flip(flip);
        let case = format!("{requested:?} at {anchor_x}, flip={flip}");
        assert_eq!(ui.get_actual_placement(), side, "{case}");
        let bounds = ui.get_surface_bounds();
        assert_eq!(
            (bounds.x, bounds.y, bounds.width, bounds.height),
            (left, 178.0, 336.0, 68.0),
            "{case}"
        );

        let clipped = ((bounds.x + bounds.width).min(640.0) - bounds.x.max(0.0)).max(0.0);
        assert_eq!(clipped, visible, "{case} viewport intersection");

        if sample_pixels {
            // Sample below the rounded corners and away from the arrow and trigger.
            let image = ui
                .window()
                .take_snapshot()
                .expect("horizontal overlay snapshot");
            let scale = ui.window().scale_factor();
            let stride = image.width() as usize * 4;
            let row = ((bounds.y + 12.5) * scale) as usize * stride;
            let fill_pixels = image.as_bytes()[row..row + stride]
                .chunks_exact(4)
                .filter(|pixel| pixel[..3] == [0x22, 0x22, 0x22])
                .count();
            assert_eq!(
                fill_pixels,
                (visible * scale).round() as usize,
                "{case} viewport clipping"
            );
        }
    }
    ui.global::<ChrovelleafTheme>().set_dark(false);
    ui.set_tall_popover(false);
    ui.set_popover_open(false);
    let measured = if sample_pixels {
        "clipped fill widths"
    } else {
        "viewport intersections"
    };
    println!("popover: 14 horizontal rectangles and {measured}");
}

async fn verify_focus(ui: &OverlaysFixture) {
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

    ui.invoke_show_case();
    wait(25).await;
    key(ui, Key::Tab, false);
    assert!(ui.get_first_focused());
    ui.set_first_enabled(false);
    wait(20).await;
    key(ui, Key::Tab, false);
    wait(20).await;
    assert!(ui.get_last_focused() && !ui.get_fallback_focused() && !ui.get_origin_focused());
    key(ui, Key::Escape, false);
    assert!(!ui.get_dialog_open() && ui.get_origin_focused());
    ui.set_first_enabled(true);

    ui.set_last_enabled(false);
    ui.invoke_show_case();
    wait(25).await;
    key(ui, Key::Tab, false);
    assert!(ui.get_first_focused());
    ui.set_first_enabled(false);
    wait(20).await;
    key(ui, Key::Tab, false);
    wait(20).await;
    assert!(ui.get_dialog_focused() && !ui.get_fallback_focused());
    key(ui, Key::Escape, false);
    assert!(!ui.get_dialog_open() && ui.get_origin_focused());
    ui.set_first_enabled(true);
    ui.set_last_enabled(true);

    ui.invoke_show_case();
    wait(25).await;
    ui.set_temporary_action(true);
    pointer(ui, 0.0, 0.0, None, Left);
    wait(20).await;
    assert!(ui.get_temporary_focused());
    ui.set_temporary_action(false);
    pointer(ui, 0.0, 0.0, None, Left);
    wait(20).await;
    key(ui, Key::Tab, false);
    wait(20).await;
    assert!(ui.get_first_focused() && !ui.get_fallback_focused());
    key(ui, Key::Escape, false);
    assert!(!ui.get_dialog_open() && ui.get_origin_focused());

    ui.invoke_show_case();
    wait(25).await;
    ui.invoke_focus_before();
    assert!(!ui.get_fallback_focused() && !ui.get_origin_focused());
    key(ui, Key::Tab, true);
    wait(20).await;
    assert!(ui.get_dialog_focused() || ui.get_last_focused() || ui.get_first_focused());
    assert!(!ui.get_fallback_focused());
    key(ui, Key::Escape, false);
    assert!(!ui.get_dialog_open() && ui.get_origin_focused());
    ui.invoke_show_case();
    wait(25).await;
    ui.invoke_focus_unmanaged();
    assert!(ui.get_unmanaged_focused());
    key(ui, Key::Return, false);
    assert_eq!(ui.get_background_activations(), 0);
    key(ui, Key::Tab, false);
    assert!(ui.get_first_focused() && !ui.get_unmanaged_focused());
    key(ui, Key::Escape, false);
    assert!(!ui.get_dialog_open() && ui.get_origin_focused());
    println!("modal focus host: disabled and removed descendants, outside focus attempts, Tab then Escape");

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
    ui.invoke_focus_nested_origin();
    assert!(!ui.get_nested_origin_focused() && !ui.get_fallback_focused());
    key(ui, Key::Tab, false);
    wait(20).await;
    assert!(ui.get_nested_focused() && !ui.get_nested_origin_focused());
    ui.set_temporary_action(true);
    pointer(ui, 0.0, 0.0, None, Left);
    wait(20).await;
    assert!(ui.get_temporary_focused());
    ui.set_temporary_action(false);
    pointer(ui, 0.0, 0.0, None, Left);
    wait(20).await;
    key(ui, Key::Tab, false);
    wait(20).await;
    assert!(ui.get_nested_focused() && !ui.get_nested_origin_focused());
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
}

async fn verify(ui: &OverlaysFixture) {
    use PointerEventButton::Left;

    verify_focus(ui).await;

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
    ui.set_probe_shadow_input(true);
    ui.set_popover_open(true);
    wait(25).await;
    let before = ui.get_background_activations();
    let past_tip = ui.get_top_edge() - 11.0;
    pointer(ui, 317.0, past_tip, Some(true), Left);
    pointer(ui, 317.0, past_tip, Some(false), Left);
    assert!(
        !ui.get_popover_open(),
        "the shadow is outside the open Popover"
    );
    assert_eq!(ui.get_background_activations(), before);
    wait(25).await;
    ui.global::<ChrovelleafTheme>().set_reduced_motion(false);
    wait(20).await;
    ui.set_popover_open(true);
    assert!(
        ui.get_popover_opacity() < 1.0,
        "entrance starts before full opacity"
    );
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
    pointer(ui, 317.0, past_tip, Some(true), Left);
    pointer(ui, 317.0, past_tip, Some(false), Left);
    assert_eq!(ui.get_background_activations(), before + 1);
    assert!(!ui.get_popover_open());
    ui.set_probe_shadow_input(false);
    println!("popover: the shadow is outside while open and passes pointer input on exit");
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

    verify_horizontal_placement(ui, true).await;
}

async fn capture(
    ui: &OverlaysFixture,
    output: &Path,
    arrows_only: bool,
) -> Result<(), Box<dyn Error>> {
    fs::create_dir_all(output)?;
    ui.set_arrow_comparison(arrows_only);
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
            if arrows_only && scenario != 4 {
                continue;
            }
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

async fn capture_arrow_shadows(ui: &OverlaysFixture, output: &Path) -> Result<(), Box<dyn Error>> {
    fs::create_dir_all(output)?;
    let scale = ui.window().scale_factor();
    let mut geometry = String::from("theme,scale,backdrop,case,arrow,side,x,y,width,height\n");
    let mut cost = String::from("scale,arrow,sample,microseconds\n");
    ui.set_align_shadow_control(true);
    ui.global::<ChrovelleafTheme>().set_reduced_motion(true);
    for (theme, dark) in [("light", false), ("dark", true)] {
        ui.global::<ChrovelleafTheme>().set_dark(dark);
        for (backdrop, neutral) in [("neutral", true), ("application", false)] {
            ui.set_arrow_comparison(neutral);
            for (name, placement, x, y) in [
                ("top", OverlayPlacement::Top, 282., 196.),
                ("bottom", OverlayPlacement::Bottom, 282., 196.),
                ("left", OverlayPlacement::Left, 490., 196.),
                ("right", OverlayPlacement::Right, 80., 196.),
                ("corner", OverlayPlacement::Bottom, 0., 196.),
                ("flip", OverlayPlacement::Top, 282., 12.),
                ("tooltip", OverlayPlacement::Top, 282., 196.),
            ] {
                let tooltip = name == "tooltip";
                ui.set_scenario(if tooltip { 8 } else { 4 });
                ui.set_placement(placement);
                ui.set_anchor_x(x);
                ui.set_anchor_y(y);
                let variants: &[&str] = if tooltip {
                    &["control"]
                } else {
                    &["shown", "hidden"]
                };
                for arrow in variants {
                    ui.set_no_arrow(*arrow == "hidden");
                    ui.invoke_show_case();
                    wait(45).await;
                    let snapshot = ui.window().take_snapshot()?;
                    assert_eq!(
                        (snapshot.width(), snapshot.height()),
                        ((640. * scale) as u32, (440. * scale) as u32)
                    );
                    fs::write(
                        output.join(format!("{theme}-{scale}-{backdrop}-{name}-{arrow}.rgba")),
                        snapshot.as_bytes(),
                    )?;
                    let panel = ui.get_surface_bounds();
                    let side = if tooltip {
                        placement
                    } else {
                        ui.get_actual_placement()
                    };
                    geometry.push_str(&format!(
                        "{theme},{scale},{backdrop},{name},{arrow},{side:?},{},{},{},{}\n",
                        panel.x, panel.y, panel.width, panel.height
                    ));
                    if dark && neutral && name == "bottom" {
                        for sample in 0..80 {
                            let start = std::time::Instant::now();
                            let frame = ui.window().take_snapshot()?;
                            let micros = start.elapsed().as_secs_f64() * 1_000_000.;
                            std::hint::black_box(frame);
                            if sample >= 16 {
                                cost.push_str(&format!("{scale},{arrow},{sample},{micros:.3}\n"));
                            }
                        }
                    }
                    ui.set_popover_open(false);
                    ui.set_tooltip_open(false);
                    ui.invoke_focus_before();
                }
            }
        }
    }
    fs::write(
        output.join(format!("shadow-geometry-{scale}.csv")),
        geometry,
    )?;
    fs::write(output.join(format!("shadow-cost-{scale}.csv")), cost)?;
    println!("captured arrow shadow, controls and snapshot cost at scale {scale}");
    Ok(())
}

#[cfg(feature = "overlay-exit-paint")]
fn run_retained_exit_timing(frameless: bool) -> Result<(), Box<dyn Error>> {
    use std::{cell::RefCell, time::Instant};

    const WARM_UP: usize = 2;
    const MEASURED: usize = 9;
    const FRAMES: usize = 24;
    const POLL_MS: u64 = 10;

    let ui = OverlayExitFixture::new()?;
    ui.set_frameless(frameless);
    let clock = Instant::now();
    let sampler = chrovelleaf::overlays::exit_paint_sampler(ui.as_weak());
    let captures = Rc::new(RefCell::new(Vec::with_capacity(2)));
    let recorded = captures.clone();
    ui.global::<OverlayExitCapture>()
        .on_sample(move |x, y, width, height, white| {
            let start = clock.elapsed().as_micros();
            let image = sampler(x, y, width, height, white);
            let end = clock.elapsed().as_micros();
            let size = image.size();
            recorded
                .borrow_mut()
                .push((white, start, end, size.width, size.height));
            image
        });

    let weak = ui.as_weak();
    slint::spawn_local(async move {
        wait(250).await;
        let ui = weak.unwrap();
        let window = ui.window();
        let scale = window.scale_factor();
        assert!(scale == 1.0 || scale == 2.0, "measure at scale 1 or 2");
        let width = (640.0 * scale) as usize;
        let height = (440.0 * scale) as usize;
        println!(
            "retained config 1 {scale} {width} {height} {WARM_UP} {MEASURED} {FRAMES} {POLL_MS}"
        );
        let snapshot_at = |x: usize, y: usize| {
            let start = clock.elapsed().as_micros();
            let frame = window
                .take_snapshot()
                .expect("measure software framebuffer");
            let end = clock.elapsed().as_micros();
            assert_eq!(
                (frame.width() as usize, frame.height() as usize),
                (width, height)
            );
            assert!(x < width && y < height);
            let pixel = frame.as_slice()[y * width + x];
            (start, end, pixel)
        };

        for trial in 0..WARM_UP + MEASURED {
            ui.set_open(true);
            wait(300).await;
            assert_eq!(ui.get_surface_opacity(), 1.0);
            assert!(ui.get_action_focused());
            let x = (ui.get_marker_x() * scale).round() as usize;
            let y = (ui.get_marker_y() * scale).round() as usize;
            let (baseline_start, baseline_end, baseline) = snapshot_at(x, y);
            assert_eq!(
                [baseline.r, baseline.g, baseline.b, baseline.a],
                [255, 0, 0, 255]
            );
            assert!(captures.borrow().is_empty());

            let dispatched = clock.elapsed().as_micros();
            window_key(window, Key::Escape, false);
            let returned = clock.elapsed().as_micros();
            assert!(!ui.get_open());
            assert!(ui.get_origin_focused());

            let mut frames = Vec::with_capacity(FRAMES);
            for index in 0..FRAMES {
                if index != 0 {
                    wait(POLL_MS).await;
                }
                frames.push(snapshot_at(x, y));
            }

            println!(
                "retained trial {trial} {dispatched} {returned} {x} {y} {baseline_start} {baseline_end} {} {} {} {}",
                baseline.r, baseline.g, baseline.b, baseline.a,
            );
            for (white, start, end, w, h) in captures.borrow_mut().drain(..) {
                let pass = if white { "white" } else { "black" };
                println!("retained capture {trial} {pass} {start} {end} {w} {h}");
            }
            for (index, (start, end, pixel)) in frames.into_iter().enumerate() {
                println!(
                    "retained frame {trial} {index} {start} {end} {} {} {} {}",
                    pixel.r, pixel.g, pixel.b, pixel.a,
                );
            }
        }
        println!("retained complete {}", WARM_UP + MEASURED);
        println!("fixture: retained Popover software timing completed");
        wait(350).await;
        slint::quit_event_loop().expect("quit retained paint timing fixture");
    })?;
    ui.run()?;
    Ok(())
}

fn main() -> Result<(), Box<dyn Error>> {
    let mut args = std::env::args().skip(1).peekable();
    let frameless = args.next_if(|arg| arg == "--frameless").is_some();
    let mode = args.next();
    if mode.as_deref() == Some("--verify-headless") {
        i_slint_backend_testing::init_integration_test_with_system_time();
    } else {
        slint::BackendSelector::new()
            .backend_name("winit".into())
            .renderer_name("software".into())
            .select()?;
    }
    #[cfg(feature = "overlay-exit-paint")]
    if mode.as_deref() == Some("--measure-retained-exit") {
        return run_retained_exit_timing(frameless);
    }
    if mode.as_deref() == Some("--verify-popover-drop-negotiation") {
        let ui = PopoverHitTestingFixture::new()?;
        ui.set_frameless(frameless);
        let weak = ui.as_weak();
        slint::spawn_local(async move {
            wait(160).await;
            verify_popover_drag_negotiation(&weak.unwrap()).await;
            wait(350).await;
            slint::quit_event_loop().expect("quit Popover drop negotiation fixture");
        })?;
        ui.run()?;
        return Ok(());
    }
    if matches!(
        mode.as_deref(),
        Some(
            "--verify-general-popover"
                | "--verify-stock-popover"
                | "--prove-stock-forced-live"
                | "--probe-general-popover-ax"
        )
    ) {
        let ui = PopoverHitTestingFixture::new()?;
        ui.set_frameless(frameless);
        if mode.as_deref() != Some("--probe-general-popover-ax") {
            let live = mode.as_deref() == Some("--verify-general-popover");
            let stock_forced = mode.as_deref() == Some("--prove-stock-forced-live");
            ui.set_force_live_exit(stock_forced);
            let weak = ui.as_weak();
            slint::spawn_local(async move {
                wait(160).await;
                verify_popover_hit_testing(&weak.unwrap(), live, stock_forced).await;
                wait(350).await;
                slint::quit_event_loop().expect("quit Popover hit testing fixture");
            })?;
        }
        ui.run()?;
        return Ok(());
    }
    if mode.as_deref() == Some("--verify-popover-live-exit") {
        let ui = PopoverLiveExitFixture::new()?;
        ui.set_frameless(frameless);
        #[cfg(feature = "overlay-exit-paint")]
        ui.global::<OverlayExitCapture>()
            .on_has_visible_focus(chrovelleaf::overlays::exit_focus_guard(ui.as_weak()));
        let weak = ui.as_weak();
        slint::spawn_local(async move {
            wait(160).await;
            verify_popover_live_exit(&weak.unwrap()).await;
            wait(350).await;
            slint::quit_event_loop().expect("quit live popover fixture");
        })?;
        ui.run()?;
        return Ok(());
    }
    if mode.as_deref() == Some("--verify-modal-live-exit") {
        let ui = ModalLiveExitFixture::new()?;
        ui.set_frameless(frameless);
        #[cfg(feature = "overlay-exit-paint")]
        ui.global::<OverlayExitCapture>()
            .on_has_visible_focus(chrovelleaf::overlays::exit_focus_guard(ui.as_weak()));
        let weak = ui.as_weak();
        slint::spawn_local(async move {
            wait(160).await;
            verify_modal_live_exit(&weak.unwrap()).await;
            // Leave a frame-report interval before the display smoke runner observes exit.
            wait(350).await;
            slint::quit_event_loop().expect("quit live modal fixture");
        })?;
        ui.run()?;
        return Ok(());
    }
    #[cfg(feature = "overlay-exit-paint")]
    if matches!(
        mode.as_deref(),
        Some("--verify-exit-paint" | "--probe-exit-paint-timing")
    ) {
        let ui = OverlayExitFixture::new()?;
        ui.set_frameless(frameless);
        let timing = mode.as_deref() == Some("--probe-exit-paint-timing");
        let sample = chrovelleaf::overlays::exit_paint_sampler(ui.as_weak());
        let sample_calls = Rc::new(Cell::new(0));
        if timing {
            ui.global::<OverlayExitCapture>()
                .on_sample(move |x, y, w, h, white| {
                    let start = std::time::Instant::now();
                    let result = sample(x, y, w, h, white);
                    println!(
                        "sample {} {}",
                        if white { "white" } else { "black" },
                        start.elapsed().as_micros()
                    );
                    result
                });
        } else {
            let calls = sample_calls.clone();
            ui.global::<OverlayExitCapture>()
                .on_sample(move |x, y, w, h, white| {
                    calls.set(calls.get() + 1);
                    sample(x, y, w, h, white)
                });
        }
        let weak = ui.as_weak();
        slint::spawn_local(async move {
            wait(160).await;
            let ui = weak.unwrap();
            if timing {
                ui.set_open(true);
                wait(350).await;
                println!(
                    "point {} {} {}",
                    ui.get_marker_x(),
                    ui.get_marker_y(),
                    ui.window().scale_factor()
                );
                wait(1_400).await;
                let stamp = || {
                    std::time::SystemTime::now()
                        .duration_since(std::time::UNIX_EPOCH)
                        .unwrap()
                        .as_micros()
                };
                println!("dismiss {}", stamp());
                window_key(ui.window(), Key::Escape, false);
                println!("returned {}", stamp());
                assert!(!ui.get_open(), "Escape should dismiss the timed overlay");
                wait(750).await;
            } else {
                verify_exit_paint(&ui, &sample_calls).await;
            }
            slint::quit_event_loop().expect("quit overlay exit paint fixture");
        })?;
        ui.run()?;
        return Ok(());
    }
    if mode.as_deref() == Some("--verify-tooltip-handover") {
        let ui = TooltipHandoverFixture::new()?;
        ui.set_frameless(frameless);
        let weak = ui.as_weak();
        slint::spawn_local(async move {
            wait(160).await;
            verify_tooltip_handover(&weak.unwrap(), frameless).await;
            slint::quit_event_loop().expect("quit tooltip handover fixture");
        })?;
        ui.run()?;
        return Ok(());
    }
    let ui = OverlaysFixture::new()?;
    ui.set_frameless(frameless);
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
            Some("--verify-headless") => {
                verify_focus(&ui).await;
                verify_horizontal_placement(&ui, false).await;
            }
            Some("--capture" | "--capture-arrows") => capture(
                &ui,
                Path::new(&args.next().expect("capture directory")),
                mode.as_deref() == Some("--capture-arrows"),
            )
            .await
            .expect("capture overlay fixture"),
            Some("--capture-arrow-shadows") => {
                capture_arrow_shadows(&ui, Path::new(&args.next().expect("capture directory")))
                    .await
                    .expect("capture arrow shadow fixture");
            }
            _ => panic!("expected --probe, --verify, --verify-headless, --capture, --capture-arrows or --capture-arrow-shadows"),
        }
        slint::quit_event_loop().expect("quit overlay fixture");
    })?;
    ui.run()?;
    Ok(())
}
