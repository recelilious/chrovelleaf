// SPDX-License-Identifier: Apache-2.0
use super::*;
use i_slint_core::item_tree::ItemRc;
use slint::private_unstable_api::re_exports::WindowInner;

fn corner(ui: &ModalDelayFixture) -> u8 {
    ui.window()
        .take_snapshot()
        .expect("software frame")
        .as_bytes()[0]
}

fn focus(ui: &ModalDelayFixture) -> ItemRc {
    WindowInner::from_pub(ui.window())
        .focus_item
        .borrow()
        .upgrade()
        .expect("focused item")
}

fn check_child(ui: &ModalDelayFixture, child: &ItemRc) {
    assert!(!ui.get_origin_focused() && !ui.get_outside_focused());
    assert!(
        child.is_visible() && focus(ui) == *child,
        "modal focus changed"
    );
}

#[cfg(test)]
#[test]
fn modal_delay_clock() {
    use i_slint_backend_testing::{mock_elapsed_time, TestingBackend, TestingBackendOptions};
    slint::platform::set_platform(Box::new(TestingBackend::new(TestingBackendOptions {
        mock_time: true,
        threading: false,
        renderer_name: Some("software".into()),
    })))
    .unwrap();
    let ui = ModalDelayFixture::new().unwrap();
    let weak = ui.as_weak();
    ui.global::<OverlayExitCapture>()
        .on_has_visible_focus(move || weak.upgrade().is_some_and(|ui| ui.get_outside_focused()));
    ui.show().unwrap();
    let advance = |ms| {
        mock_elapsed_time(Duration::from_millis(ms));
        for _ in 0..4 {
            let _ = (ui.get_alpha(), ui.get_offset());
            mock_elapsed_time(Duration::ZERO);
        }
    };
    for kind in 0..5 {
        ui.set_kind(kind);
        ui.invoke_focus_origin();
        advance(0);
        for mode in ["dismiss", "reopen", "settled", "reduce", "outside"] {
            let restored = ui.get_restored();
            ui.set_opened(true);
            advance(0);
            advance(80);
            assert_eq!(ui.get_offset(), 20.0);
            assert_eq!(ui.get_alpha(), 0.0);
            // At 80/250 the modal Bézier reaches 0.24859. A black backdrop
            // with 112/255 alpha over gray 128 should leave a channel of 114.
            let channel = corner(&ui);
            assert!(channel.abs_diff(114) <= 1, "backdrop at 80 ms: {channel}");
            let child = focus(&ui);
            check_child(&ui, &child);
            if mode == "settled" {
                advance(330);
                assert_eq!(ui.get_alpha(), 1.0);
            }
            ui.set_opened(false);
            advance(0);
            assert_eq!(ui.get_restored(), restored, "early restore: {kind} {mode}");
            check_child(&ui, &child);
            match mode {
                "settled" => {
                    advance(129);
                    check_child(&ui, &child);
                    advance(1);
                }
                "reopen" => {
                    advance(32);
                    ui.set_opened(true);
                    advance(0);
                    advance(159);
                    assert_eq!(ui.get_alpha(), 0.0);
                    assert!((0.0..20.0).contains(&ui.get_offset()) && ui.get_offset() > 0.0);
                    advance(139);
                    assert_eq!(ui.get_offset(), 0.0);
                    assert!(ui.get_alpha() > 0.0 && ui.get_alpha() < 1.0);
                    advance(112);
                    assert_eq!(ui.get_alpha(), 1.0);
                    check_child(&ui, &child);
                    assert_eq!(ui.get_restored(), restored);
                    ui.set_opened(false);
                    advance(0);
                    advance(130);
                }
                "reduce" => {
                    ui.set_reduced(true);
                    advance(0);
                    ui.set_reduced(false);
                    advance(0);
                }
                _ => {
                    // The 0.24859 return leg lasts about 32 ms.
                    advance(35);
                    assert_eq!(corner(&ui), 128);
                    advance(135);
                    assert!(ui.get_offset() > 0.0 && ui.get_offset() < 20.0);
                    assert_eq!(ui.get_alpha(), 0.0);
                    check_child(&ui, &child);
                    if mode == "outside" {
                        ui.invoke_focus_outside();
                    }
                    advance(159);
                    assert_eq!(ui.get_restored(), restored);
                    advance(1);
                }
            }
            assert_eq!(ui.get_alpha(), 0.0);
            if mode == "outside" {
                assert!(ui.get_outside_focused());
                assert_eq!(ui.get_restored(), restored);
            } else {
                assert!(ui.get_origin_focused(), "origin: {kind} {mode}");
                assert_eq!(ui.get_restored(), restored + 1);
            }
        }
    }
}

#[cfg(test)]
#[test]
fn modal_delay_keys() {
    use i_slint_backend_testing::{init_no_event_loop, mock_elapsed_time};
    use slint::platform::{Key, WindowEvent};
    init_no_event_loop();
    for (kind, primary) in [
        (0, false),
        (1, false),
        (2, false),
        (3, false),
        (4, false),
        (2, true),
    ] {
        let ui = ModalDelayFixture::new().unwrap();
        ui.set_kind(kind);
        ui.show().unwrap();
        let advance = |ms| {
            mock_elapsed_time(Duration::from_millis(ms));
            for _ in 0..4 {
                let _ = (ui.get_alpha(), ui.get_offset());
                mock_elapsed_time(Duration::ZERO);
            }
        };
        ui.invoke_focus_origin();
        advance(0);
        ui.set_opened(true);
        advance(0);
        advance(80);
        let child = focus(&ui);
        check_child(&ui, &child);
        assert_eq!(ui.get_alpha(), 0.0);
        assert_eq!(ui.get_offset(), 20.0);
        let key = if primary { Key::Return } else { Key::Escape };
        let mut events = String::from("close");
        for _ in 0..2 {
            ui.window()
                .dispatch_event(WindowEvent::KeyPressed { text: key.into() });
            ui.window()
                .dispatch_event(WindowEvent::KeyReleased { text: key.into() });
            advance(0);
            if primary {
                events.push_str(" primary");
            }
            assert_eq!(ui.get_events().as_str(), events, "kind {kind}");
            assert_eq!(ui.get_restored(), 0);
            check_child(&ui, &child);
            advance(15);
        }
        advance(299);
        check_child(&ui, &child);
        advance(1);
        assert!(ui.get_origin_focused());
        assert_eq!(ui.get_restored(), 1);
        assert_eq!(ui.get_events().as_str(), events);
        ui.hide().unwrap();
    }
}

pub fn run(frameless: bool) -> Result<(), Box<dyn Error>> {
    let ui = ModalDelayFixture::new()?;
    ui.set_frameless(frameless);
    let weak = ui.as_weak();
    slint::spawn_local(async move {
        wait(150).await;
        platform(false);
        let ui = weak.unwrap();
        let frame = ui.window().take_snapshot().expect("software frame");
        let scale = ui.window().scale_factor();
        if let Ok(requested) = std::env::var("SLINT_SCALE_FACTOR") {
            assert_eq!(scale, requested.parse::<f32>().unwrap());
        }
        assert_eq!(frame.width(), (440.0 * scale).round() as u32);
        assert_eq!(frame.height(), (320.0 * scale).round() as u32);
        println!(
            "{{\"scale\":{scale},\"width\":{},\"height\":{}}}",
            frame.width(),
            frame.height()
        );
        for kind in 0..5 {
            ui.set_kind(kind);
            ui.invoke_focus_origin();
            for mode in ["dismiss", "reopen", "settled"] {
                let restored = ui.get_restored();
                let start = Instant::now();
                ui.set_opened(true);
                if mode == "settled" {
                    until("shown", || ui.get_alpha() == 1.0).await;
                } else {
                    wait(65).await;
                    assert_eq!(ui.get_alpha(), 0.0);
                    assert_eq!(ui.get_offset(), 20.0);
                }
                let child = focus(&ui);
                check_child(&ui, &child);
                let close_ms = start.elapsed().as_millis();
                ui.set_opened(false);
                wait(32).await;
                check_child(&ui, &child);
                assert_eq!(ui.get_restored(), restored);
                if mode == "reopen" {
                    assert_eq!(ui.get_offset(), 20.0);
                    ui.set_opened(true);
                }
                if mode == "settled" {
                    assert_eq!(ui.get_offset(), 0.0);
                    assert!(ui.get_alpha() > 0.0 && ui.get_alpha() < 1.0);
                } else {
                    until("original slide", || ui.get_offset() < 20.0).await;
                    assert_eq!(ui.get_alpha(), 0.0);
                    assert!(ui.get_offset() > 0.0);
                    check_child(&ui, &child);
                }
                let offset = ui.get_offset();
                let alpha = ui.get_alpha();
                let pixel = corner(&ui);
                if mode == "dismiss" {
                    assert_eq!(pixel, 128);
                } else if mode == "reopen" {
                    until("slide endpoint", || ui.get_offset() == 0.0).await;
                    assert!(ui.get_alpha() > 0.0 && ui.get_alpha() < 1.0);
                    until("reopened", || ui.get_alpha() == 1.0).await;
                    check_child(&ui, &child);
                    assert_eq!(ui.get_restored(), restored);
                    ui.set_opened(false);
                }
                until("origin restored", || ui.get_origin_focused()).await;
                assert_eq!(ui.get_restored(), restored + 1);
                assert_eq!(ui.get_alpha(), 0.0);
                println!("{{\"kind\":{kind},\"mode\":\"{mode}\",\"closeMs\":{close_ms},\"offset\":{offset},\"alpha\":{alpha},\"corner\":{pixel},\"endMs\":{},\"restored\":{}}}",start.elapsed().as_millis(),ui.get_restored());
            }
        }
        println!("fixture: modal delay checks completed");
        slint::quit_event_loop().unwrap();
    })?;
    ui.run()?;
    Ok(())
}
