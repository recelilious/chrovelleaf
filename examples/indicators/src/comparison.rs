use super::*;
use i_slint_backend_testing::{mock_elapsed_time, TestingBackend, TestingBackendOptions};
use slint::platform::{set_platform, Key, WindowEvent};
use slint::{Rgba8Pixel, SharedPixelBuffer};
use std::fs::{create_dir_all, File};
use std::io::{BufWriter, Write};
use std::path::Path;
use std::sync::{Arc, Mutex};

const PHASES: [u64; 8] = [0, 150, 300, 500, 750, 999, 1000, 1300];
const PROFILES: [&str; 4] = ["light", "dark", "coarse", "reduced"];
const MATRIX_COLUMNS: usize = 5;
const MATRIX_WIDTH: u32 = 1088;
const MATRIX_HEIGHT: u32 = 1264;
const ROW_SIZE: usize = 3;
const CELL_HEIGHT: usize = 92;

type Result<T> = std::result::Result<T, Box<dyn std::error::Error>>;
type Snapshot = SharedPixelBuffer<Rgba8Pixel>;

pub fn parse_palette(input: &str) -> Result<ChrovelleafSystemColors> {
    let colors: Vec<_> = input
        .split(',')
        .map(|hex| {
            if hex.len() != 6 {
                return Err("expected six hex digits for each indicator color".into());
            }
            let rgb = u32::from_str_radix(hex, 16)?;
            Ok(slint::Color::from_rgb_u8(
                (rgb >> 16) as u8,
                (rgb >> 8) as u8,
                rgb as u8,
            ))
        })
        .collect::<Result<_>>()?;
    let [canvas, canvas_text, button_face, button_text] = colors.as_slice() else {
        return Err("expected Canvas, CanvasText, ButtonFace and ButtonText".into());
    };
    Ok(ChrovelleafSystemColors {
        canvas: *canvas,
        canvas_text: *canvas_text,
        button_face: *button_face,
        button_text: *button_text,
        ..ChrovelleafSystemColors::default()
    })
}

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

fn origin(index: usize, columns: usize) -> (usize, usize) {
    (8 + index % columns * 216, 52 + index / columns * 108)
}

fn crop(pixels: &SharedPixelBuffer<Rgba8Pixel>, index: usize, columns: usize) -> Vec<Rgba8Pixel> {
    let (x, y) = origin(index, columns);
    let stride = pixels.width() as usize;
    (y..y + CELL_HEIGHT)
        .flat_map(|row| &pixels.as_slice()[row * stride + x..row * stride + x + 208])
        .copied()
        .collect()
}

pub fn capture(folder: &Path) -> Result<()> {
    set_platform(Box::new(TestingBackend::new(TestingBackendOptions {
        mock_time: true,
        threading: true,
        renderer_name: Some("software".into()),
    })))?;
    let all = samples();
    write_origins(folder, &all, MATRIX_COLUMNS)?;
    for profile in PROFILES {
        let window = create_window(
            profile,
            "Segoe UI",
            Some(("Times New Roman", 16.)),
            &all,
            false,
            false,
        )?;
        print_font_metrics(&window);
        let frames = capture_profile(&window, profile, &all, MATRIX_COLUMNS)?;
        write_frames(folder, profile, &frames)?;
        window.hide()?;
        println!("Verified native {profile} profile at {MATRIX_WIDTH}×{MATRIX_HEIGHT}");
    }
    Ok(())
}

pub fn capture_winit(
    folder: &Path,
    profile: &str,
    font: &str,
    ambient: Option<(&str, f32)>,
    full: bool,
    palette: Option<ChrovelleafSystemColors>,
) -> Result<()> {
    let value_overflow = matches!(profile, "values" | "values-coarse");
    if matches!(profile, "forced" | "forced-coarse") {
        if !full || palette.is_none() {
            return Err("forced color comparisons require a full-size window and a palette".into());
        }
    } else if palette.is_some() || (!PROFILES.contains(&profile) && !(value_overflow && full)) {
        return Err(format!("Unknown indicator comparison profile: {profile}").into());
    }
    slint::BackendSelector::new()
        .backend_name("winit".into())
        .renderer_name("software".into())
        .select()?;
    let all = if value_overflow {
        value_overflow_samples()
    } else {
        samples()
    };
    write_origins(folder, &all, MATRIX_COLUMNS)?;
    let initial = if full { &all } else { &all[..ROW_SIZE] };
    println!(
        "Requesting {} frameless winit logical pixels for PID {}",
        if full { "1088×1264" } else { "656×176" },
        std::process::id()
    );
    let window = create_window(profile, font, ambient, initial, !full, true)?;
    let weak = window.as_weak();
    let folder = folder.to_owned();
    let profile = profile.to_owned();
    let result = Arc::new(Mutex::new(None));
    let capture_result = result.clone();
    // Start warming up inside the event loop. A cold launch can consume a
    // pre-loop delay before the Wayland client creates its native toplevel.
    slint::invoke_from_event_loop(move || {
        slint::Timer::single_shot(Duration::from_secs(1), move || {
            slint::invoke_from_event_loop(move || {
                let window = weak.unwrap();
                print_font_metrics(&window);
                let capture = if value_overflow {
                    capture_value_overflow(&window, &folder, &profile, &all)
                } else if full {
                    capture_full(&window, &folder, &profile, &all, palette)
                } else {
                    capture_rows(&window, &folder, &profile)
                };
                let outcome = capture.and_then(|()| {
                    window.hide()?;
                    Ok(())
                });
                *capture_result.lock().unwrap() = Some(outcome.map_err(|error| error.to_string()));
                slint::quit_event_loop().expect("finish winit indicator comparison");
            })
            .expect("schedule winit indicator comparison");
        });
    })?;
    slint::run_event_loop()?;
    result
        .lock()
        .unwrap()
        .take()
        .ok_or("winit comparison did not finish")??;
    Ok(())
}

fn capture_value_overflow(
    window: &IndicatorWindow,
    folder: &Path,
    profile: &str,
    cases: &[Sample],
) -> Result<()> {
    let content = window.window().size();
    let scale = window.window().scale_factor();
    println!(
        "Winit content {}×{} at scale {scale}",
        content.width, content.height
    );
    assert_eq!(
        (content.width, content.height, scale),
        (MATRIX_WIDTH, MATRIX_HEIGHT, 1.)
    );
    let original = snapshot(window);
    write_ppm(&folder.join(format!("native-{profile}-0.ppm")), &original)?;
    window.set_swap_value_widths(true);
    let resized = snapshot(window);
    window.set_swap_value_widths(false);
    let restored = snapshot(window);
    for (index, sample) in cases.iter().enumerate() {
        assert!(
            crop(&resized, index, MATRIX_COLUMNS) == crop(&original, index ^ 1, MATRIX_COLUMNS),
            "{} did not reflow to its paired width",
            sample.name
        );
        assert!(
            crop(&restored, index, MATRIX_COLUMNS) == crop(&original, index, MATRIX_COLUMNS),
            "{} did not restore its original width",
            sample.name
        );
    }
    println!("Verified native {profile} profile at {MATRIX_WIDTH}×{MATRIX_HEIGHT} with {} states and bidirectional reflow", cases.len());
    Ok(())
}

fn print_font_metrics(window: &IndicatorWindow) {
    println!(
        "Ambient line height {}, ascent {}, descent {}. Medium label line height {}, ascent {}, descent {}",
        window.get_ambient_line_height(),
        window.get_ambient_ascent(),
        window.get_ambient_descent(),
        window.get_medium_label_line_height(),
        window.get_medium_label_ascent(),
        window.get_medium_label_descent()
    );
}

fn capture_full(
    window: &IndicatorWindow,
    folder: &Path,
    profile: &str,
    all: &[Sample],
    palette: Option<ChrovelleafSystemColors>,
) -> Result<()> {
    let content = window.window().size();
    let scale = window.window().scale_factor();
    println!(
        "Winit content {}×{} at scale {scale}",
        content.width, content.height
    );
    if let Some(colors) = &palette {
        set_palette(window, SystemForcedColorMode::Active, colors.clone());
    }
    let frames = capture_profile(window, profile, all, MATRIX_COLUMNS)?;
    for frame in &frames {
        assert_eq!(
            (frame.width(), frame.height()),
            (content.width, content.height)
        );
        assert_eq!(
            (frame.width(), frame.height()),
            (MATRIX_WIDTH, MATRIX_HEIGHT)
        );
    }
    assert!((0..all.len()).all(|index| {
        let (x, y) = origin(index, MATRIX_COLUMNS);
        x + 208 <= content.width as usize && y + CELL_HEIGHT <= content.height as usize
    }));
    write_frames(folder, profile, &frames)?;
    if let Some(colors) = palette {
        capture_palette_changes(window, folder, profile, all, &frames, colors)?;
    }
    println!(
        "Verified native {profile} profile at {MATRIX_WIDTH}×{MATRIX_HEIGHT} with {} states",
        all.len()
    );
    Ok(())
}

fn capture_palette_changes(
    window: &IndicatorWindow,
    folder: &Path,
    profile: &str,
    all: &[Sample],
    frames: &[Snapshot],
    colors: ChrovelleafSystemColors,
) -> Result<()> {
    use SystemForcedColorMode::{Active, Inactive, Unknown};
    let assert_cells = |left: &Snapshot, right: &Snapshot, stage: &str| {
        for (index, sample) in all.iter().enumerate() {
            assert!(
                crop(left, index, MATRIX_COLUMNS) == crop(right, index, MATRIX_COLUMNS),
                "{} changed during {stage}",
                sample.name
            );
        }
    };
    window.set_stop_indeterminate(true);
    advance(0);
    window.set_stop_indeterminate(false);
    advance(0);
    advance(300);
    assert_cells(&snapshot(window), &frames[2], "browser palette at 300 ms");
    set_palette(window, Inactive, ChrovelleafSystemColors::default());
    let regular = snapshot(window);
    set_palette(window, Unknown, ChrovelleafSystemColors::default());
    assert_cells(
        &snapshot(window),
        &regular,
        "unavailable system preferences",
    );
    set_palette(window, Active, ChrovelleafSystemColors::default());
    assert_cells(
        &snapshot(window),
        &regular,
        "active mode with missing palette",
    );
    set_palette(window, Inactive, synthetic_palette());
    assert_cells(
        &snapshot(window),
        &regular,
        "inactive mode with a supplied palette",
    );
    set_palette(window, Active, synthetic_palette());
    let synthetic = snapshot(window);
    write_ppm(
        &folder.join(format!("native-{profile}-synthetic-300.ppm")),
        &synthetic,
    )?;
    set_palette(window, Active, colors.clone());
    assert_cells(
        &snapshot(window),
        &frames[2],
        "restored browser palette at 300 ms",
    );
    set_palette(window, Active, synthetic_palette());
    advance(200);
    let synthetic = snapshot(window);
    assert!(window.window().has_active_animations());
    write_ppm(
        &folder.join(format!("native-{profile}-synthetic-500.ppm")),
        &synthetic,
    )?;
    set_palette(window, Active, colors);
    assert_cells(
        &snapshot(window),
        &frames[3],
        "restored browser palette at 500 ms",
    );
    set_palette(window, Inactive, ChrovelleafSystemColors::default());
    let resumed = snapshot(window);
    for (index, sample) in all
        .iter()
        .enumerate()
        .filter(|(_, sample)| !sample.indeterminate)
    {
        assert!(
            crop(&regular, index, MATRIX_COLUMNS) == crop(&resumed, index, MATRIX_COLUMNS),
            "{} changed after restoring ordinary colors",
            sample.name
        );
    }
    println!("Palette replay: checked missing and inactive data, synthetic and browser roles, ordinary restoration and 300 → 500 ms phase");
    Ok(())
}

fn capture_rows(window: &IndicatorWindow, folder: &Path, profile: &str) -> Result<()> {
    let all = samples();
    let mut matrix = vec![Snapshot::new(MATRIX_WIDTH, MATRIX_HEIGHT); PHASES.len()];
    // Each cell is copied from the live winit window's software renderer.
    // Keeping the native surface small avoids a WSLg connection reset here.
    for (page, row) in all.chunks(ROW_SIZE).enumerate() {
        window.set_samples(Rc::new(slint::VecModel::from(row.to_vec())).into());
        advance(0);
        let frames = capture_profile(window, profile, row, ROW_SIZE)?;
        for (frame, panel) in matrix.iter_mut().zip(frames) {
            for i in 0..row.len() {
                let (x, y) = origin(page * ROW_SIZE + i, MATRIX_COLUMNS);
                let cell = crop(&panel, i, ROW_SIZE);
                let destination = frame.make_mut_slice();
                for (dy, line) in cell.chunks_exact(208).enumerate() {
                    let offset = (y + dy) * MATRIX_WIDTH as usize + x;
                    destination[offset..offset + 208].copy_from_slice(line);
                }
            }
        }
    }
    write_frames(folder, profile, &matrix)?;
    println!(
        "Verified native {profile} profile with {} states from a 656×176 winit window",
        all.len()
    );
    Ok(())
}

fn create_window(
    profile: &str,
    font: &str,
    ambient: Option<(&str, f32)>,
    all: &[Sample],
    row_matrix: bool,
    frameless: bool,
) -> Result<IndicatorWindow> {
    let window = IndicatorWindow::new()?;
    let theme = window.global::<ChrovelleafTheme>();
    theme.set_dark(profile == "dark");
    theme.set_coarse_input(matches!(
        profile,
        "coarse" | "forced-coarse" | "values-coarse"
    ));
    window.invoke_set_system_reduced(profile == "reduced");
    theme.set_font_family(font.into());
    if let Some((family, size)) = ambient {
        window.set_ambient_font_family(family.into());
        window.set_ambient_font_size(size);
    }
    window.set_row_matrix(row_matrix);
    window.set_frameless(frameless);
    window.set_samples(Rc::new(slint::VecModel::from(all.to_vec())).into());
    window.show()?;
    Ok(window)
}

fn write_origins(folder: &Path, all: &[Sample], columns: usize) -> Result<()> {
    create_dir_all(folder)?;
    let mut origins = BufWriter::new(File::create(folder.join("native-origins.tsv"))?);
    for (index, sample) in all.iter().enumerate() {
        let (x, y) = origin(index, columns);
        writeln!(origins, "{}\t{x}\t{y}", sample.name)?;
    }
    origins.flush()?;
    Ok(())
}

fn write_frames(folder: &Path, profile: &str, frames: &[Snapshot]) -> Result<()> {
    for (phase, pixels) in PHASES.iter().zip(frames) {
        write_ppm(
            &folder.join(format!("native-{profile}-{phase}.ppm")),
            pixels,
        )?;
    }
    Ok(())
}

fn capture_profile(
    window: &IndicatorWindow,
    profile: &str,
    samples: &[Sample],
    columns: usize,
) -> Result<Vec<Snapshot>> {
    assert_eq!(window.window().scale_factor(), 1., "capture at DPR 1");
    let animated: Vec<_> = samples
        .iter()
        .enumerate()
        .filter_map(|(index, sample)| sample.indeterminate.then_some(index))
        .collect();
    window.set_stop_indeterminate(true);
    advance(0);
    window.set_stop_indeterminate(false);
    advance(0);
    // Winit runs one callback after the real window opens. Slint's pinned
    // testing clock advances without returning to the OS event loop.
    let initial = snapshot(window);
    let mut frames = Vec::with_capacity(PHASES.len());
    let mut previous = 0;
    for phase in PHASES {
        advance(phase - previous);
        previous = phase;
        let pixels = snapshot(window);
        for &index in &animated {
            if phase == 300 {
                assert!(
                    crop(&initial, index, columns) != crop(&pixels, index, columns),
                    "animation advances"
                );
            }
            if phase == 1000 {
                assert!(
                    crop(&initial, index, columns) == crop(&pixels, index, columns),
                    "one-second repeat"
                );
            }
        }
        if phase == 300 {
            assert_eq!(
                window.window().has_active_animations(),
                !animated.is_empty()
            );
        }
        frames.push(pixels);
    }

    let fitting_side_values: Vec<_> = samples
        .iter()
        .enumerate()
        .filter(|(_, sample)| {
            matches!(
                sample.name.as_str(),
                "bar-side" | "bar-side-rtl" | "bar-narrow-rtl"
            )
        })
        .collect();
    if !fitting_side_values.is_empty() {
        window.set_force_single_line_side_values(true);
        let single_line = snapshot(window);
        window.set_force_single_line_side_values(false);
        for (index, sample) in fitting_side_values {
            assert!(
                crop(&initial, index, columns) == crop(&single_line, index, columns),
                "{} changed when explicitly disabling side value wrapping",
                sample.name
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
        let stopped = snapshot(window);
        advance(200);
        let later = snapshot(window);
        assert!(
            !window.window().has_active_animations(),
            "determinate clock is idle"
        );
        for &index in &animated {
            assert!(
                crop(&stopped, index, columns) == crop(&later, index, columns),
                "determinate rendering is stable"
            );
        }
        window.set_stop_indeterminate(false);
        advance(0);
        let resumed = snapshot(window);
        for &index in &animated {
            assert!(
                crop(&initial, index, columns) == crop(&resumed, index, columns),
                "indeterminate entry restarts the cycle"
            );
        }

        advance(300);
        window.set_hide_indeterminate(true);
        let hidden = snapshot(window);
        advance(200);
        let still_hidden = snapshot(window);
        assert!(
            !window.window().has_active_animations(),
            "hidden clock is idle"
        );
        for &index in &animated {
            assert!(
                crop(&hidden, index, columns)
                    .iter()
                    .all(|pixel| (pixel.r, pixel.g, pixel.b) == (255, 255, 255)),
                "hidden cells are clear"
            );
            assert!(
                crop(&hidden, index, columns) == crop(&still_hidden, index, columns),
                "hidden pixels do not change"
            );
        }
        window.set_hide_indeterminate(false);
        advance(0);
        let shown = snapshot(window);
        for &index in &animated {
            assert!(
                crop(&initial, index, columns) == crop(&shown, index, columns),
                "showing restarts the cycle"
            );
        }

        if !animated.is_empty() {
            let assert_phase = |frame: &Snapshot, reference: &Snapshot| {
                for &index in &animated {
                    assert!(
                        crop(frame, index, columns) == crop(reference, index, columns),
                        "unexpected progress phase"
                    );
                }
            };
            advance(300);
            window.invoke_set_system_reduced(true);
            assert_phase(&snapshot(window), &frames[2]);
            advance(200);
            assert_phase(&snapshot(window), &frames[3]);
            assert!(window.window().has_active_animations());
            window.invoke_set_system_reduced(false);
            assert_phase(&snapshot(window), &frames[3]);
            advance(250);
            assert_phase(&snapshot(window), &frames[4]);

            window.set_stationary(true);
            advance(0);
            let still = snapshot(window);
            for &index in &animated {
                let cell = crop(&still, index, columns);
                if samples[index].kind == IndicatorKind::Circle {
                    assert!(
                        cell == crop(&initial, index, columns),
                        "stationary circle starts at twelve o'clock with a quarter arc"
                    );
                } else if !samples[index].side {
                    let track = &cell[30 * 208..31 * 208];
                    let blue = |p: &Rgba8Pixel| (p.r, p.g, p.b) == (59, 99, 251);
                    let left = track.iter().position(blue).expect("stationary fill");
                    let right = track.iter().rposition(blue).expect("stationary fill");
                    assert!(
                        (143..=147).contains(&(right - left + 1))
                            && (206..=208).contains(&(left + right)),
                        "stationary pill is centered at 70% width"
                    );
                }
            }
            advance(350);
            assert_phase(&snapshot(window), &still);
            assert!(!window.window().has_active_animations());
            window.set_stationary(false);
            advance(0);
            assert_phase(&snapshot(window), &initial);
            advance(300);
            assert_phase(&snapshot(window), &frames[2]);

            window.set_hide_ancestor(true);
            let hidden = snapshot(window);
            advance(200);
            assert_phase(&snapshot(window), &hidden);
            assert!(
                !window.window().has_active_animations(),
                "a hidden ancestor sleeps"
            );
            window.set_hide_ancestor(false);
            advance(0);
            assert_phase(&snapshot(window), &frames[3]);

            window.set_follow_host_motion(true);
            window.invoke_set_system_reduced(true);
            advance(0);
            assert_phase(&snapshot(window), &still);
            assert!(!window.window().has_active_animations());
            window.invoke_set_system_reduced(false);
            advance(0);
            assert_phase(&snapshot(window), &initial);
            window.set_follow_host_motion(false);
            println!("Lifecycle: phase 300 → 500 → 750 across system changes, explicit and host-bound stationary, direct hide restart, ancestor idle, and determinate idle");
        }
    }
    Ok(frames)
}
