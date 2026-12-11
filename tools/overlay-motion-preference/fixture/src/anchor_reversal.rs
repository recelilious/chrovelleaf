// SPDX-License-Identifier: Apache-2.0
use super::*;

fn check_offset(ui: &MotionFixture, placed: &OverlayAnchor, side: i32) {
    let f = 4.0 * (1.0 - ui.get_opacity_sample());
    let (x, y) = match side {
        0 => (0., -f),
        1 => (f, 0.),
        2 => (0., f),
        _ => (-f, 0.),
    };
    let bounds = ui.get_bounds();
    assert!((bounds.x - placed.x - x).abs() < 0.01, "x {side}: {x}");
    assert!((bounds.y - placed.y - y).abs() < 0.01, "y {side}: {y}");
}

#[cfg(test)]
#[test]
fn anchored_reversals() {
    use i_slint_backend_testing::{init_no_event_loop, mock_elapsed_time};
    init_no_event_loop();
    let ui = MotionFixture::new().unwrap();
    ui.show().unwrap();
    let advance = |ms| {
        mock_elapsed_time(Duration::from_millis(ms));
        for _ in 0..4 {
            let _ = (ui.get_opacity_sample(), ui.get_bounds());
            mock_elapsed_time(Duration::ZERO);
        }
    };
    let change = |open| {
        let alpha = ui.get_opacity_sample();
        ui.set_opened(open);
        advance(0);
        assert_eq!(ui.get_opacity_sample(), alpha);
    };
    for (kind, live) in [(1, false), (1, true), (2, false)] {
        ui.set_kind(kind);
        ui.set_live_popover(live);
        for side in 0..4 {
            ui.set_side(side);
            ui.invoke_focus_origin();
            advance(250);
            change(true);
            advance(200);
            let placed = ui.get_bounds();
            change(false);
            advance(200);
            assert!(ui.get_origin_focused());
            for ms in [17, 50, 80, 140] {
                let restored = ui.get_restored();
                change(true);
                advance(ms);
                let p = ui.get_opacity_sample();
                assert!(p > 0. && p < 1.);
                if ms == 50 {
                    assert!((p - 0.40851).abs() < 0.002, "CSS ease at 50 ms: {p}");
                }
                check_offset(&ui, &placed, side);
                change(false);
                assert_eq!(ui.get_child_focused(), live);
                let span = (200.0 * p).round() as u64;
                advance(span - 2);
                assert!(ui.get_opacity_sample() > 0.);
                assert_eq!(ui.get_child_focused(), live);
                check_offset(&ui, &placed, side);
                advance(4);
                assert_eq!(ui.get_opacity_sample(), 0., "reverse from {p} at {ms} ms");
                assert!(ui.get_origin_focused());
                assert_eq!(ui.get_restored(), restored + i32::from(kind == 1));
            }
            // Reverse twice without visiting either endpoint.
            change(true);
            advance(50);
            change(false);
            advance(32);
            let falling = ui.get_opacity_sample();
            assert!((0.30..0.36).contains(&falling), "falling {falling}");
            check_offset(&ui, &placed, side);
            change(true);
            advance(42);
            let rising = ui.get_opacity_sample();
            assert!((0.65..0.77).contains(&rising), "rising {rising}");
            check_offset(&ui, &placed, side);
            change(false);
            advance((200.0 * rising).round() as u64 + 2);
            assert_eq!(ui.get_opacity_sample(), 0.);
            assert!(ui.get_origin_focused());

            change(true);
            advance(200);
            change(false);
            advance(100);
            let half_exit = ui.get_opacity_sample();
            assert!((half_exit - 0.722).abs() < 0.01, "exit ease: {half_exit}");
            change(true);
            let span = (200.0 * (1.0 - half_exit)).round() as u64;
            advance(span - 2);
            assert!(ui.get_opacity_sample() < 1.);
            check_offset(&ui, &placed, side);
            advance(4);
            assert_eq!(ui.get_opacity_sample(), 1.);
            change(false);
            advance(35);
            ui.set_local_reduced(true);
            advance(0);
            assert_eq!(ui.get_opacity_sample(), 0.);
            ui.set_local_reduced(false);
            advance(0);
            assert_eq!(ui.get_opacity_sample(), 0.);
            assert!(ui.get_origin_focused());
        }
    }
}
#[cfg(test)]
#[test]
fn captured_entry_reverses_from_the_held_frame() {
    use i_slint_backend_testing::{init_no_event_loop, mock_elapsed_time};
    init_no_event_loop();
    let ui = MotionFixture::new().unwrap();
    let calls = Rc::new(Cell::new(0));
    let count = calls.clone();
    ui.global::<OverlayExitCapture>()
        .on_sample(move |_, _, _, _, white| {
            assert_eq!(white, count.get() % 2 == 1);
            count.set(count.get() + 1);
            slint::Image::from_rgba8(slint::SharedPixelBuffer::new(1, 1))
        });
    ui.set_kind(1);
    ui.show().unwrap();
    let step = |ms| {
        mock_elapsed_time(Duration::from_millis(ms));
        for _ in 0..4 {
            let _ = (ui.get_opacity_sample(), ui.get_bounds());
            mock_elapsed_time(Duration::ZERO);
        }
    };
    ui.invoke_focus_origin();
    step(0);
    ui.set_opened(true);
    step(0);
    step(50);
    let held = ui.get_opacity_sample();
    let y = ui.get_bounds().y;
    assert!((held - 0.40851).abs() < 0.002);
    ui.invoke_capture_popover();
    ui.set_opened(false);
    step(0);
    assert_eq!(calls.get(), 2);
    assert!(ui.get_origin_focused());
    assert_eq!(ui.get_opacity_sample(), held);
    // A busy event loop can deliver the one-shot timer a frame late.
    step(17);
    assert_eq!(
        ui.get_opacity_sample(),
        held,
        "opacity jumped at capture handoff"
    );
    assert_eq!(
        ui.get_bounds().y,
        y,
        "translation jumped at capture handoff"
    );
    step(38);
    assert!(ui.get_opacity_sample() > 0. && ui.get_opacity_sample() < held);
    step(46);
    assert_eq!(ui.get_opacity_sample(), 0.);
    assert_eq!(ui.get_restored(), 1);

    // A reopen on the same event-loop tick cancels the pending exit. It must
    // not strand the surface at the opacity of the sampled frame.
    ui.set_opened(true);
    step(0);
    step(50);
    ui.invoke_capture_popover();
    ui.set_opened(false);
    step(0);
    assert_eq!(calls.get(), 4);
    assert_eq!(ui.get_opacity_sample(), held);
    ui.set_opened(true);
    step(0);
    assert_eq!(ui.get_opacity_sample(), held);
    step(60);
    assert!(ui.get_opacity_sample() > held && ui.get_opacity_sample() < 1.);
    step(61);
    assert_eq!(ui.get_opacity_sample(), 1.);
    assert!(ui.get_child_focused());
    assert_eq!(ui.get_restored(), 2);
}
pub async fn verify(ui: &MotionFixture) {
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
    for (kind, live) in [(1, false), (1, true), (2, false)] {
        ui.set_kind(kind);
        ui.set_live_popover(live);
        for side in 0..4 {
            ui.set_side(side);
            ui.invoke_focus_origin();
            ui.set_local_reduced(true);
            ui.set_opened(true);
            wait(30).await;
            assert_eq!(ui.get_opacity_sample(), 1.);
            let placed = ui.get_bounds();
            ui.set_opened(false);
            wait(20).await;
            assert_eq!(ui.get_opacity_sample(), 0.);
            ui.set_local_reduced(false);
            wait(20).await;
            let restored = ui.get_restored();
            ui.set_opened(true);
            until("moving entry", || ui.get_opacity_sample() >= 0.3).await;
            check_offset(ui, &placed, side);
            assert_eq!(ui.get_child_focused(), kind == 1);
            let start = Instant::now();
            ui.set_opened(false);
            until("falling", || {
                ui.get_opacity_sample() < ui.get_opacity_at_change() && !ui.get_opened()
            })
            .await;
            let close_from = ui.get_opacity_at_change();
            let falling = ui.get_opacity_sample();
            assert!(close_from > 0. && close_from < 0.85 && falling > 0.);
            check_offset(ui, &placed, side);
            assert_eq!(ui.get_child_focused(), live);
            until("hidden", || {
                ui.get_opacity_sample() == 0. && ui.get_origin_focused()
            })
            .await;
            let close_ms = start.elapsed().as_millis();
            assert_eq!(ui.get_restored(), restored + i32::from(kind == 1));

            ui.set_opened(true);
            until("full opacity", || ui.get_opacity_sample() == 1.).await;
            ui.set_opened(false);
            until("partial exit", || ui.get_opacity_sample() < 0.7).await;
            check_offset(ui, &placed, side);
            assert_eq!(ui.get_child_focused(), live);
            let start = Instant::now();
            ui.set_opened(true);
            until("rising", || {
                ui.get_opacity_sample() > ui.get_opacity_at_change()
            })
            .await;
            let reopen_from = ui.get_opacity_at_change();
            assert!(reopen_from > 0.2 && reopen_from < 0.75);
            assert!(ui.get_opacity_sample() < 1.);
            check_offset(ui, &placed, side);
            until("reopened", || ui.get_opacity_sample() == 1.).await;
            let reopen_ms = start.elapsed().as_millis();
            assert_eq!(ui.get_child_focused(), kind == 1);
            assert_eq!(
                ui.get_restored(),
                restored
                    + if kind == 2 {
                        0
                    } else if live {
                        1
                    } else {
                        2
                    }
            );
            for (elapsed, fraction) in [(close_ms, close_from), (reopen_ms, 1. - reopen_from)] {
                assert!(
                    (elapsed as f32 - 200. * fraction).abs() < 55.,
                    "elapsed {elapsed}, fraction {fraction}"
                );
            }
            println!("{{\"kind\":{kind},\"live\":{live},\"side\":{side},\"closeFrom\":{close_from},\"closeMs\":{close_ms},\"reopenFrom\":{reopen_from},\"reopenMs\":{reopen_ms}}}");
            ui.set_opened(false);
            until("final dismissal", || {
                ui.get_opacity_sample() == 0. && ui.get_origin_focused()
            })
            .await;
        }
    }
    println!("fixture: anchor reversal checks completed");
}
