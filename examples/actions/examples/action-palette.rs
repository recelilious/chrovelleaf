// SPDX-License-Identifier: Apache-2.0
use slint::platform::{update_timers_and_animations, Key, PointerEventButton, WindowEvent};
use slint::{
    Color, ComponentHandle, LogicalPosition, LogicalSize, Model, Rgba8Pixel, SharedPixelBuffer,
};
use std::{
    fs,
    io::Write,
    path::PathBuf,
    time::{Duration, Instant},
};

slint::include_modules!();

type Rgb = [u8; 3];
const FACE: Rgb = [29, 64, 80];
const TEXT: Rgb = [250, 207, 115];
const GRAY: Rgb = [199, 164, 252];
const HIGHLIGHT: Rgb = [28, 120, 85];
const HIGHLIGHT_TEXT: Rgb = [255, 237, 196];
const CANVAS: Rgb = [52, 48, 78];
const CANVAS_TEXT: Rgb = [245, 245, 180];
const BORDER: Rgb = [70, 170, 225];

const ACTION: usize = 0;
const DISABLED_TOGGLE: usize = 3;
const SELECTED: usize = 4;
const CLOSE: usize = 6;
const DISABLED_CLOSE: usize = 7;
const TOOLBAR: usize = 8;
const MULTIPLE: usize = 9;
const SINGLE: usize = 10;
const SEGMENTS: usize = 11;
const STANDALONE: usize = 12;
const BAR: usize = 13;

fn ink([r, g, b]: Rgb) -> Color {
    Color::from_rgb_u8(r, g, b)
}

fn colors() -> ChrovelleafSystemColors {
    ChrovelleafSystemColors {
        button_face: ink(FACE),
        button_text: ink(TEXT),
        gray_text: ink(GRAY),
        highlight: ink(HIGHLIGHT),
        highlight_text: ink(HIGHLIGHT_TEXT),
        canvas: ink(CANVAS),
        canvas_text: ink(CANVAS_TEXT),
        button_border: ink(BORDER),
        link_text: ink([250, 168, 200]),
        ..Default::default()
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
struct Bounds(f32, f32, f32, f32);

impl Bounds {
    fn top_ring(self) -> Self {
        Self(self.0, self.1 - 4., self.2, 2.)
    }
    fn center(self) -> Self {
        Self(
            self.0 + self.2 * 0.25,
            self.1 + self.3 * 0.25,
            self.2 * 0.5,
            self.3 * 0.5,
        )
    }
    fn inset(self, amount: f32) -> Self {
        Self(
            self.0 + amount,
            self.1 + amount,
            self.2 - 2. * amount,
            self.3 - 2. * amount,
        )
    }
}

struct Frame(SharedPixelBuffer<Rgba8Pixel>, f32);

impl Frame {
    fn rows(&self, Bounds(x, y, w, h): Bounds) -> impl Iterator<Item = &[Rgba8Pixel]> {
        let at = |n: f32| (n * self.1).round() as usize;
        let stride = self.0.width() as usize;
        let pixels = self.0.as_slice();
        (at(y)..at(y + h)).map(move |row| &pixels[row * stride + at(x)..row * stride + at(x + w)])
    }

    fn hits(&self, bounds: Bounds, color: Rgb) -> usize {
        self.rows(bounds)
            .flatten()
            .filter(|pixel| [pixel.r, pixel.g, pixel.b] == color)
            .count()
    }

    fn ink_hits(&self, bounds: Bounds, foreground: Rgb, background: Rgb) -> usize {
        let tip = f32::from(foreground[0]);
        let base = f32::from(background[0]);
        self.rows(bounds)
            .flatten()
            .filter(|pixel| {
                let opacity = (f32::from(pixel.r) - base) / (tip - base);
                (0.75..=1.).contains(&opacity)
                    && [pixel.g, pixel.b]
                        .into_iter()
                        .enumerate()
                        .all(|(channel, pixel)| {
                            let background = f32::from(background[channel + 1]);
                            let foreground = f32::from(foreground[channel + 1]);
                            (f32::from(pixel) - (background + opacity * (foreground - background)))
                                .abs()
                                <= 3.
                        })
            })
            .count()
    }

    fn same(&self, other: &Self, bounds: Bounds) -> bool {
        self.rows(bounds).eq(other.rows(bounds))
    }

    fn marker(&self, Bounds(x, y, w, _): Bounds, color: Rgb) -> f32 {
        let row = self.rows(Bounds(x, y + 6., w, 1.)).next().unwrap();
        let matches = |pixel: &Rgba8Pixel| [pixel.r, pixel.g, pixel.b] == color;
        let first = row.iter().position(matches).expect("leading marker edge");
        let last = row.iter().rposition(matches).expect("trailing marker edge");
        x + (first + last) as f32 / (2. * self.1)
    }

    fn save(&self, path: PathBuf) {
        let mut file = fs::File::create(path).unwrap();
        writeln!(file, "{} {} {}", self.0.width(), self.0.height(), self.1).unwrap();
        file.write_all(self.0.as_bytes()).unwrap();
    }
}

struct Probe {
    ui: ActionPaletteWindow,
    samples: Vec<Bounds>,
    output: PathBuf,
    dark: bool,
    baseline: bool,
}

impl Probe {
    fn bounds(ui: &ActionPaletteWindow) -> Vec<Bounds> {
        ui.get_samples()
            .iter()
            .map(|b| Bounds(b.x, b.y, b.w, b.h))
            .collect()
    }

    fn palette(&self, active: bool, colors: ChrovelleafSystemColors) {
        self.ui.invoke_set_theme(ChrovelleafSystemPreferences {
            color_scheme: if self.dark {
                SystemColorScheme::Dark
            } else {
                SystemColorScheme::Light
            },
            forced_color_mode: if active {
                SystemForcedColorMode::Active
            } else {
                SystemForcedColorMode::Inactive
            },
            motion: SystemMotionPreference::Full,
            colors,
        });
    }

    fn capture(&self, name: &str) -> Frame {
        update_timers_and_animations();
        assert_eq!(
            Self::bounds(&self.ui),
            self.samples,
            "geometry changed in {name}"
        );
        let window = self.ui.window();
        Frame(window.take_snapshot().unwrap(), window.scale_factor())
    }

    fn frame(&self, name: &str) -> Frame {
        let frame = self.capture(name);
        frame.save(self.output.join(format!("{name}.rgba")));
        frame
    }

    fn key(&self, key: Key) {
        let text = slint::SharedString::from(char::from(key));
        self.ui
            .window()
            .dispatch_event(WindowEvent::KeyPressed { text: text.clone() });
        self.ui
            .window()
            .dispatch_event(WindowEvent::KeyReleased { text });
    }

    fn pointer(&self, index: usize, down: Option<bool>) {
        let Bounds(x, y, w, h) = self.samples[index];
        let position = LogicalPosition::new(x + w / 2., y + h / 2.);
        let button = PointerEventButton::Left;
        self.ui.window().dispatch_event(match down {
            Some(true) => WindowEvent::PointerPressed { position, button },
            Some(false) => WindowEvent::PointerReleased { position, button },
            None => WindowEvent::PointerMoved { position },
        });
    }

    fn color(&self, frame: &Frame, index: usize, color: Rgb, minimum: usize) {
        let actual = frame.hits(self.samples[index], color);
        assert!(
            actual >= minimum,
            "sample {index} color {color:?}: {actual} < {minimum}"
        );
    }

    fn steady(&self) {
        self.palette(false, colors());
        let ordinary = self.frame("ordinary");
        self.palette(true, colors());
        let forced = self.frame("forced");
        if self.baseline {
            for index in ACTION..=BAR {
                assert!(
                    ordinary.same(&forced, self.samples[index]),
                    "baseline sample {index} unexpectedly uses roles"
                );
            }
        } else {
            for index in [ACTION, 1, 2, TOOLBAR, MULTIPLE, SINGLE] {
                self.color(&forced, index, FACE, 100);
                assert!(
                    forced.ink_hits(self.samples[index], TEXT, FACE) >= 5,
                    "sample {index} is missing ButtonText"
                );
            }
            self.color(&forced, DISABLED_TOGGLE, FACE, 100);
            self.color(&forced, DISABLED_TOGGLE, GRAY, 5);
            for index in [SELECTED, 5, MULTIPLE, SINGLE] {
                self.color(&forced, index, HIGHLIGHT, 100);
                self.color(&forced, index, HIGHLIGHT_TEXT, 5);
            }
            self.color(&forced, CLOSE, TEXT, 5);
            self.color(&forced, DISABLED_CLOSE, GRAY, 5);
            for index in [SEGMENTS, STANDALONE] {
                self.color(&forced, index, GRAY, 100);
                self.color(&forced, index, HIGHLIGHT_TEXT, 5);
            }
            self.color(&forced, SEGMENTS, CANVAS, 200);
            for role in [CANVAS, CANVAS_TEXT, BORDER, FACE, TEXT] {
                self.color(&forced, BAR, role, 5);
            }
            for (name, palette, fallback) in [
                (
                    "no-button-text",
                    ChrovelleafSystemColors {
                        button_text: Color::default(),
                        ..colors()
                    },
                    ACTION,
                ),
                (
                    "no-button-face",
                    ChrovelleafSystemColors {
                        button_face: Color::default(),
                        ..colors()
                    },
                    ACTION,
                ),
                (
                    "no-highlight-text",
                    ChrovelleafSystemColors {
                        highlight_text: Color::default(),
                        ..colors()
                    },
                    SELECTED,
                ),
                (
                    "no-highlight",
                    ChrovelleafSystemColors {
                        highlight: Color::default(),
                        ..colors()
                    },
                    SELECTED,
                ),
                (
                    "no-gray-text",
                    ChrovelleafSystemColors {
                        gray_text: Color::default(),
                        ..colors()
                    },
                    DISABLED_TOGGLE,
                ),
            ] {
                self.palette(true, palette);
                assert!(
                    ordinary.same(&self.frame(name), self.samples[fallback]),
                    "{name}: incomplete pair did not fall back"
                );
            }
            self.palette(
                true,
                ChrovelleafSystemColors {
                    canvas_text: Color::default(),
                    ..colors()
                },
            );
            let no_count = self.frame("no-canvas-text");
            assert_eq!(no_count.hits(self.samples[BAR], CANVAS_TEXT), 0);
            assert_eq!(no_count.hits(self.samples[BAR], CANVAS), 0);
            self.color(&no_count, BAR, BORDER, 30);
            let Bounds(bar_x, bar_y, bar_width, bar_height) = self.samples[BAR];
            let width = self.samples[CLOSE].2;
            let close_x = if self.ui.get_rtl() {
                bar_x + bar_width - 8. - width
            } else {
                bar_x + 8.
            };
            let bar_close =
                Bounds(close_x, bar_y + (bar_height - width) / 2., width, width).center();
            assert!(
                forced.hits(bar_close, TEXT) > 5,
                "missing forced ActionBar cross"
            );
            assert!(
                ordinary.same(&no_count, bar_close),
                "CloseButton did not follow the ActionBar's ordinary backing"
            );
            self.palette(
                true,
                ChrovelleafSystemColors {
                    button_border: Color::default(),
                    ..colors()
                },
            );
            let no_border = self.frame("no-border");
            assert_eq!(no_border.hits(self.samples[BAR], BORDER), 0);
            self.color(&no_border, BAR, CANVAS, 100);
        }
        self.palette(true, ChrovelleafSystemColors::default());
        let empty = self.frame("empty");
        for index in ACTION..=BAR {
            assert!(
                ordinary.same(&empty, self.samples[index]),
                "sample {index}: an empty palette must preserve ordinary pixels"
            );
        }
        self.palette(true, colors());
        let restored = self.frame("restored");
        assert!(
            forced.0.as_bytes() == restored.0.as_bytes(),
            "restoring a complete palette changed steady pixels"
        );

        self.ui.invoke_focus_action();
        assert!(self.ui.get_action_focused());
        let focused = self.frame("focused");
        if !self.baseline {
            assert!(focused.hits(self.samples[ACTION].top_ring(), HIGHLIGHT) > 20);
            self.palette(
                true,
                ChrovelleafSystemColors {
                    highlight: Color::default(),
                    ..colors()
                },
            );
            let missing = self.frame("focus-without-highlight");
            assert!(focused.same(&missing, self.samples[ACTION].inset(5.)));
            assert_eq!(missing.hits(self.samples[ACTION].top_ring(), HIGHLIGHT), 0);
        }
        let before = self.ui.get_activations();
        self.pointer(ACTION, None);
        self.pointer(ACTION, Some(true));
        self.palette(
            true,
            ChrovelleafSystemColors {
                button_text: Color::default(),
                ..colors()
            },
        );
        assert!(self.ui.get_action_pressed());
        self.frame("pressed-incomplete");
        self.palette(true, colors());
        self.frame("pressed-restored");
        assert!(self.ui.get_action_pressed());
        assert_eq!(self.ui.get_activations(), before);
        self.pointer(ACTION, Some(false));
        assert_eq!(self.ui.get_activations(), before + 1);
        self.ui.window().dispatch_event(WindowEvent::PointerExited);
        self.ui.invoke_focus_origin();
        self.key(Key::Tab);
        assert_eq!(self.ui.get_toolbar_focus(), "first");
        self.key(if self.ui.get_rtl() {
            Key::LeftArrow
        } else {
            Key::RightArrow
        });
        assert_eq!(self.ui.get_toolbar_focus(), "last");
        self.key(Key::Return);
        assert_eq!(self.ui.get_last_event(), "tool:last");
        assert_eq!(self.ui.get_activations(), before + 2);
    }

    fn motion(self) {
        self.ui.set_reduced(false);
        let actions = self.ui.get_activations();
        let inset = self.ui.get_bar_inset();
        self.ui.set_bar_count(0);
        slint::Timer::single_shot(Duration::from_millis(55), move || {
            assert_eq!(self.ui.get_bar_label(), "2 selected");
            assert_eq!(self.ui.get_bar_inset(), inset);
            self.ui.set_bar_count(1);
            slint::Timer::single_shot(Duration::from_millis(240), move || {
                assert_eq!(self.ui.get_bar_label(), "1 selected");
                assert_eq!(self.ui.get_bar_inset(), inset);
                assert_eq!(self.ui.get_activations(), actions);
                if self.baseline {
                    self.pending();
                } else {
                    self.marker_motion(actions);
                }
            });
        });
    }

    fn marker_motion(self, actions: i32) {
        let bounds = self.samples[SEGMENTS];
        // Three justified items share the tray with two 4 px gaps.
        let travel = 2. * (bounds.2 + 4.) / 3.;
        let start = self.frame("marker-start").marker(bounds, GRAY);
        self.ui.set_segment_key("many".into());
        slint::Timer::single_shot(Duration::from_millis(32), move || {
            let before = self.capture("marker-before-palette");
            let middle = before.marker(bounds, HIGHLIGHT);
            assert!(
                (8. ..travel - 1.).contains(&(middle - start).abs()),
                "marker did not sample mid-slide: {start} -> {middle}, travel {travel}"
            );
            self.palette(
                true,
                ChrovelleafSystemColors {
                    highlight_text: Color::default(),
                    ..colors()
                },
            );
            let partial = self.capture("marker-without-foreground");
            assert_eq!(partial.hits(bounds, HIGHLIGHT), 0);
            self.palette(true, colors());
            let restored = self.capture("marker-restored");
            let resumed = restored.marker(bounds, HIGHLIGHT);
            assert!(
                (resumed - start).abs() >= (middle - start).abs() - 1.,
                "palette restoration reset the marker position"
            );
            self.ui.set_segment_key("off".into());
            for (name, frame) in [
                ("marker-before-palette", before),
                ("marker-without-foreground", partial),
                ("marker-restored", restored),
            ] {
                frame.save(self.output.join(format!("{name}.rgba")));
            }
            slint::Timer::single_shot(Duration::from_millis(240), move || {
                let reversed = self.frame("marker-reversed").marker(bounds, GRAY);
                assert!((reversed - start).abs() <= 1.);
                assert_eq!(self.ui.get_activations(), actions);
                self.pending();
            });
        });
    }

    fn pending(self) {
        self.ui.set_pending(true);
        let start = Instant::now();
        slint::Timer::single_shot(Duration::from_millis(700), move || {
            let early = self.frame("pending-hidden");
            assert_eq!(early.hits(self.samples[ACTION].center(), CANVAS), 0);
            let hidden = start.elapsed().as_millis();
            slint::Timer::single_shot(Duration::from_millis(470), move || {
                let visible = self.frame("pending-complete-palette");
                self.color(&visible, ACTION, CANVAS, 3);
                self.color(&visible, ACTION, TEXT, 5);
                let late = start.elapsed().as_millis();
                let Bounds(x, y, _, h) = self.samples[ACTION];
                let face = Bounds(x + 12., y + h / 2. - 3., 10., 6.);
                self.palette(
                    true,
                    ChrovelleafSystemColors {
                        button_face: Color::default(),
                        ..colors()
                    },
                );
                let no_face = self.frame("pending-no-button-face");
                assert_eq!(no_face.hits(face, FACE), 0);
                self.color(&no_face, ACTION, CANVAS, 3);
                self.color(&no_face, ACTION, TEXT, 5);
                self.palette(false, colors());
                let ordinary = self.frame("pending-ordinary");
                assert!(
                    no_face.same(&ordinary, face),
                    "missing ButtonFace changed ordinary backing"
                );
                for (name, palette) in [
                    (
                        "pending-no-canvas",
                        ChrovelleafSystemColors {
                            canvas: Color::default(),
                            ..colors()
                        },
                    ),
                    (
                        "pending-no-foreground",
                        ChrovelleafSystemColors {
                            button_text: Color::default(),
                            ..colors()
                        },
                    ),
                ] {
                    self.palette(true, palette);
                    let frame = self.frame(name);
                    assert_eq!(frame.hits(self.samples[ACTION].center(), TEXT), 0, "{name}");
                    assert_eq!(
                        frame.hits(self.samples[ACTION].center(), CANVAS),
                        0,
                        "{name}"
                    );
                    let ordinary_ink = if self.dark {
                        [86, 129, 255]
                    } else {
                        [59, 99, 251]
                    };
                    self.color(&frame, ACTION, ordinary_ink, 3);
                }
                self.palette(true, colors());
                let restored = self.frame("pending-restored");
                self.color(&restored, ACTION, CANVAS, 3);
                self.color(&restored, ACTION, TEXT, 5);
                println!("pending last hidden {hidden} ms, complete arc at {late} ms, fallback and running restoration checked");
                slint::quit_event_loop().unwrap();
            });
        });
    }
}

fn run_when_configured(probe: Probe, expected_scale: f32, until: Instant) {
    let window = probe.ui.window();
    let ready = window.scale_factor() == expected_scale
        && window.size() == LogicalSize::new(740., 394.).to_physical(expected_scale);
    if !ready {
        assert!(
            Instant::now() < until,
            "native window did not configure to the expected size and scale"
        );
        window.set_size(LogicalSize::new(740., 394.));
        slint::Timer::single_shot(Duration::from_millis(70), move || {
            run_when_configured(probe, expected_scale, until);
        });
        return;
    }
    window.dispatch_event(WindowEvent::WindowActiveChanged(true));
    window.dispatch_event(WindowEvent::PointerExited);
    let mut probe = probe;
    probe.samples = Probe::bounds(&probe.ui);
    probe.steady();
    probe.motion();
}

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let report_panic = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |failure| {
        report_panic(failure);
        // A panic inside a native event-loop callback can leave an open window.
        std::process::exit(101);
    }));
    let args: Vec<_> = std::env::args().skip(1).collect();
    let [mode, directory, profile] = args.as_slice() else {
        return Err("usage: action-palette --baseline|--verify OUTPUT PROFILE".into());
    };
    assert!(mode == "--baseline" || mode == "--verify");
    let (dark, coarse) = match profile.as_str() {
        "light-ltr-fine" => (false, false),
        "light-rtl-coarse" => (false, true),
        "dark-ltr-fine" => (true, false),
        "dark-rtl-coarse" => (true, true),
        _ => return Err("unknown action palette profile".into()),
    };
    let ui = ActionPaletteWindow::new()?;
    ui.set_frameless(cfg!(all(
        target_os = "linux",
        feature = "wayland",
        not(feature = "x11")
    )));
    ui.window().set_size(LogicalSize::new(740., 394.));
    ui.set_coarse(coarse);
    ui.set_rtl(coarse);
    let output = PathBuf::from(directory);
    fs::create_dir_all(&output)?;
    let weak = ui.as_weak();
    let baseline = mode == "--baseline";
    slint::Timer::single_shot(Duration::from_millis(220), move || {
        let ui = weak.unwrap();
        let probe = Probe {
            samples: vec![],
            ui,
            output,
            dark,
            baseline,
        };
        let scale = std::env::var("SLINT_SCALE_FACTOR").map_or_else(
            |_| probe.ui.window().scale_factor(),
            |value| value.parse().expect("SLINT_SCALE_FACTOR must be a number"),
        );
        run_when_configured(probe, scale, Instant::now() + Duration::from_secs(3));
    });
    Ok(ui.run()?)
}
