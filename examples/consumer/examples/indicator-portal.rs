// SPDX-License-Identifier: Apache-2.0
use chrovelleaf::preferences::{self, ColorScheme, SystemPreferences};
use slint::{ComponentHandle, Timer, TimerMode};
use std::error::Error;
use std::io::{self, BufRead, BufWriter, Write};
use std::path::{Path, PathBuf};
use std::sync::mpsc;
use std::time::{Duration, Instant};

include!(concat!(env!("OUT_DIR"), "/indicator-portal.rs"));

fn watch(window: &IndicatorPortalWindow, started: Instant) -> preferences::PreferenceSubscription {
    let weak = window.as_weak();
    let ui_thread = std::thread::current().id();
    preferences::watch(move |snapshot| {
        assert_eq!(std::thread::current().id(), ui_thread);
        let Some(window) = weak.upgrade() else { return };
        let SystemPreferences {
            color_scheme,
            reduced_motion,
            forced_colors,
        } = snapshot;
        assert!(
            forced_colors.is_none(),
            "the Fedora portal supplies no forced-color palette"
        );
        let (scheme, raw_scheme) = match color_scheme {
            Some(ColorScheme::Light) => (SystemColorScheme::Light, "light"),
            Some(ColorScheme::Dark) => (SystemColorScheme::Dark, "dark"),
            None => (SystemColorScheme::Unknown, "unknown"),
        };
        let (motion, raw_motion) = match reduced_motion {
            Some(false) => (SystemMotionPreference::Full, "full"),
            Some(true) => (SystemMotionPreference::Reduced, "reduced"),
            None => (SystemMotionPreference::Unknown, "unknown"),
        };
        let theme = window.global::<ChrovelleafTheme>();
        theme.set_system_preferences(ChrovelleafSystemPreferences {
            color_scheme: scheme,
            motion,
            ..Default::default()
        });
        println!(
            "snapshot {raw_scheme} {raw_motion} {} {} ui-thread {}",
            theme.get_dark(),
            theme.get_reduced_motion(),
            started.elapsed().as_millis()
        );
    })
}

fn sample(
    window: &IndicatorPortalWindow,
    output: &Path,
    tag: &str,
    started: Instant,
) -> io::Result<()> {
    assert!(
        !tag.is_empty()
            && tag
                .bytes()
                .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-')
    );
    let frame = window
        .window()
        .take_snapshot()
        .expect("capture the native software renderer");
    let (width, height) = (frame.width(), frame.height());
    assert_eq!((width, height), (300, 80), "capture at scale factor 1");
    let mut file = BufWriter::new(std::fs::File::create(output.join(format!("{tag}.ppm")))?);
    write!(file, "P6\n{width} {height}\n255\n")?;
    for rgba in frame.as_bytes().chunks_exact(4) {
        file.write_all(&rgba[..3])?;
    }
    file.flush()?;
    let theme = window.global::<ChrovelleafTheme>();
    println!(
        "sample {tag} {} {} {} {}",
        theme.get_dark(),
        theme.get_reduced_motion(),
        window.window().has_active_animations(),
        started.elapsed().as_millis()
    );
    Ok(())
}

fn main() -> Result<(), Box<dyn Error>> {
    let output = PathBuf::from(
        std::env::args_os()
            .nth(1)
            .ok_or("expected capture directory")?,
    );
    slint::BackendSelector::new()
        .backend_name("winit".into())
        .renderer_name("software".into())
        .select()?;
    let window = IndicatorPortalWindow::new()?;
    let started = Instant::now();
    let mut subscription = Some(watch(&window, started));
    let (send, receive) = mpsc::channel();
    std::thread::spawn(move || {
        for line in io::stdin().lock().lines() {
            if send.send(line.expect("read fixture command")).is_err() {
                break;
            }
        }
    });
    let weak = window.as_weak();
    let timer = Timer::default();
    timer.start(TimerMode::Repeated, Duration::from_millis(20), move || {
        let Some(window) = weak.upgrade() else { return };
        match receive.try_recv() {
            Ok(command) => match command.split_whitespace().collect::<Vec<_>>().as_slice() {
                ["mode", mode] => {
                    window.set_motion_policy(match *mode {
                        "default" => IndicatorMotionPolicy::DefaultMotion,
                        "follow" => IndicatorMotionPolicy::FollowTheme,
                        "stationary" => IndicatorMotionPolicy::Stationary,
                        "moving" => IndicatorMotionPolicy::Moving,
                        _ => panic!("unexpected mode {mode}"),
                    });
                    println!("mode {mode}");
                }
                ["sample", tag] => sample(&window, &output, tag, started).expect("save sample"),
                ["drop"] => {
                    assert!(subscription.take().is_some());
                    println!("dropped");
                }
                ["subscribe"] => {
                    assert!(subscription.is_none());
                    subscription = Some(watch(&window, started));
                    println!("subscribed");
                }
                ["hold"] => {
                    println!("held");
                    // Deliberately block this fixture's UI thread while the external runner changes dconf.
                    std::thread::sleep(Duration::from_secs(2));
                    println!("released");
                }
                ["quit"] => slint::quit_event_loop().expect("exit portal fixture"),
                _ => panic!("unexpected fixture command {command}"),
            },
            Err(mpsc::TryRecvError::Empty) => {}
            Err(mpsc::TryRecvError::Disconnected) => {
                slint::quit_event_loop().expect("input closed")
            }
        }
    });
    window.run()?;
    Ok(())
}
