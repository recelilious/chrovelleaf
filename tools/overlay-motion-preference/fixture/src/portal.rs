// SPDX-License-Identifier: Apache-2.0
use super::{
    settled, until, wait, ChrovelleafSystemPreferences, ChrovelleafTheme, MotionFixture,
    SystemMotionPreference,
};
use chrovelleaf::preferences::{self, ColorScheme, PreferenceSubscription};
use slint::ComponentHandle;
use std::{
    io::Write,
    os::unix::net::UnixStream,
    sync::{Arc, Mutex},
    thread,
    time::{Instant, SystemTime, UNIX_EPOCH},
};

fn time_us() -> u128 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_micros()
}

#[derive(Clone, Copy)]
struct Request {
    label: &'static str,
    transition: Instant,
    requested: Instant,
}

#[derive(Clone, Copy)]
struct Delivery {
    reduced: bool,
    before: f32,
    after: f32,
    transition_ms: f64,
}

#[derive(Default)]
struct Observer {
    pending: Option<Request>,
    latest: Option<Delivery>,
}

struct Portal {
    socket: UnixStream,
    seen: Arc<Mutex<Observer>>,
}

impl Portal {
    fn new() -> Self {
        let path = std::env::var_os("CHROVELLEAF_OVERLAY_PORTAL_SOCKET")
            .expect("use the private preferences portal runner");
        Self {
            socket: UnixStream::connect(path).expect("connect to the private portal runner"),
            seen: Arc::default(),
        }
    }

    fn watch(&self, ui: &MotionFixture) -> PreferenceSubscription {
        let thread = thread::current().id();
        let window = ui.as_weak();
        let seen = self.seen.clone();
        preferences::watch(move |snapshot| {
            assert_eq!(
                thread::current().id(),
                thread,
                "watch must deliver on the UI thread"
            );
            assert_eq!(snapshot.color_scheme, Some(ColorScheme::Light));
            assert!(snapshot.forced_colors.is_none());
            assert_ne!(snapshot.reduced_motion, Some(false));
            let ui = window.unwrap();
            let request = seen.lock().unwrap().pending.take();
            let now = Instant::now();
            let delivered_us = time_us();
            let before = ui.get_opacity_sample();
            let reduced = snapshot.reduced_motion == Some(true);
            let theme = ui.global::<ChrovelleafTheme>();
            theme.set_system_preferences(ChrovelleafSystemPreferences {
                motion: if reduced {
                    SystemMotionPreference::Reduced
                } else {
                    SystemMotionPreference::Unknown
                },
                ..Default::default()
            });
            assert_eq!(theme.get_reduced_motion(), reduced);
            let after = ui.get_opacity_sample();
            let (label, transition_ms, wait_ms) = request.map_or(("initial", 0.0, 0.0), |r| {
                (
                    r.label,
                    (now - r.transition).as_secs_f64() * 1000.0,
                    (now - r.requested).as_secs_f64() * 1000.0,
                )
            });
            println!(
                "{{\"event\":\"delivery\",\"kind\":{},\"step\":\"{label}\",\"themeReduced\":{reduced},\"before\":{before},\"after\":{after},\"deliveredUs\":{delivered_us},\"transitionMs\":{transition_ms:.3},\"requestToUiMs\":{wait_ms:.3},\"uiThread\":true}}",
                ui.get_kind(),
            );
            let mut observer = seen.lock().unwrap();
            assert!(observer.latest.is_none(), "unexpected extra watch callback");
            observer.latest = Some(Delivery {
                reduced,
                before,
                after,
                transition_ms,
            });
        })
    }

    fn emit(&mut self, label: &str, reduced: bool) {
        writeln!(self.socket, "{label} {} {}", u8::from(reduced), time_us()).unwrap();
    }

    async fn delivered(&self) -> Delivery {
        until("portal update on UI thread", || {
            self.seen.lock().unwrap().latest.is_some()
        })
        .await;
        self.seen.lock().unwrap().latest.take().unwrap()
    }

    async fn change(
        &mut self,
        label: &'static str,
        reduced: bool,
        transition: Instant,
    ) -> Delivery {
        let request = Request {
            label,
            transition,
            requested: Instant::now(),
        };
        assert!(self.seen.lock().unwrap().pending.replace(request).is_none());
        self.emit(label, reduced);
        let delivery = self.delivered().await;
        assert_eq!(delivery.reduced, reduced, "{label}");
        delivery
    }
}

#[derive(Debug, PartialEq, Eq)]
struct Paint {
    red: usize,
    corner: u8,
}

fn paint(ui: &MotionFixture, step: &str) -> Paint {
    let frame = ui.window().take_snapshot().expect("software framebuffer");
    let red = frame
        .as_bytes()
        .chunks_exact(4)
        .filter(|p| p[0].saturating_sub(p[1]) >= 16 && p[0].saturating_sub(p[2]) >= 16)
        .count();
    let corner = frame.as_bytes()[0];
    let opacity = ui.get_opacity_sample();
    println!(
        "{{\"event\":\"paint\",\"kind\":{},\"step\":\"{step}\",\"sampledUs\":{},\"opacity\":{opacity},\"y\":{},\"redPixels\":{red},\"cornerRed\":{corner},\"childFocus\":{},\"originFocus\":{},\"outsideFocus\":{},\"restored\":{}}}",
        ui.get_kind(), time_us(), ui.get_bounds().y, ui.get_child_focused(),
        ui.get_origin_focused(), ui.get_outside_focused(), ui.get_restored(),
    );
    Paint { red, corner }
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Phase {
    Delay,
    Entry,
    Exit,
}

impl Phase {
    fn label(self, follow_theme: bool) -> &'static str {
        match (self, follow_theme) {
            (Self::Delay, true) => "delay",
            (Self::Entry, true) => "entry",
            (Self::Exit, true) => "exit",
            (Self::Delay, false) => "override-delay",
            (Self::Entry, false) => "override-entry",
            (Self::Exit, false) => "override-exit",
        }
    }

    fn assert_in_flight(self, opacity: f32, elapsed_ms: f64) {
        match self {
            Self::Delay => assert!(
                opacity == 0.0 && (0.0..160.0).contains(&elapsed_ms),
                "portal update must reach the panel during its 160 ms delay; opacity {opacity}, elapsed {elapsed_ms} ms"
            ),
            Self::Entry | Self::Exit => assert!(
                0.02 < opacity && opacity < 0.99,
                "panel must still be moving when the preference arrives; opacity {opacity}, elapsed {elapsed_ms} ms"
            ),
        }
    }
}

async fn settled_paint(ui: &MotionFixture, opened: bool) {
    settled(ui, opened).await;
    // Wait for visible paint to stabilize before testing whether clearing changes it.
    until("overlay paint and travel settled", || {
        ui.get_bounds();
        !ui.window().has_active_animations()
    })
    .await;
}

async fn interrupt(ui: &MotionFixture, portal: &mut Portal, phase: Phase, follow_theme: bool) {
    let ending_open = phase != Phase::Exit;
    let label = phase.label(follow_theme);
    if ui.get_kind() == 0 {
        // The closed modal stops drawing after the 130 ms fade. Its hidden travel
        // can still be running until 250 ms and does not keep the window active.
        wait(300).await;
    }
    ui.set_force_full_motion(!follow_theme);
    ui.invoke_focus_origin();
    if !ending_open {
        ui.set_opened(true);
        settled_paint(ui, true).await;
    }
    let restored = ui.get_restored();
    let start = Instant::now();
    ui.set_opened(ending_open);
    match phase {
        Phase::Delay => wait(48).await,
        Phase::Entry => {
            until("visibly entering before portal request", || {
                ui.get_opacity_sample() >= 0.24
            })
            .await;
        }
        Phase::Exit => {
            until("visibly exiting before portal request", || {
                ui.get_opacity_sample() <= 0.87
            })
            .await;
        }
    }
    let before = paint(ui, &format!("{label}-before"));
    let y_before = ui.get_bounds().y;
    phase.assert_in_flight(
        ui.get_opacity_sample(),
        start.elapsed().as_secs_f64() * 1000.0,
    );
    assert_eq!(before.red > 0, phase != Phase::Delay);

    let delivery = portal.change(label, true, start).await;
    let first = paint(ui, &format!("{label}-first"));
    phase.assert_in_flight(delivery.before, delivery.transition_ms);
    if follow_theme {
        assert_eq!(
            delivery.after,
            if ending_open { 1.0 } else { 0.0 },
            "{label}"
        );
        assert_eq!(first.red > 0, ending_open);
        if phase == Phase::Delay {
            assert!((y_before - ui.get_bounds().y - 20.0).abs() < 0.1);
            assert!(
                first.corner < before.corner,
                "backdrop reaches its open opacity"
            );
        }
        if !ending_open {
            assert_eq!(first.corner, 128, "dismissal clears backdrop paint");
        }
    } else {
        phase.assert_in_flight(delivery.after, delivery.transition_ms);
        assert_ne!(delivery.after, if ending_open { 1.0 } else { 0.0 });
        until(
            "continued motion under explicit full-motion override",
            || (ui.get_opacity_sample() - delivery.after).abs() >= 0.05,
        )
        .await;
        paint(ui, &format!("{label}-continues"));
    }

    settled_paint(ui, ending_open).await;
    assert_eq!(
        ui.get_restored() - restored,
        i32::from(!ending_open && ui.get_kind() != 2)
    );
    let endpoint = paint(ui, &format!("{label}-end"));
    let y_end = ui.get_bounds().y;
    let cleared = portal.change("clear", false, start).await;
    let expected = if ending_open { 1.0 } else { 0.0 };
    assert_eq!((cleared.before, cleared.after), (expected, expected));
    wait(32).await;
    assert_eq!(paint(ui, &format!("{label}-clear")), endpoint);
    assert_eq!(ui.get_bounds().y, y_end);
    settled_paint(ui, ending_open).await;
    if ending_open {
        ui.set_opened(false);
        settled_paint(ui, false).await;
    }
    ui.set_force_full_motion(false);
}

pub async fn verify(ui: &MotionFixture) {
    let mut portal = Portal::new();
    let subscription = portal.watch(ui);
    assert!(!portal.delivered().await.reduced);
    for kind in 0..=2 {
        ui.set_kind(kind);
        if kind == 0 {
            interrupt(ui, &mut portal, Phase::Delay, false).await;
            interrupt(ui, &mut portal, Phase::Delay, true).await;
        }
        for phase in [Phase::Entry, Phase::Exit] {
            interrupt(ui, &mut portal, phase, false).await;
            interrupt(ui, &mut portal, phase, true).await;
        }
    }

    // The theme remains reduced when the private setting clears after the subscription has ended.
    let theme = ui.global::<ChrovelleafTheme>();
    portal.change("before-drop", true, Instant::now()).await;
    drop(subscription);
    portal.emit("while-dropped", false);
    wait(140).await;
    assert!(portal.seen.lock().unwrap().latest.is_none());
    assert!(theme.get_reduced_motion());
    println!("{{\"event\":\"dropped\",\"themeReduced\":true,\"callback\":false}}");

    // A new watch reads the current setting. An explicit local reduction survives the clear.
    ui.set_local_reduced(true);
    let _subscription = portal.watch(ui);
    assert!(!portal.delivered().await.reduced);
    for kind in 0..=2 {
        ui.set_kind(kind);
        ui.invoke_focus_origin();
        ui.set_opened(true);
        assert_eq!(ui.get_opacity_sample(), 1.0);
        settled(ui, true).await;
        assert!(paint(ui, "local-after-resubscribe").red > 0);
        ui.set_opened(false);
        assert_eq!(ui.get_opacity_sample(), 0.0);
        settled(ui, false).await;
    }
    ui.set_local_reduced(false);
}
