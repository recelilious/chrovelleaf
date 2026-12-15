// SPDX-License-Identifier: Apache-2.0
use super::{number, short_rows, snapshot, Probe};
use crate::{
    install_menu_logic,
    trigger_modes::{key, wait},
    CommandMenuLoadingWindow, MenuLoadingState, MenuLogic,
};
use i_slint_core::animations::current_tick;
use serde_json::{json, Map, Value};
use slint::{
    platform::{
        software_renderer::{MinimalSoftwareWindow, RepaintBufferType},
        Key, Platform, WindowAdapter, WindowEvent,
    },
    ComponentHandle, PlatformError,
};
use std::{
    cell::Cell,
    fs::{self, File},
    future::Future,
    path::{Path, PathBuf},
    rc::Rc,
    task::{Context, Poll, Waker},
    time::{Duration, Instant},
};

const PHASES: [u64; 10] = [0, 100, 220, 300, 440, 650, 800, 999, 1000, 1250];

enum Clock {
    Live,
    Controlled(Rc<Cell<u64>>),
}

impl Clock {
    fn tick(&self) -> u64 {
        if matches!(self, Self::Live) {
            // Snapshot encoding runs on this thread. Refresh the platform tick
            // before scheduling the next frame against its absolute deadline.
            slint::platform::update_timers_and_animations();
        }
        current_tick().as_millis()
    }

    async fn step(&self, millis: u64) {
        match self {
            Self::Live => wait(millis).await,
            Self::Controlled(time) => {
                time.set(time.get() + millis);
                slint::platform::update_timers_and_animations();
            }
        }
    }

    async fn reach(&self, tick: u64) {
        let limit = Instant::now();
        loop {
            let now = self.tick();
            if now >= tick {
                return;
            }
            assert!(limit.elapsed().as_secs() < 3, "clock did not reach {tick}");
            self.step(tick - now).await;
        }
    }
}

struct MotionPlatform(Rc<Cell<u64>>);

impl Platform for MotionPlatform {
    fn duration_since_start(&self) -> Duration {
        Duration::from_millis(self.0.get())
    }

    fn create_window_adapter(&self) -> Result<Rc<dyn WindowAdapter>, PlatformError> {
        let window = MinimalSoftwareWindow::new(RepaintBufferType::NewBuffer);
        window.set_size(slint::PhysicalSize::new(640, 470));
        Ok(window)
    }
}

fn frame(probe: &Probe<'_>, directory: &Path, epoch: u64, requested: u64, name: &str) -> Value {
    let window = probe.ui.window();
    slint::platform::update_timers_and_animations();
    let tick = current_tick().as_millis();
    let pixels = window
        .take_snapshot()
        .expect("capture menu software pixels");
    let sample = snapshot(probe.ui, &probe.trace);
    let [progress] = sample["progress"].as_array().unwrap().as_slice() else {
        panic!("{name} must have one presented progress ring: {sample}");
    };
    let area = &progress["bounds"];
    let scale = f64::from(window.scale_factor());
    let x = number(&area["x"]) * scale;
    let y = number(&area["y"]) * scale;
    let width = number(&area["width"]) * scale;
    let height = number(&area["height"]) * scale;
    let left = x.floor() as usize - 1;
    let top = y.floor() as usize - 1;
    let right = (x + width).ceil() as usize + 1;
    let bottom = (y + height).ceil() as usize + 1;
    let stride = pixels.width() as usize * 4;
    assert!(right <= pixels.width() as usize && bottom <= pixels.height() as usize);
    let mut crop = Vec::with_capacity((right - left) * (bottom - top) * 4);
    for row in top..bottom {
        crop.extend_from_slice(
            &pixels.as_bytes()[row * stride + left * 4..row * stride + right * 4],
        );
    }
    let file = format!("{name}.png");
    let mut encoder = png::Encoder::new(
        File::create(directory.join(&file)).unwrap(),
        (right - left) as u32,
        (bottom - top) as u32,
    );
    encoder.set_compression(png::Compression::Fast);
    encoder.set_color(png::ColorType::Rgba);
    encoder.set_depth(png::BitDepth::Eight);
    encoder
        .write_header()
        .unwrap()
        .write_image_data(&crop)
        .unwrap();
    json!({"time":requested,"elapsed":tick.saturating_sub(epoch), "crop":{
        "x":x - left as f64,"y":y - top as f64,"width":width,"height":height
    }, "file":file, "scale":scale, "name":progress["name"], "focus":sample["focus"],
        "active":sample["active"], "events":sample["events"], "open":sample["open"],
        "systemReduced":probe.ui.get_reduced_motion()})
}

async fn open(probe: &Probe<'_>, clock: &Clock) {
    probe.ui.invoke_focus_start();
    let input = if probe.ui.get_standalone() {
        Key::Tab
    } else {
        Key::DownArrow
    };
    key(probe.ui.window(), input, None);
    clock.step(5).await;
}

async fn profile(
    probe: &Probe<'_>,
    clock: &Clock,
    directory: &Path,
    reduced: bool,
    append: bool,
) -> Value {
    let ui = probe.ui;
    let window = ui.window();
    ui.invoke_set_system_motion(reduced);
    clock.step(15).await;
    probe.patch(
        MenuLoadingState::Idle,
        if append { short_rows() } else { vec![] },
        false,
    );
    open(probe, clock).await;
    clock.step(205).await;
    let epoch = clock.tick();
    probe.patch(
        if append {
            MenuLoadingState::LoadingMore
        } else {
            MenuLoadingState::Loading
        },
        if append { short_rows() } else { vec![] },
        true,
    );
    // The first paint creates the ring for the current loading state.
    let mut frames = Vec::new();
    for time in PHASES {
        clock.reach(epoch + time).await;
        frames.push(frame(
            probe,
            directory,
            epoch,
            time,
            &format!("phase-{time}"),
        ));
    }

    let before = frame(probe, directory, epoch, 1250, "policy-before");
    ui.invoke_set_system_motion(!reduced);
    clock.step(110).await;
    let toggled = frame(probe, directory, epoch, 1360, "system-toggled");
    ui.invoke_set_system_motion(reduced);
    clock.step(135).await;
    let restored = frame(probe, directory, epoch, 1495, "system-restored");

    ui.invoke_set_loading_stationary(true);
    clock.step(40).await;
    let fixed = frame(probe, directory, epoch, 1535, "stationary");
    ui.invoke_set_system_motion(!reduced);
    clock.step(130).await;
    let fixed_later = frame(probe, directory, epoch, 1665, "stationary-later");
    ui.invoke_set_system_motion(reduced);
    clock.step(10).await;
    let restart = clock.tick();
    ui.invoke_set_loading_stationary(false);
    let reenabled = frame(probe, directory, restart, 0, "reenabled");
    clock.reach(restart + 300).await;
    let reenabled_later = frame(probe, directory, restart, 300, "reenabled-later");

    if ui.get_standalone() {
        ui.set_presented(false);
    } else {
        key(window, Key::Escape, None);
    }
    clock.step(5).await;
    let exiting = snapshot(ui, &probe.trace);
    clock.step(225).await;
    let hidden = snapshot(ui, &probe.trace);
    let reopen = clock.tick();
    if ui.get_standalone() {
        ui.set_presented(true);
    } else {
        open(probe, clock).await;
    }
    // Render the restored subtree at the current tick before advancing the controlled clock.
    let _ = window
        .take_snapshot()
        .expect("prime the reopened presentation");
    clock.step(0).await;
    let reopened_start = (ui.get_standalone() || reduced)
        .then(|| frame(probe, directory, reopen, 0, "reopened-start"));
    clock.reach(reopen + 300).await;
    let reopened = frame(probe, directory, reopen, 300, "reopened");

    json!({"frames":frames, "motion":{
        "before":before, "toggled":toggled, "restored":restored, "stationary":fixed,
        "stationaryLater":fixed_later, "reenabled":reenabled, "reenabledLater":reenabled_later,
        "exiting":exiting, "hidden":hidden, "reopenedStart":reopened_start, "reopened":reopened,
    }})
}

async fn matrix(output: &Path, clock: &Clock, frameless: bool) -> Result<(), PlatformError> {
    let mut profiles = Map::new();
    for (host, standalone) in [("standalone", true), ("trigger", false)] {
        for (density, coarse) in [("fine", false), ("coarse", true)] {
            for (preference, reduced) in [("normal", false), ("reduce", true)] {
                for (phase, append) in [("initial", false), ("append", true)] {
                    let id = format!("{host}-{density}-{preference}-{phase}");
                    let directory = output.join(&id);
                    fs::create_dir_all(&directory).unwrap();
                    let ui = CommandMenuLoadingWindow::new()?;
                    install_menu_logic(ui.global::<MenuLogic>());
                    ui.set_frameless(frameless);
                    ui.set_standalone(standalone);
                    ui.set_coarse(coarse);
                    ui.show()?;
                    if matches!(clock, Clock::Controlled(_)) {
                        ui.window()
                            .dispatch_event(WindowEvent::WindowActiveChanged(true));
                    }
                    clock.step(55).await;
                    profiles.insert(
                        id,
                        profile(&Probe::new(&ui, output), clock, &directory, reduced, append).await,
                    );
                    ui.hide()?;
                }
            }
        }
    }
    fs::write(
        output.join("observed-motion.json"),
        serde_json::to_vec_pretty(&json!({
            "platform":std::env::consts::OS,
            "clock":if matches!(clock,Clock::Live) {"winit/software"} else {"controlled/software"},
            "profiles":profiles,
        }))
        .unwrap(),
    )
    .unwrap();
    Ok(())
}

pub(crate) fn run_live(output: PathBuf, frameless: bool) -> Result<(), PlatformError> {
    slint::spawn_local(async move {
        matrix(&output, &Clock::Live, frameless)
            .await
            .expect("record live motion");
        slint::quit_event_loop().unwrap();
    })
    .expect("schedule live menu motion");
    slint::run_event_loop_until_quit()
}

pub(crate) fn run_clock(output: PathBuf) -> Result<(), PlatformError> {
    let time = Rc::new(Cell::new(1));
    slint::platform::set_platform(Box::new(MotionPlatform(time.clone())))
        .expect("set motion test clock");
    let clock = Clock::Controlled(time);
    let mut future = Box::pin(matrix(&output, &clock, true));
    let Poll::Ready(result) = future
        .as_mut()
        .poll(&mut Context::from_waker(Waker::noop()))
    else {
        panic!("the controlled motion matrix must complete without waiting on a platform event");
    };
    result
}
