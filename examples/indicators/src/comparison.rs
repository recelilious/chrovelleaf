use super::*;
use i_slint_backend_testing::{mock_elapsed_time, TestingBackend, TestingBackendOptions};
use slint::platform::{set_platform, Key, WindowEvent};
use slint::{Rgba8Pixel, SharedPixelBuffer};
use std::fs::{create_dir_all, File};
use std::io::{BufWriter, Write};
use std::path::Path;

const PHASES: [u64; 8] = [0, 150, 300, 500, 750, 999, 1000, 1300];

fn advance(ms: u64) {
    mock_elapsed_time(Duration::from_millis(ms));
}

fn snapshot(window: &IndicatorWindow) -> SharedPixelBuffer<Rgba8Pixel> {
    window
        .window()
        .take_snapshot()
        .expect("rasterize indicator matrix")
}

fn write_ppm(path: &Path, pixels: &SharedPixelBuffer<Rgba8Pixel>) -> std::io::Result<()> {
    let mut file = BufWriter::new(File::create(path)?);
    write!(file, "P6\n{} {}\n255\n", pixels.width(), pixels.height())?;
    for pixel in pixels.as_slice() {
        file.write_all(&[pixel.r, pixel.g, pixel.b])?;
    }
    file.flush()
}

fn origin(index: usize) -> (usize, usize) {
    (8 + index % 4 * 216, 52 + index / 4 * 98)
}

fn crop(pixels: &SharedPixelBuffer<Rgba8Pixel>, index: usize) -> Vec<Rgba8Pixel> {
    let (x, y) = origin(index);
    let stride = pixels.width() as usize;
    (y..y + 80)
        .flat_map(|row| &pixels.as_slice()[row * stride + x..row * stride + x + 208])
        .copied()
        .collect()
}

pub fn capture(folder: &Path) -> Result<(), Box<dyn std::error::Error>> {
    set_platform(Box::new(TestingBackend::new(TestingBackendOptions {
        mock_time: true,
        threading: true,
        renderer_name: Some("software".into()),
    })))?;
    create_dir_all(folder)?;
    let samples = samples();
    let case_index = |name| {
        samples
            .iter()
            .position(|sample| sample.name == name)
            .unwrap()
    };
    let bar_idx = case_index("bar-moving");
    let circle_idx = case_index("circle-moving");
    let mut origins = BufWriter::new(File::create(folder.join("native-origins.tsv"))?);
    for (index, sample) in samples.iter().enumerate() {
        let (x, y) = origin(index);
        writeln!(origins, "{}\t{x}\t{y}", sample.name)?;
    }
    origins.flush()?;

    for profile in ["light", "dark", "coarse", "reduced"] {
        let window = IndicatorWindow::new()?;
        let theme = window.global::<ChrovelleafTheme>();
        theme.set_dark(profile == "dark");
        theme.set_coarse_input(profile == "coarse");
        theme.set_reduced_motion(profile == "reduced");
        theme.set_font_family("Segoe UI".into());
        window.set_samples(Rc::new(slint::VecModel::from(samples.clone())).into());
        window.show()?;
        let initial = snapshot(&window);
        let mut previous = 0;
        for phase in PHASES {
            advance(phase - previous);
            previous = phase;
            let pixels = snapshot(&window);
            write_ppm(
                &folder.join(format!("native-{profile}-{phase}.ppm")),
                &pixels,
            )?;
            for index in [bar_idx, circle_idx] {
                if phase == 300 && profile != "reduced" {
                    assert!(
                        crop(&initial, index) != crop(&pixels, index),
                        "animation advances"
                    );
                }
                if phase == 1000 || profile == "reduced" {
                    assert!(
                        crop(&initial, index) == crop(&pixels, index),
                        "repeat or reduced motion"
                    );
                }
            }
            if phase == 300 {
                assert_eq!(
                    window.window().has_active_animations(),
                    profile != "reduced"
                );
            }
        }

        if profile == "light" {
            window.invoke_focus_before();
            for event in [
                WindowEvent::KeyPressed {
                    text: Key::Tab.into(),
                },
                WindowEvent::KeyReleased {
                    text: Key::Tab.into(),
                },
            ] {
                window.window().dispatch_event_with_result(event)?;
            }
            assert!(
                window.get_after_focused(),
                "indicators stay outside the focus chain"
            );

            window.set_stop_indeterminate(true);
            let stopped = snapshot(&window);
            advance(200);
            let later = snapshot(&window);
            assert!(
                !window.window().has_active_animations(),
                "determinate clock is idle"
            );
            for index in [bar_idx, circle_idx] {
                assert!(
                    crop(&stopped, index) == crop(&later, index),
                    "determinate rendering is stable"
                );
            }
            window.set_stop_indeterminate(false);
            advance(0);
            let resumed = snapshot(&window);
            for index in [bar_idx, circle_idx] {
                assert!(
                    crop(&initial, index) == crop(&resumed, index),
                    "indeterminate entry restarts the cycle"
                );
            }

            advance(300);
            window.set_hide_indeterminate(true);
            let hidden = snapshot(&window);
            advance(200);
            let still_hidden = snapshot(&window);
            assert!(
                !window.window().has_active_animations(),
                "hidden clock is idle"
            );
            for index in [bar_idx, circle_idx] {
                assert!(
                    crop(&hidden, index) == crop(&still_hidden, index),
                    "hidden pixels do not change"
                );
            }
            window.set_hide_indeterminate(false);
            advance(0);
            let shown = snapshot(&window);
            for index in [bar_idx, circle_idx] {
                assert!(
                    crop(&initial, index) == crop(&shown, index),
                    "showing restarts the cycle"
                );
            }
        }
        window.hide()?;
    }
    println!(
        "Verified four native profiles, motion cycles, range-mode transitions, visibility and Tab"
    );
    Ok(())
}
