use super::TextSkeletonLinesWindow;
use serde_json::{json, Map, Value};
use slint::{ComponentHandle, Timer, Weak};
use std::{fs, path::PathBuf, rc::Rc, time::Duration};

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

fn capture(window: &TextSkeletonLinesWindow, run: &Run, name: &str) {
    let pixels = window
        .window()
        .take_snapshot()
        .expect("snapshot from winit software");
    assert_eq!(
        (pixels.width(), pixels.height()),
        (660, 480),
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
        // On Wayland the first window configure and paint may still be pending.
        let delay = if index == 0 { 250 } else { 50 };
        Timer::single_shot(Duration::from_millis(delay), move || {
            capture(&weak.upgrade().unwrap(), &run, name);
            advance(weak, run, index + 1);
        });
    } else {
        set_sample(&window, &run.reference["samples"]["wrap"]);
        window.set_reduced_motion(false);
        Timer::single_shot(Duration::from_millis(110), move || {
            capture(&weak.upgrade().unwrap(), &run, "motion-first");
            Timer::single_shot(Duration::from_millis(473), move || {
                capture(&weak.upgrade().unwrap(), &run, "motion-second");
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
