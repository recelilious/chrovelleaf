use crate::WheelRampWindow;
use slint::ComponentHandle;
use std::{
    fs::File,
    path::Path,
    process::Command,
    time::{Duration, Instant},
};

pub fn matrix(directory: &Path, frameless: bool) {
    let executable = std::env::current_exe().expect("locate the packaged fixture executable");
    for scale in ["1", "2"] {
        for theme in ["light", "dark"] {
            let mut child = Command::new(&executable);
            if frameless {
                child.arg("--frameless");
            }
            let status = child
                .env("SLINT_SCALE_FACTOR", scale)
                .arg("--wheel-ramp")
                .arg(directory)
                .arg(theme)
                .status()
                .expect("start the packaged wheel fixture");
            assert!(
                status.success(),
                "wheel capture failed for {theme} at {scale}×"
            );
        }
    }
}

pub fn run(directory: &Path, dark: bool, frameless: bool) -> Result<(), slint::PlatformError> {
    std::fs::create_dir_all(directory).expect("create wheel capture directory");
    let window = WheelRampWindow::new()?;
    window.set_dark(dark);
    window.set_frameless(frameless);
    let directory = directory.to_owned();
    let handle = window.as_weak();
    slint::Timer::single_shot(Duration::from_millis(360), move || {
        let window = handle.upgrade().unwrap();
        let native = window.window();
        let scale = native.scale_factor();
        let profile = if dark { "dark" } else { "light" };
        let name = format!("{profile}-{scale}x");
        for _ in 0..5 {
            native
                .take_snapshot()
                .expect("warm up the software renderer");
        }
        let mut milliseconds = Vec::new();
        for _ in 0..30 {
            let start = Instant::now();
            let pixels = native
                .take_snapshot()
                .expect("read the software framebuffer");
            milliseconds.push(start.elapsed().as_secs_f64() * 1000.);
            std::hint::black_box(pixels);
        }
        for hue in [90, 240] {
            window.set_hue(hue as f32);
            let pixels = native.take_snapshot().expect("capture the wheel");
            assert_eq!(pixels.width(), (940. * scale) as u32);
            assert_eq!(pixels.height(), (300. * scale) as u32);
            let file = File::create(directory.join(format!("{name}-{hue}.png"))).unwrap();
            let mut encoder = png::Encoder::new(file, pixels.width(), pixels.height());
            encoder.set_color(png::ColorType::Rgba);
            encoder.set_depth(png::BitDepth::Eight);
            encoder
                .write_header()
                .unwrap()
                .write_image_data(pixels.as_bytes())
                .unwrap();
        }
        let file = File::create(directory.join(format!("{name}.json"))).unwrap();
        let results = serde_json::json!({
            "size": [940, 300], "scale": scale, "profile": profile,
            "platform": std::env::consts::OS, "renderer": "winit/software",
            "snapshotsMilliseconds": milliseconds,
        });
        serde_json::to_writer_pretty(file, &results).unwrap();
        println!("fixture: ColorWheel {name} captured");
        slint::quit_event_loop().unwrap();
    });
    window.run()
}
