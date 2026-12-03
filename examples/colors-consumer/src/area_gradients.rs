use crate::{
    AreaGradientBench, AreaGradientCase, AreaGradientWindow, ColorChannel, ColorSpace, ColorValue,
};
use slint::{ComponentHandle, ModelRc, Rgba8Pixel, SharedPixelBuffer, VecModel};
use std::{
    fs::File,
    path::Path,
    process::Command,
    time::{Duration, Instant},
};

const SPACES: [&str; 3] = ["rgb", "hsl", "hsb"];
const PAIRS: [(usize, usize); 6] = [(0, 1), (1, 0), (0, 2), (2, 0), (1, 2), (2, 1)];

fn cases(space: &str, second_pose: bool) -> Vec<AreaGradientCase> {
    use ColorChannel::*;
    let (space, channels, held, maxima) = match space {
        "rgb" => (
            ColorSpace::Rgb,
            [Red, Green, Blue],
            [37., 101., 173.],
            [255., 255., 255.],
        ),
        "hsl" => (
            ColorSpace::Hsl,
            [Hue, Saturation, Lightness],
            [217., 63., 37.],
            [360., 100., 100.],
        ),
        "hsb" => (
            ColorSpace::Hsb,
            [Hue, Saturation, Brightness],
            [217., 63., 71.],
            [360., 100., 100.],
        ),
        _ => panic!("unknown color space {space}"),
    };
    let (px, py, alpha) = if second_pose {
        (0.79, 0.76, 0.73)
    } else {
        (0.19, 0.23, 0.41)
    };
    PAIRS
        .iter()
        .map(|&(x, y)| {
            let mut values = held;
            values[x] = (px * maxima[x] as f32).round();
            values[y] = (py * maxima[y] as f32).round();
            AreaGradientCase {
                x_channel: channels[x],
                y_channel: channels[y],
                value: ColorValue {
                    space,
                    first: values[0],
                    second: values[1],
                    third: values[2],
                    alpha,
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
    if action == "--area-gradient-matrix" {
        let executable = std::env::current_exe().expect("locate this fixture executable");
        for scale in ["1", "2"] {
            for direction in ["ltr", "rtl"] {
                for size in ["compact", "large"] {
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
    assert!(matches!(size.as_str(), "compact" | "large"));
    let window = AreaGradientWindow::new()?;
    window.set_compact(size == "compact");
    window.set_rtl(direction == "rtl");
    window.set_frameless(frameless);
    window.set_cases(ModelRc::new(VecModel::from(cases(&space, false))));
    let weak = window.as_weak();
    let output = output.to_owned();
    slint::Timer::single_shot(Duration::from_millis(180), move || {
        let window = weak.upgrade().unwrap();
        let scale = window.window().scale_factor();
        let name = format!("{space}-{direction}-{size}-{scale}x");
        for pose in [0, 1] {
            if pose == 1 {
                window.set_cases(ModelRc::new(VecModel::from(cases(&space, true))));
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
        println!("fixture: ColorArea {name} captured");
        slint::quit_event_loop().unwrap();
    });
    window.run()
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
    let original = cases(&space, false).remove(0);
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
