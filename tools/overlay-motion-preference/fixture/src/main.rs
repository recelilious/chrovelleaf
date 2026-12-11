// SPDX-License-Identifier: Apache-2.0
use i_slint_core::{with_existing_context, MotionPreference};
use slint::{ComponentHandle, Timer};
use std::{
    cell::Cell,
    error::Error,
    future::poll_fn,
    rc::Rc,
    task::Poll,
    time::{Duration, Instant},
};

slint::include_modules!();

mod anchor_reversal;
#[cfg(test)]
mod entry_clock;
mod modal_delay;

#[cfg(all(target_os = "linux", feature = "portal"))]
mod portal;

async fn wait(ms: u64) {
    let ready = Rc::new(Cell::new(false));
    let mut started = false;
    poll_fn(|context| {
        if ready.get() {
            return Poll::Ready(());
        }
        if !started {
            started = true;
            let ready = ready.clone();
            let waker = context.waker().clone();
            Timer::single_shot(Duration::from_millis(ms), move || {
                ready.set(true);
                waker.wake();
            });
        }
        Poll::Pending
    })
    .await;
}

async fn until(label: &str, predicate: impl Fn() -> bool) -> u128 {
    let start = Instant::now();
    while !predicate() {
        assert!(
            start.elapsed() < Duration::from_secs(2),
            "timed out waiting for {label}"
        );
        wait(6).await;
    }
    start.elapsed().as_millis()
}

fn platform(reduced: bool) {
    with_existing_context(|ctx| {
        ctx.set_motion_preference(if reduced {
            MotionPreference::Reduced
        } else {
            MotionPreference::NoPreference
        })
    })
    .unwrap();
}

fn snapshot_preference(ui: &MotionFixture, reduced: bool) {
    ui.global::<ChrovelleafTheme>()
        .set_system_preferences(ChrovelleafSystemPreferences {
            motion: if reduced {
                SystemMotionPreference::Reduced
            } else {
                SystemMotionPreference::Full
            },
            ..Default::default()
        });
}

fn partial(ui: &MotionFixture) -> bool {
    let opacity = ui.get_opacity_sample();
    0.0 < opacity && opacity < 0.98
}

fn receipt(ui: &MotionFixture, check: &str, start: Instant) -> (bool, u8) {
    let frame = ui.window().take_snapshot().expect("software framebuffer");
    let red = frame
        .as_bytes()
        .chunks_exact(4)
        .any(|pixel| pixel[0] >= 180 && pixel[1] <= 80 && pixel[2] <= 80);
    let backdrop = frame.as_bytes()[0];
    println!("{{\"kind\":{},\"check\":\"{check}\",\"elapsedMs\":{},\"opacity\":{},\"y\":{},\"red\":{red},\"cornerRed\":{backdrop},\"childFocus\":{},\"originFocus\":{},\"outsideFocus\":{},\"restored\":{}}}",
        ui.get_kind(), start.elapsed().as_millis(), ui.get_opacity_sample(), ui.get_bounds().y,
        ui.get_child_focused(), ui.get_origin_focused(), ui.get_outside_focused(), ui.get_restored());
    (red, backdrop)
}

async fn settled(ui: &MotionFixture, open: bool) {
    until("opacity endpoint", || {
        ui.get_opacity_sample() == if open { 1.0 } else { 0.0 }
    })
    .await;
    until("focus endpoint", || {
        if open && ui.get_kind() != 2 {
            ui.get_child_focused()
        } else {
            ui.get_origin_focused()
        }
    })
    .await;
}

async fn interrupt_entry(ui: &MotionFixture, open_y: f32, reopen: bool, strict: bool) {
    let restored = ui.get_restored();
    ui.set_opened(true);
    until("visible modal entry", || ui.get_opacity_sample() >= 0.35).await;
    let alpha = ui.get_opacity_sample();
    let offset = || ui.get_bounds().y - open_y;
    let start_y = offset();
    assert!(
        alpha < 0.8 && (start_y - 20.0 * (1.0 - alpha)).abs() < 0.1,
        "entry channels out of sync: opacity {alpha}, offset {start_y}"
    );
    assert!(ui.get_child_focused());
    let start = Instant::now();
    ui.set_opened(false);
    let close_y = offset();
    until("partial return", || ui.get_opacity_sample() < alpha).await;
    let fading = ui.get_opacity_sample();
    let fading_y = offset();
    assert!(fading > 0.0 && ui.get_child_focused());
    println!(
        "{{\"check\":\"entry-close\",\"reopen\":{reopen},\"alpha\":{alpha},\"startY\":{start_y},\"closeY\":{close_y},\"fadingY\":{fading_y},\"fading\":{fading}}}"
    );
    if strict {
        assert!((close_y - start_y).abs() < 0.1, "jump on dismissal");
        assert!(fading_y > 0.0 && fading_y < start_y);
    }
    if reopen {
        ui.set_opened(true);
        let resumed = Instant::now();
        let resume_y = offset();
        assert_eq!(ui.get_opacity_sample(), fading);
        wait(36).await;
        assert!(resumed.elapsed() < Duration::from_millis(160));
        let applied = ui.get_opacity_at_change();
        let delayed = ui.get_opacity_sample();
        println!("{{\"check\":\"entry-delay\",\"requested\":{fading},\"applied\":{applied},\"delayed\":{delayed}}}");
        assert!(applied > 0.0 && applied <= fading);
        assert!((delayed - applied).abs() < 0.01);
        assert!(ui.get_child_focused());
        if strict {
            assert!((resume_y - fading_y).abs() < 0.1);
            assert!(offset() >= 0.0 && offset() < resume_y);
        }
        receipt(ui, "entry-reversal", resumed);
        settled(ui, true).await;
        assert_eq!(ui.get_restored(), restored);
        assert_eq!(offset(), 0.0);
        receipt(ui, "entry-resumed", resumed);
        ui.set_opened(false);
    } else {
        until("interrupted fade", || ui.get_opacity_sample() == 0.0).await;
        let transparent_y = offset();
        let child = ui.get_child_focused();
        let elapsed = start.elapsed().as_millis();
        println!(
            "{{\"check\":\"entry-transparent\",\"elapsedMs\":{elapsed},\"offset\":{transparent_y},\"childFocus\":{child}}}"
        );
        if strict {
            assert!(transparent_y > 0.0 && transparent_y < fading_y);
            assert!(child && ui.get_restored() == restored);
        }
    }
    settled(ui, false).await;
    assert_eq!(ui.get_restored(), restored + 1);
    receipt(ui, "entry-closed", start);
}

async fn verify(ui: &MotionFixture, strict: bool) {
    for kind in 0..=2 {
        ui.set_kind(kind);
        ui.invoke_focus_origin();
        let start = Instant::now();
        ui.set_opened(true);
        if kind == 0 {
            wait(65).await;
            assert_eq!(
                ui.get_opacity_sample(),
                0.0,
                "modal entry starts with its delay"
            );
            receipt(ui, "modal-delay", start);
        }
        until("animated entry", || partial(ui)).await;
        receipt(ui, "nominal-entry", start);
        settled(ui, true).await;
        let open_y = ui.get_bounds().y;
        let start = Instant::now();
        ui.set_opened(false);
        until("animated exit", || partial(ui)).await;
        let reversing = ui.get_opacity_sample();
        let restored = ui.get_restored();
        receipt(ui, "nominal-exit", start);
        ui.set_opened(true);
        assert!(
            (ui.get_opacity_sample() - reversing).abs() < 0.15,
            "reversal preserves the current opacity"
        );
        if kind == 0 {
            wait(40).await;
            receipt(ui, "reverse-delay", start);
            assert!(ui.get_child_focused());
            assert_eq!(ui.get_restored(), restored);
            if strict {
                assert!(
                    (ui.get_bounds().y - open_y).abs() < 0.1,
                    "reversal stays centered"
                );
            }
        }
        settled(ui, true).await;
        let close = Instant::now();
        ui.set_opened(false);
        settled(ui, false).await;
        if kind == 0 {
            assert_eq!(ui.get_restored(), restored + 1);
            // Reopen as soon as the fade has released focus. Waiting for a
            // second timer here would conceal stale translation from the exit.
            assert!(
                close.elapsed() < Duration::from_millis(250),
                "missed the close-to-reopen window"
            );
            ui.set_opened(true);
            let remount = Instant::now();
            wait(40).await;
            let offset = ui.get_bounds().y - open_y;
            assert!(remount.elapsed() < Duration::from_millis(160));
            assert_eq!(ui.get_opacity_sample(), 0.0);
            assert!(ui.get_child_focused());
            receipt(ui, "remount-delay", remount);
            if strict {
                assert!(
                    (offset - 20.0).abs() < 0.1,
                    "remounted Dialog offset {offset}"
                );
            }
            settled(ui, true).await;
            assert_eq!(ui.get_bounds().y, open_y);
            ui.set_opened(false);
            settled(ui, false).await;
            assert_eq!(ui.get_restored(), restored + 2);
            let frame = ui.window().take_snapshot().expect("software framebuffer");
            let scale = ui.window().scale_factor();
            if let Ok(requested) = std::env::var("SLINT_SCALE_FACTOR") {
                assert_eq!(
                    scale,
                    requested.parse::<f32>().expect("numeric scale factor")
                );
            }
            assert_eq!(frame.width(), (440.0 * scale).round() as u32);
            assert_eq!(frame.height(), (320.0 * scale).round() as u32);
            println!(
                "{{\"check\":\"entry-viewport\",\"scale\":{},\"width\":{},\"height\":{}}}",
                ui.window().scale_factor(),
                frame.width(),
                frame.height()
            );
            for reopen in [false, true] {
                interrupt_entry(ui, open_y, reopen, strict).await;
            }
        }

        // A platform preference suppresses new Slint animations even while the widget binding is false.
        platform(true);
        let start = Instant::now();
        ui.set_opened(true);
        wait(20).await;
        assert_eq!(ui.get_opacity_sample(), 1.0);
        assert_eq!(ui.get_bounds().y, open_y);
        assert!(receipt(ui, "platform-entry", start).0);
        ui.set_opened(false);
        wait(20).await;
        assert_eq!(ui.get_opacity_sample(), 0.0);
        settled(ui, false).await;
        assert_eq!(receipt(ui, "platform-exit", start), (false, 128));

        // Updating only the platform context leaves an already started property animation in flight.
        platform(false);
        ui.set_opened(true);
        until("platform-only live entry", || partial(ui)).await;
        let start = Instant::now();
        platform(true);
        wait(18).await;
        assert!(
            partial(ui),
            "the active platform-only transition retains its already sampled parameters"
        );
        receipt(ui, "platform-mid-entry", start);
        settled(ui, true).await;
        platform(false);
        ui.set_opened(false);
        until("platform-only live exit", || partial(ui)).await;
        let start = Instant::now();
        platform(true);
        wait(18).await;
        assert!(
            partial(ui),
            "the active platform-only exit retains its already sampled parameters"
        );
        receipt(ui, "platform-mid-exit", start);
        settled(ui, false).await;
        platform(false);

        // Exercise the local binding during modal delay or moving anchored entry.
        ui.set_opened(true);
        if kind == 0 {
            wait(55).await;
        } else {
            until("local live entry", || partial(ui)).await;
        }
        let start = Instant::now();
        ui.set_local_reduced(true);
        wait(15).await;
        let (paint, corner) = receipt(ui, "local-mid-entry", start);
        if strict {
            assert_eq!(ui.get_opacity_sample(), 1.0);
            assert_eq!(ui.get_bounds().y, open_y);
            assert!(paint, "the first reduced open framebuffer shows the panel");
            if kind == 0 {
                assert!(corner < 128, "the modal backdrop reaches its endpoint");
            }
        }
        ui.set_local_reduced(false);
        wait(15).await;
        receipt(ui, "local-entry-clear", start);
        if strict {
            assert_eq!(
                ui.get_opacity_sample(),
                1.0,
                "clearing the preference cannot resume old motion"
            );
        }
        settled(ui, true).await;

        ui.set_opened(false);
        until("live exit before a theme update", || partial(ui)).await;
        let restored = ui.get_restored();
        let start = Instant::now();
        snapshot_preference(ui, true);
        wait(15).await;
        let paint = receipt(ui, "snapshot-mid-exit", start);
        if strict {
            assert_eq!(ui.get_opacity_sample(), 0.0);
            assert_eq!(paint, (false, 128), "exit paint and backdrop are both gone");
            assert!(ui.get_origin_focused());
            assert_eq!(ui.get_restored(), restored + i32::from(kind == 0));
        }
        snapshot_preference(ui, false);
        wait(15).await;
        receipt(ui, "snapshot-exit-clear", start);
        if strict {
            assert_eq!(
                ui.get_opacity_sample(),
                0.0,
                "clearing the preference cannot remount exit paint"
            );
        }
        settled(ui, false).await;

        // Setting the application preference before opening still produces the endpoint directly.
        ui.set_local_reduced(true);
        let start = Instant::now();
        ui.set_opened(true);
        wait(15).await;
        assert_eq!(ui.get_opacity_sample(), 1.0);
        receipt(ui, "local-entry", start);
        ui.set_opened(false);
        wait(15).await;
        assert_eq!(ui.get_opacity_sample(), 0.0);
        settled(ui, false).await;
        receipt(ui, "local-exit", start);
        ui.set_local_reduced(false);
    }

    // Live children release focus at the snap endpoint and respect an already focused outside control.
    for kind in [0, 1] {
        ui.set_live_popover(true);
        ui.set_kind(kind);
        ui.set_opened(true);
        settled(ui, true).await;
        ui.set_opened(false);
        until("composed live exit", || partial(ui)).await;
        ui.invoke_focus_outside();
        let restored = ui.get_restored();
        let start = Instant::now();
        ui.set_local_reduced(true);
        wait(15).await;
        receipt(ui, "live-outside-snap", start);
        assert!(ui.get_outside_focused());
        assert_eq!(ui.get_restored(), restored);
        if strict {
            assert_eq!(ui.get_opacity_sample(), 0.0);
        }
        ui.set_local_reduced(false);
        until("closed before next control", || {
            ui.get_opacity_sample() == 0.0
        })
        .await;
    }
}

fn main() -> Result<(), Box<dyn Error>> {
    let args: Vec<_> = std::env::args().skip(1).collect();
    let strict = !args.iter().any(|arg| arg == "--observe-baseline");
    slint::BackendSelector::new()
        .backend_name("winit".into())
        .renderer_name("software".into())
        .select()?;
    if args.iter().any(|arg| arg == "--modal-delay") {
        return modal_delay::run(args.iter().any(|arg| arg == "--frameless"));
    }
    let ui = MotionFixture::new()?;
    ui.set_frameless(args.iter().any(|arg| arg == "--frameless"));
    let weak = ui.as_weak();
    ui.global::<OverlayExitCapture>()
        .on_has_visible_focus(move || weak.upgrade().is_some_and(|ui| ui.get_outside_focused()));
    let platform_initial =
        with_existing_context(|ctx| ctx.motion_preference() == MotionPreference::Reduced)?;
    println!(
        "{{\"initialPlatformReduced\":{platform_initial},\"mode\":\"{}\"}}",
        if strict { "check" } else { "observe-baseline" }
    );
    let weak = ui.as_weak();
    slint::spawn_local(async move {
        wait(150).await;
        let ui = weak.unwrap();
        #[cfg(all(target_os = "linux", feature = "portal"))]
        if args.iter().any(|arg| arg == "--portal") {
            portal::verify(&ui).await;
            println!("fixture: overlay Linux portal checks completed");
            slint::quit_event_loop().unwrap();
            return;
        }
        platform(false);
        if args.iter().any(|arg| arg == "--anchor-reversal") {
            anchor_reversal::verify(&ui).await;
        } else {
            verify(&ui, strict).await;
            println!("fixture: overlay motion preference checks completed");
        }
        platform(platform_initial);
        slint::quit_event_loop().unwrap();
    })?;
    ui.run()?;
    Ok(())
}
