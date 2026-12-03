use crate::{
    AreaGradientBench, AreaGradientCase, AreaGradientWindow, ColorChannel, ColorSpace, ColorValue,
};
use slint::platform::{Key, PointerEventButton, WindowEvent};
use slint::{ComponentHandle, LogicalPosition, ModelRc, Rgba8Pixel, SharedPixelBuffer, VecModel};
use std::{
    cell::RefCell,
    fs::File,
    path::Path,
    process::Command,
    rc::Rc,
    time::{Duration, Instant},
};

const SPACES: [&str; 3] = ["rgb", "hsl", "hsb"];
const PAIRS: [(usize, usize); 6] = [(0, 1), (1, 0), (0, 2), (2, 0), (1, 2), (2, 1)];
const REPEATED: [(usize, usize); 6] = [(0, 0), (1, 1), (2, 2), (3, 0), (0, 3), (3, 3)];
const OTHER_ALPHA: [(usize, usize); 4] = [(3, 1), (1, 3), (3, 2), (2, 3)];

fn pairs(size: &str) -> &[(usize, usize)] {
    match size {
        "repeat" => &REPEATED,
        "alpha" => &OTHER_ALPHA,
        _ => &PAIRS,
    }
}

fn maximum(channel: ColorChannel) -> f32 {
    match channel {
        ColorChannel::Red | ColorChannel::Green | ColorChannel::Blue => 255.,
        ColorChannel::Hue => 360.,
        ColorChannel::Alpha => 1.,
        _ => 100.,
    }
}

fn pose_amount(position: f32, channel: ColorChannel) -> f32 {
    if channel == ColorChannel::Alpha {
        (position * 100.).round() / 100.
    } else {
        (position * maximum(channel)).round()
    }
}

fn cases(space: &str, second_pose: bool, size: &str) -> Vec<AreaGradientCase> {
    use ColorChannel::*;
    let (space, channels, held) = match space {
        "rgb" => (
            ColorSpace::Rgb,
            [Red, Green, Blue, Alpha],
            [37., 101., 173.],
        ),
        "hsl" => (
            ColorSpace::Hsl,
            [Hue, Saturation, Lightness, Alpha],
            [217., 63., 37.],
        ),
        "hsb" => (
            ColorSpace::Hsb,
            [Hue, Saturation, Brightness, Alpha],
            [217., 63., 71.],
        ),
        _ => panic!("unknown color space {space}"),
    };
    let (px, py, alpha) = if second_pose {
        (0.79, 0.76, 0.73)
    } else {
        (0.19, 0.23, 0.41)
    };
    pairs(size)
        .iter()
        .map(|&(x, y)| {
            let mut values = [held[0], held[1], held[2], alpha];
            values[x] = pose_amount(px, channels[x]);
            values[y] = pose_amount(py, channels[y]);
            AreaGradientCase {
                x_channel: channels[x],
                y_channel: channels[y],
                value: ColorValue {
                    space,
                    first: values[0],
                    second: values[1],
                    third: values[2],
                    alpha: values[3],
                },
            }
        })
        .collect()
}

pub fn run(
    mut args: impl Iterator<Item = String>,
    frameless: bool,
) -> Result<(), slint::PlatformError> {
    let action = args.next().expect("area gradient action");
    let output = args.next().expect("output directory");
    std::fs::create_dir_all(&output).expect("create gradient capture directory");
    let output = Path::new(&output);
    if matches!(
        action.as_str(),
        "--area-gradient-matrix" | "--area-gradient-edge-matrix"
    ) {
        let sizes = if action == "--area-gradient-matrix" {
            ["compact", "large"]
        } else {
            ["repeat", "alpha"]
        };
        let executable = std::env::current_exe().expect("locate this fixture executable");
        for scale in ["1", "2"] {
            for direction in ["ltr", "rtl"] {
                for size in sizes {
                    for space in SPACES {
                        let mut child = Command::new(&executable);
                        if frameless {
                            child.arg("--frameless");
                        }
                        let status = child
                            .env("SLINT_SCALE_FACTOR", scale)
                            .arg("--area-gradient-scene")
                            .arg(output)
                            .args([space, direction, size])
                            .status()
                            .expect("start packaged ColorArea fixture");
                        assert!(
                            status.success(),
                            "capture failed for {space} {direction} {size} at {scale}×"
                        );
                    }
                }
            }
        }
        return Ok(());
    }
    let space = args.next().expect("rgb, hsl, or hsb");
    if action == "--area-gradient-bench" {
        return bench(output, space);
    }
    assert_eq!(action, "--area-gradient-scene");
    let direction = args.next().expect("ltr or rtl");
    let size = args.next().expect("compact or large");
    assert!(matches!(direction.as_str(), "ltr" | "rtl"));
    assert!(matches!(
        size.as_str(),
        "compact" | "large" | "repeat" | "alpha"
    ));
    let window = AreaGradientWindow::new()?;
    window.set_compact(size == "compact");
    window.set_rtl(direction == "rtl");
    window.set_frameless(frameless);
    window.set_cases(ModelRc::new(VecModel::from(cases(&space, false, &size))));
    let weak = window.as_weak();
    let output = output.to_owned();
    slint::Timer::single_shot(Duration::from_millis(180), move || {
        let window = weak.upgrade().unwrap();
        let scale = window.window().scale_factor();
        let name = format!("{space}-{direction}-{size}-{scale}x");
        for pose in [0, 1] {
            if pose == 1 {
                window.set_cases(ModelRc::new(VecModel::from(cases(&space, true, &size))));
            }
            let pixels = window
                .window()
                .take_snapshot()
                .expect("read ColorArea framebuffer");
            assert_eq!(
                (pixels.width(), pixels.height()),
                ((640. * scale) as u32, (400. * scale) as u32)
            );
            write_png(&output.join(format!("{name}-{pose}.png")), &pixels);
        }
        verify_axes(&window, &space, direction == "rtl", &size);
        println!("fixture: ColorArea {name} captured and input verified");
        slint::quit_event_loop().unwrap();
    });
    window.run()
}

fn verify_axes(window: &AreaGradientWindow, space: &str, rtl: bool, size: &str) {
    let trace = Rc::new(RefCell::new(Vec::new()));
    let changes = trace.clone();
    window.on_cell_changed(move |index, value| changes.borrow_mut().push((index, false, value)));
    let endings = trace.clone();
    window.on_cell_ended(move |index, value| endings.borrow_mut().push((index, true, value)));
    let native = window.window();
    native.dispatch_event(WindowEvent::WindowActiveChanged(true));
    let click = |position| {
        let button = PointerEventButton::Left;
        native.dispatch_event(WindowEvent::PointerMoved { position });
        native.dispatch_event(WindowEvent::PointerPressed { position, button });
        native.dispatch_event(WindowEvent::PointerReleased { position, button });
    };
    let (width, height) = if size == "compact" {
        (104., 84.)
    } else {
        (192., 176.)
    };
    for (index, cell) in cases(space, true, size).into_iter().enumerate() {
        let (x, y) = pairs(size)[index];
        let position = LogicalPosition::new(
            16. + (index % 3) as f32 * (width + 16.) + width / 4.,
            16. + (index / 3) as f32 * (height + 16.) + height * 3. / 8.,
        );
        click(position);
        let mut channels = [
            cell.value.first,
            cell.value.second,
            cell.value.third,
            cell.value.alpha,
        ];
        channels[x] = pose_amount(if rtl { 0.75 } else { 0.25 }, cell.x_channel);
        channels[y] = if y == 3 {
            0.62
        } else {
            pose_amount(0.625, cell.y_channel)
        };
        let check_trace = |channels| expect_trace(&trace, index, cell.value.space, channels);
        check_trace(channels);
        native.dispatch_event(WindowEvent::KeyPressed {
            text: Key::RightArrow.into(),
        });
        native.dispatch_event(WindowEvent::KeyReleased {
            text: Key::RightArrow.into(),
        });
        let step = if x == 3 { 0.01 } else { 1. };
        channels[x] += if rtl { -step } else { step };
        check_trace(channels);
        native.dispatch_event(WindowEvent::KeyPressed {
            text: Key::UpArrow.into(),
        });
        native.dispatch_event(WindowEvent::KeyReleased {
            text: Key::UpArrow.into(),
        });
        channels[y] += if y == 3 { 0.01 } else { 1. };
        check_trace(channels);
    }
    if space == "hsl" && size == "repeat" {
        let mut cases = cases(space, true, size);
        cases[1].value.second = 62.5;
        window.set_cases(ModelRc::new(VecModel::from(cases.clone())));
        let position = LogicalPosition::new(16. + width + 16. + width / 4., 16. + height * 3. / 8.);
        click(position);
        let value = &cases[1].value;
        expect_trace(
            &trace,
            1,
            value.space,
            [
                value.first,
                if rtl { 75. } else { 25. },
                value.third,
                value.alpha,
            ],
        );
        cases[1].value.second = 63.;
        let unchanged = cases[1].value.clone();
        window.set_cases(ModelRc::new(VecModel::from(cases)));
        click(position);
        assert_eq!(trace.take(), [(1, true, unchanged)]);
    }
    if space == "rgb" && size == "repeat" {
        let mut cases = cases(space, true, size);
        cases[0].x_channel = ColorChannel::Hue;
        let value = cases[0].value.clone();
        window.set_cases(ModelRc::new(VecModel::from(cases)));
        click(LogicalPosition::new(
            16. + width / 4.,
            16. + height * 3. / 8.,
        ));
        expect_trace(
            &trace,
            0,
            value.space,
            [159., if rtl { 191. } else { 64. }, value.third, value.alpha],
        );
    }
}

fn expect_trace(
    trace: &RefCell<Vec<(i32, bool, ColorValue)>>,
    index: usize,
    space: ColorSpace,
    channels: [f32; 4],
) {
    let events = trace.take();
    assert_eq!(events.len(), 2, "{space:?} axis {index}: {events:?}");
    for ((received, ending, actual), expected_ending) in events.into_iter().zip([false, true]) {
        assert_eq!(
            (received, ending, actual.space),
            (index as i32, expected_ending, space)
        );
        assert_eq!(&[actual.first, actual.second, actual.third], &channels[..3]);
        assert!((actual.alpha - channels[3]).abs() < 0.00001);
    }
}

fn write_png(path: &Path, pixels: &SharedPixelBuffer<Rgba8Pixel>) {
    let mut encoder =
        png::Encoder::new(File::create(path).unwrap(), pixels.width(), pixels.height());
    encoder.set_color(png::ColorType::Rgba);
    encoder.set_depth(png::BitDepth::Eight);
    encoder
        .write_header()
        .unwrap()
        .write_image_data(pixels.as_bytes())
        .unwrap();
}

fn bench(output: &Path, space: String) -> Result<(), slint::PlatformError> {
    let window = AreaGradientBench::new()?;
    // The first pair varies RGB red/green or cylindrical hue/saturation.
    let original = cases(&space, false, "large").remove(0);
    let mut updated = original.clone();
    updated.value.third = if updated.value.space == ColorSpace::Rgb {
        67.
    } else {
        84.
    };
    window.set_test_case(original.clone());
    let weak = window.as_weak();
    let output = output.to_owned();
    slint::Timer::single_shot(Duration::from_millis(250), move || {
        let window = weak.upgrade().unwrap();
        let scale = window.window().scale_factor();
        let snapshot = || {
            let pixels = window
                .window()
                .take_snapshot()
                .expect("read benchmark framebuffer");
            assert_eq!(
                (pixels.width(), pixels.height()),
                ((744. * scale) as u32, (584. * scale) as u32)
            );
            std::hint::black_box(pixels);
        };
        let mut batches = Vec::new();
        for change_held in [false, true] {
            let samples = (-5..30)
                .filter_map(|index| {
                    let start = Instant::now();
                    if change_held {
                        window.set_test_case(if index % 2 == 0 {
                            original.clone()
                        } else {
                            updated.clone()
                        });
                    }
                    snapshot();
                    (index >= 0).then(|| start.elapsed().as_secs_f64() * 1000.)
                })
                .collect::<Vec<_>>();
            batches.push(samples);
        }
        let result = serde_json::json!({
            "space": space, "scale": scale, "size": [720, 560], "platform": std::env::consts::OS,
            "renderer": "winit/software", "staticMs": batches[0], "updateHeldChannelMs": batches[1],
        });
        let file = File::create(output.join(format!("bench-{space}.json"))).unwrap();
        serde_json::to_writer_pretty(file, &result).unwrap();
        slint::quit_event_loop().unwrap();
    });
    window.run()
}
