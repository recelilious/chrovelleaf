use super::TextSkeletonLinesWindow;
use serde_json::{json, Map, Value};
use slint::{ComponentHandle, Rgba8Pixel, SharedPixelBuffer, Timer, Weak};
use std::{
    fs,
    path::PathBuf,
    rc::Rc,
    time::{Duration, Instant},
};

#[cfg(test)]
mod races;

const CAPTURE_SIZE: (u32, u32) = (660, 480);
const SAMPLES: [&str; 12] = [
    "wrap",
    "resize",
    "arabic-ltr",
    "rtl",
    "rtl-left",
    "center",
    "leading",
    "hard-break",
    "elide",
    "character",
    "restored-wrap",
    "settled",
];

struct Run {
    reference: Value,
    output: PathBuf,
    measurements: std::cell::RefCell<Map<String, Value>>,
}

pub fn accessibility_probe(loading: bool) -> Result<(), slint::PlatformError> {
    let window = TextSkeletonLinesWindow::new()?;
    window.set_accessibility_probe(true);
    window.set_sample_width(158.0);
    window.set_line_height(28.0);
    window.set_copy("Bright red leaves drift past the garden gate.".into());
    window.set_loading(loading);
    window.run()
}

pub fn run(reference: PathBuf, output: PathBuf) -> Result<(), slint::PlatformError> {
    let reference = serde_json::from_slice(&fs::read(reference).unwrap()).unwrap();
    fs::create_dir_all(&output).unwrap();
    let run = Rc::new(Run {
        reference,
        output,
        measurements: Default::default(),
    });
    let window = TextSkeletonLinesWindow::new()?;
    window.show()?;
    advance(window.as_weak(), run, 0);
    slint::run_event_loop()
}

fn set_sample(window: &TextSkeletonLinesWindow, sample: &Value) {
    window.set_copy(sample["copy"].as_str().unwrap().into());
    window.set_sample_width(sample["width"].as_f64().unwrap() as f32);
    window.set_line_height(sample["lineHeight"].as_f64().unwrap() as f32);
    window.set_mode(sample["mode"].as_str().unwrap_or("wrap").into());
    window.set_right_to_left(sample["direction"].as_str() == Some("rtl"));
    window.set_alignment(sample["align"].as_str().unwrap_or_default().into());
    window.set_loading(sample["inert"].as_bool().unwrap());
    window.set_dark(sample["dark"].as_bool().unwrap_or(false));
}

fn frame(window: &TextSkeletonLinesWindow) -> SharedPixelBuffer<Rgba8Pixel> {
    window
        .window()
        .take_snapshot()
        .expect("software window snapshot")
}

fn capture(
    window: &TextSkeletonLinesWindow,
    run: &Run,
    name: &str,
    pixels: SharedPixelBuffer<Rgba8Pixel>,
) {
    assert_eq!(
        (pixels.width(), pixels.height()),
        CAPTURE_SIZE,
        "set SLINT_SCALE_FACTOR=2"
    );
    let file = fs::File::create(run.output.join(format!("{name}.png"))).unwrap();
    let mut encoder = png::Encoder::new(file, pixels.width(), pixels.height());
    encoder.set_color(png::ColorType::Rgba);
    let bytes: Vec<u8> = pixels
        .as_slice()
        .iter()
        .flat_map(|p| [p.r, p.g, p.b, p.a])
        .collect();
    encoder
        .write_header()
        .unwrap()
        .write_image_data(&bytes)
        .unwrap();
    run.measurements.borrow_mut().insert(
        name.into(),
        json!({
            "width": window.get_measured_width(),
            "height": window.get_measured_height(),
            "preferredWidth": window.get_measured_preferred_width(),
            "nominalHeight": window.get_nominal_height(),
            "loading": window.get_loading(),
            "reducedMotion": window.get_reduced_motion(),
        }),
    );
}

fn advance(weak: Weak<TextSkeletonLinesWindow>, run: Rc<Run>, index: usize) {
    let window = weak.upgrade().unwrap();
    if let Some(name) = SAMPLES.get(index) {
        set_sample(&window, &run.reference["samples"][name]);
        capture_sample(weak, run, index, Instant::now());
    } else {
        set_sample(&window, &run.reference["samples"]["wrap"]);
        window.set_reduced_motion(false);
        Timer::single_shot(Duration::from_millis(110), move || {
            let window = weak.upgrade().unwrap();
            capture(&window, &run, "motion-first", frame(&window));
            Timer::single_shot(Duration::from_millis(473), move || {
                let window = weak.upgrade().unwrap();
                capture(&window, &run, "motion-second", frame(&window));
                fs::write(
                    run.output.join("native.json"),
                    serde_json::to_vec_pretty(&*run.measurements.borrow()).unwrap(),
                )
                .unwrap();
                println!("fixture: captured the Text skeleton matrix");
                Timer::single_shot(Duration::from_millis(800), || {
                    slint::quit_event_loop().unwrap()
                });
            });
        });
    }
}

fn capture_sample(
    weak: Weak<TextSkeletonLinesWindow>,
    run: Rc<Run>,
    index: usize,
    started: Instant,
) {
    Timer::single_shot(Duration::from_millis(50), move || {
        let window = weak.upgrade().unwrap();
        let pixels = frame(&window);
        // Keep the first case unchanged until its frame arrives at the requested scale.
        if index == 0
            && ((pixels.width(), pixels.height()) != CAPTURE_SIZE
                || pixels
                    .as_slice()
                    .iter()
                    .all(|pixel| *pixel == pixels.as_slice()[0]))
        {
            assert!(
                started.elapsed() < Duration::from_secs(3),
                "Initial loading Text never painted at 2× scale"
            );
            capture_sample(weak, run, index, started);
            return;
        }
        capture(&window, &run, SAMPLES[index], pixels);
        advance(weak, run, index + 1);
    });
}
