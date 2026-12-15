// SPDX-License-Identifier: Apache-2.0
use std::{
    fmt::Write as _,
    fs,
    path::{Path, PathBuf},
    time::{Duration, Instant},
};

use i_slint_backend_testing::{AccessibleLiveness, AccessibleRole, ElementHandle, ElementQuery};
use slint::{
    platform::{Key, WindowEvent},
    Color, ComponentHandle, ModelRc, PlatformError, VecModel,
};

slint::include_modules!();

fn samples() -> ModelRc<PendingArcSample> {
    let mut entries = Vec::new();
    for (palette, static_color, surface) in [
        ("regular", StaticColor::None, 0xffffff),
        ("white", StaticColor::White, 0x303030),
        ("black", StaticColor::Black, 0xf4f4f4),
    ] {
        let surface = Color::from_argb_encoded(0xff000000 | surface);
        for (name, button_size) in [
            ("s", ControlSize::S),
            ("m", ControlSize::M),
            ("l", ControlSize::L),
            ("xl", ControlSize::Xl),
        ] {
            entries.push(PendingArcSample {
                name: format!("{palette}-button-{name}").into(),
                button_size,
                surface,
                static_color,
                ..Default::default()
            });
        }
        for (name, action_size) in [
            ("xs", ActionSize::Xs),
            ("s", ActionSize::S),
            ("m", ActionSize::M),
            ("l", ActionSize::L),
            ("xl", ActionSize::Xl),
        ] {
            entries.push(PendingArcSample {
                name: format!("{palette}-action-{name}").into(),
                action: true,
                action_size,
                surface,
                static_color,
                ..Default::default()
            });
        }
    }
    ModelRc::new(VecModel::from(entries))
}

fn rgb(value: u32) -> Color {
    Color::from_argb_encoded(0xff000000 | value)
}

enum MissingRole {
    Both,
    Canvas,
    ButtonText,
}

struct Capture {
    app: PendingArcWindow,
    output: PathBuf,
    pending_since: Instant,
}

impl Capture {
    fn key(&self, key: Key) {
        self.app
            .window()
            .dispatch_event(WindowEvent::KeyPressed { text: key.into() });
        self.app
            .window()
            .dispatch_event(WindowEvent::KeyReleased { text: key.into() });
    }

    fn start_pending(&mut self) {
        slint::platform::update_timers_and_animations();
        self.pending_since = Instant::now();
        self.app.set_pending(true);
    }

    fn palette(&self, dark: bool, forced: Option<(u32, u32)>) {
        self.preferences(
            dark,
            forced.map(|(ink, canvas)| {
                let ink = rgb(ink);
                let canvas = rgb(canvas);
                ChrovelleafSystemColors {
                    button_border: ink,
                    button_face: canvas,
                    button_text: ink,
                    canvas,
                    canvas_text: ink,
                    gray_text: ink,
                    highlight: ink,
                    highlight_text: canvas,
                    ..Default::default()
                }
            }),
        );
    }

    fn incomplete_palette(&self, dark: bool, missing: MissingRole) {
        let colors = if matches!(missing, MissingRole::Both) {
            ChrovelleafSystemColors::default()
        } else {
            let ink = rgb(0xe2275b);
            let canvas = rgb(0x1e73ac);
            ChrovelleafSystemColors {
                button_border: ink,
                button_face: canvas,
                button_text: if matches!(missing, MissingRole::ButtonText) {
                    Color::default()
                } else {
                    ink
                },
                canvas: if matches!(missing, MissingRole::Canvas) {
                    Color::default()
                } else {
                    canvas
                },
                canvas_text: ink,
                gray_text: rgb(0xffffff),
                highlight: ink,
                highlight_text: canvas,
                ..Default::default()
            }
        };
        self.preferences(dark, Some(colors));
    }

    fn preferences(&self, dark: bool, colors: Option<ChrovelleafSystemColors>) {
        self.app.set_dark(dark);
        // Keep the host backdrop in its ordinary scheme when it has no usable contrast pair.
        let face = colors
            .as_ref()
            .filter(|roles| roles.button_text.alpha() > 0 && roles.canvas.alpha() > 0)
            .map_or_else(
                || rgb(if dark { 0x121212 } else { 0xffffff }),
                |roles| roles.canvas,
            );
        self.app.set_face(face);
        self.app
            .global::<ChrovelleafTheme>()
            .set_system_preferences(colors.map_or_else(
                ChrovelleafSystemPreferences::default,
                |colors| ChrovelleafSystemPreferences {
                    forced_color_mode: SystemForcedColorMode::Active,
                    colors,
                    ..Default::default()
                },
            ));
    }

    fn frame(&self, name: &str, visible: bool) {
        slint::platform::update_timers_and_animations();
        let elapsed = self.pending_since.elapsed().as_secs_f64() * 1000.0;
        let animation_elapsed = self.app.get_animation_elapsed();
        let image = self
            .app
            .window()
            .take_snapshot()
            .expect("capture winit software pixels");
        fs::write(self.output.join(format!("{name}.rgba")), image.as_bytes())
            .expect("write private software frame");

        let nodes = ElementQuery::from_root(&self.app)
            .match_accessible_role(AccessibleRole::ProgressIndicator)
            .find_all();
        assert_eq!(
            nodes.len(),
            if visible { 28 } else { 1 },
            "progress nodes at {name}"
        );
        let mut arcs = Vec::new();
        for node in nodes {
            let label = node.accessible_label().expect("named progress indicator");
            assert_eq!(node.accessible_live_region(), Some(AccessibleLiveness::Off));
            let at = node.absolute_position();
            let size = node.size();
            let mut data = format!(
                "{{\"name\":\"{label}\",\"x\":{},\"y\":{},\"width\":{},\"height\":{}",
                at.x, at.y, size.width, size.height
            );
            let samples = node
                .query_descendants()
                .match_id("ButtonProgress::arc-sample")
                .find_all();
            if let (Some(first), Some(last)) = (samples.first(), samples.last()) {
                let stroke = first.size().width;
                let coordinate = |sample: &ElementHandle| {
                    let point = sample.absolute_position();
                    [point.x - at.x + stroke / 2.0, point.y - at.y + stroke / 2.0]
                };
                let [fx, fy] = coordinate(first);
                let [lx, ly] = coordinate(last);
                write!(
                    data,
                    ",\"stroke\":{stroke},\"start\":[{fx},{fy}],\"end\":[{lx},{ly}]"
                )
                .unwrap();
            }
            if let Some(track) = node
                .query_descendants()
                .match_id("ButtonProgress::track-layer")
                .find_first()
            {
                write!(data, ",\"trackDiameter\":{}", track.size().width).unwrap();
            }
            data.push('}');
            arcs.push(data);
        }
        let focus = self.app.get_focused_control();
        let controls = ElementQuery::from_root(&self.app)
            .match_accessible_role(AccessibleRole::Button)
            .find_all();
        let button_name = if cfg!(target_os = "linux") && self.app.get_pending() {
            "regular-button-s regular-button-s-pending"
        } else {
            "regular-button-s"
        };
        for key in [button_name, "regular-action-xs"] {
            let node = controls
                .iter()
                .find(|node| node.accessible_label().is_some_and(|label| label == key))
                .expect("named button retains its role throughout the pending interval");
            assert_eq!(node.accessible_enabled(), Some(!self.app.get_pending()));
        }
        let data = format!("{{\"frame\":\"{name}\",\"ms\":{elapsed:.3},\"animationMs\":{animation_elapsed},\"scale\":{},\"width\":{},\"height\":{},\"focus\":\"{focus}\",\"activations\":{},\"arcs\":[{}]}}\n",
            self.app.window().scale_factor(), image.width(), image.height(), self.app.get_activations(), arcs.join(","));
        fs::write(self.output.join(format!("{name}.json")), data)
            .expect("write private geometry frame");
    }
}

type Step = (u64, fn(&mut Capture));
const STEPS: &[Step] = &[
    (300, |f| {
        f.key(Key::Tab);
        assert_eq!(f.app.get_focused_control(), "regular-button-s");
        f.key(Key::Return);
        assert_eq!(f.app.get_activations(), 1);
        f.start_pending();
    }),
    (400, |f| {
        f.frame("early", false);
        f.app.set_pending(false);
    }),
    (650, |f| {
        f.frame("canceled", false);
        f.start_pending();
    }),
    (965, |f| {
        f.key(Key::Return);
        assert_eq!(f.app.get_focused_control(), "regular-button-s");
        assert_eq!(f.app.get_activations(), 1);
        f.frame("hidden", false);
    }),
    (55, |f| f.frame("reveal", true)),
    (125, |f| f.frame("phase-1150", true)),
    (145, |f| f.frame("phase-1300", true)),
    (195, |f| f.frame("phase-1500", true)),
    (235, |f| f.frame("phase-1750", true)),
    (245, |f| f.frame("cycle", true)),
    (30, |f| {
        f.palette(true, None);
    }),
    (35, |f| {
        f.frame("dark-running", true);
        f.palette(true, Some((0xffffff, 0x000000)));
    }),
    (35, |f| {
        f.frame("forced-dark-running", true);
        f.palette(false, Some((0x000000, 0xffffff)));
    }),
    (35, |f| f.frame("forced-light-running", true)),
    (35, |f| {
        f.app.set_stationary(true);
        f.palette(true, None);
    }),
    (40, |f| {
        f.frame("dark-still", true);
        f.palette(true, Some((0xffffff, 0x000000)));
    }),
    (40, |f| {
        f.frame("forced-dark-still", true);
        f.palette(false, Some((0x000000, 0xffffff)));
    }),
    (40, |f| {
        f.frame("forced-light-still", true);
        f.palette(false, Some((0xe2275b, 0x1e73ac)));
    }),
    (40, |f| {
        f.frame("synthetic", true);
        f.palette(false, None);
    }),
    (40, |f| f.frame("still", true)),
    (175, |f| {
        f.frame("still-later", true);
        f.incomplete_palette(false, MissingRole::Both);
    }),
    (35, |f| {
        f.frame("missing-both", true);
        f.incomplete_palette(false, MissingRole::Canvas);
    }),
    (35, |f| {
        f.frame("missing-canvas", true);
        f.incomplete_palette(false, MissingRole::ButtonText);
    }),
    (35, |f| {
        f.frame("missing-button-text", true);
        f.incomplete_palette(true, MissingRole::ButtonText);
    }),
    (35, |f| {
        f.frame("missing-dark", true);
        f.app.set_explicit_button_palette(true);
    }),
    (35, |f| {
        f.frame("caller-palette", true);
        f.app.set_explicit_button_palette(false);
        f.app.set_stationary(false);
    }),
    (35, |f| {
        f.frame("missing-running", true);
        f.palette(false, Some((0xe2275b, 0x1e73ac)));
    }),
    (35, |f| {
        f.frame("restored-running", true);
        f.palette(false, None);
    }),
    (35, |f| {
        f.frame("resumed", true);
        for _ in 0..4 {
            f.key(Key::Tab);
        }
        assert_eq!(f.app.get_focused_control(), "regular-action-xs");
        f.key(Key::Return);
        assert_eq!(f.app.get_activations(), 1);
        f.app.set_pending(false);
    }),
    (35, |f| {
        f.key(Key::Return);
        assert_eq!(f.app.get_focused_control(), "regular-action-xs");
        assert_eq!(f.app.get_activations(), 2);
        f.frame("cleared", false);
        f.start_pending();
    }),
    (1030, |f| f.frame("restart", true)),
];

fn next(mut capture: Capture, steps: &'static [Step]) {
    if let Some(((delay, action), rest)) = steps.split_first() {
        slint::Timer::single_shot(Duration::from_millis(*delay), move || {
            action(&mut capture);
            next(capture, rest);
        });
    } else {
        slint::quit_event_loop().expect("stop the pending arc fixture");
    }
}

fn retain(path: &Path) {
    let mut output = fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(path)
        .unwrap();
    let source = std::env::current_exe().unwrap();
    std::io::copy(&mut fs::File::open(&source).unwrap(), &mut output).unwrap();
    fs::set_permissions(path, fs::metadata(source).unwrap().permissions()).unwrap();
}

fn main() -> Result<(), PlatformError> {
    let mut args = std::env::args_os().skip(1);
    let first = args
        .next()
        .expect("capture directory or --retain-executable");
    if first == "--retain-executable" {
        retain(Path::new(
            &args.next().expect("destination for the staged executable"),
        ));
        return Ok(());
    }
    let output = PathBuf::from(first);
    fs::create_dir_all(&output).expect("create private capture directory");
    let app = PendingArcWindow::new()?;
    let density = args.next().expect("fine or coarse");
    assert!(density == "fine" || density == "coarse");
    app.set_coarse(density == "coarse");
    app.set_samples(samples());
    app.show()?;
    next(
        Capture {
            app,
            output,
            pending_since: Instant::now(),
        },
        STEPS,
    );
    slint::run_event_loop()
}
