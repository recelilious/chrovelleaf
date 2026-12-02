use std::{fs, path::Path, time::Duration};

use slint::{
    platform::{Key, PointerEventButton, WindowEvent},
    Color, ComponentHandle, Image, LogicalPosition, PlatformError, Rgba8Pixel, SharedPixelBuffer,
};

use crate::{
    ButtonFillStyle, ButtonProbe, ButtonVariant, ButtonWindow, ChrovelleafTheme, StaticColor,
};

#[cfg(test)]
#[path = "button_tests.rs"]
mod tests;

fn circle_icon() -> Image {
    let mut buffer = SharedPixelBuffer::<Rgba8Pixel>::new(16, 16);
    for (index, pixel) in buffer.make_mut_slice().iter_mut().enumerate() {
        let x = (index % 16) as f32 - 7.5;
        let y = (index / 16) as f32 - 7.5;
        if x * x + y * y <= 36.0 {
            *pixel = Rgba8Pixel {
                r: 0,
                g: 0,
                b: 0,
                a: 255,
            };
        }
    }
    Image::from_rgba8(buffer)
}

pub fn show() -> Result<(), PlatformError> {
    let window = ButtonWindow::new()?;
    window.set_example_icon(circle_icon());
    window
        .global::<ChrovelleafTheme>()
        .set_font_family("Arial".into());
    window.run()
}

pub fn show_uia_probe() -> Result<(), PlatformError> {
    let window = ButtonProbe::new()?;
    window.set_frameless(std::env::args().any(|arg| arg == "--frameless"));
    window.set_example_icon(circle_icon());
    match std::env::args().nth(2).as_deref() {
        Some("--pending") => window.set_pending(true),
        Some("--disabled") => window.set_subject_enabled(false),
        _ => {}
    }
    window.run()
}

struct Frame {
    window: ButtonProbe,
    output: Option<String>,
}

impl Frame {
    fn center(&self) -> LogicalPosition {
        LogicalPosition::new(
            self.window.get_subject_x() + self.window.get_subject_width() / 2.0,
            self.window.get_subject_y() + self.window.get_subject_height() / 2.0,
        )
    }

    fn send(&self, event: WindowEvent) {
        slint::platform::update_timers_and_animations();
        self.window.window().dispatch_event(event);
    }

    fn move_to(&self, position: LogicalPosition) {
        self.send(WindowEvent::PointerMoved { position });
    }

    fn down(&self) {
        self.send(WindowEvent::PointerPressed {
            position: self.center(),
            button: PointerEventButton::Left,
        });
    }

    fn up(&self, position: LogicalPosition) {
        self.send(WindowEvent::PointerReleased {
            position,
            button: PointerEventButton::Left,
        });
    }

    fn key_down(&self, key: Key) {
        self.send(WindowEvent::KeyPressed { text: key.into() });
    }

    fn key_up(&self, key: Key) {
        self.send(WindowEvent::KeyReleased { text: key.into() });
    }

    fn key(&self, key: Key) {
        self.key_down(key);
        self.key_up(key);
    }

    fn state(&self, step: &str, capture: bool) {
        let focus = if self.window.get_subject_focus_visible() {
            "subject"
        } else if self.window.get_before_focus_visible() {
            "before"
        } else if self.window.get_after_focus_visible() {
            "after"
        } else {
            "none"
        };
        print!(
            "{{\"step\":\"{step}\",\"focus\":\"{focus}\",\"hovered\":{},\"pressed\":{},\"activations\":{},\"pressedAtActivation\":{},\"width\":{},\"height\":{}",
            self.window.get_subject_hovered(), self.window.get_subject_pressed(),
            self.window.get_activations(), self.window.get_pressed_at_activation(),
            self.window.get_subject_width(), self.window.get_subject_height(),
        );
        if capture {
            let window = self.window.window();
            let image = window
                .take_snapshot()
                .expect("render verification snapshot");
            let scale = window.scale_factor();
            let pixel = |x: f32, y: f32| {
                let index = (y * scale).round() as usize * image.width() as usize
                    + (x * scale).round() as usize;
                let p = image.as_slice()[index];
                [p.r, p.g, p.b]
            };
            let x = self.window.get_subject_x();
            let y = self.window.get_subject_y();
            let center = self.center();
            let body = pixel(x + 10.0, center.y);
            let trailing = pixel(x + self.window.get_subject_width() - 10.0, center.y);
            let stroke = pixel(x + 1.0, center.y);
            let ring = pixel(center.x, y - 3.0);
            let first = (0..(self.window.get_subject_width() / 2.0) as u32)
                .find(|offset| pixel(x + *offset as f32, center.y) != [255; 3]);
            let inset = first.map_or_else(|| "null".into(), |value| value.to_string());
            print!(
                ",\"body\":{body:?},\"trailing\":{trailing:?},\"stroke\":{stroke:?},\"ring\":{ring:?},\"inset\":{inset},\"scaleFactor\":{scale}"
            );
            if let Some(output) = &self.output {
                let mut ppm =
                    format!("P6\n{} {}\n255\n", image.width(), image.height()).into_bytes();
                for pixel in image.as_slice() {
                    ppm.extend([pixel.r, pixel.g, pixel.b]);
                }
                fs::write(Path::new(output).join(format!("{step}.ppm")), ppm)
                    .expect("save snapshot");
            }
        }
        println!("}}");
    }
}

const OUTSIDE: LogicalPosition = LogicalPosition { x: 480.0, y: 110.0 };
type Step = (u64, fn(&Frame));

const STEPS: &[Step] = &[
    // Let the compositor deliver its initial resize and pointer-enter events before input.
    (600, |f| {
        f.move_to(OUTSIDE);
        f.state("idle", true);
        assert!(
            f.window.get_wrapped_height() > 32.0,
            "a constrained label should wrap"
        );
        assert_eq!(f.window.get_icon_width(), 32.0);
        f.move_to(f.center());
    }),
    (180, |f| {
        f.state("hover", true);
        f.down();
    }),
    (180, |f| {
        f.state("mouse-down", true);
        f.up(f.center());
    }),
    (180, |f| {
        f.state("mouse-up-inside", true);
        f.down();
    }),
    (50, |f| {
        f.state("interrupt-down-at-50ms", true);
        f.up(f.center());
        f.state("interrupt-up", true);
    }),
    (80, |f| {
        f.state("interrupt-settled", true);
        f.down();
        f.state("drag-down", false);
    }),
    (20, |f| {
        f.move_to(OUTSIDE);
        f.state("drag-exit", false);
        f.up(OUTSIDE);
        f.state("drag-up-outside", false);
    }),
    (20, |f| {
        f.key_down(Key::Shift);
        f.key(Key::Tab);
        f.key_up(Key::Shift);
        f.state("shift-tab-before", false);
        f.key(Key::Tab);
    }),
    (180, |f| {
        f.state("tab-focus", true);
        f.key_down(Key::Space);
        f.state("space-down", false);
        f.send(WindowEvent::KeyPressRepeated {
            text: Key::Space.into(),
        });
        f.state("space-repeat", false);
        f.key_up(Key::Space);
        f.state("space-up", false);
        f.key_down(Key::Return);
        f.state("enter-down", false);
        f.key_up(Key::Return);
        f.state("enter-up", false);
        f.key(Key::Tab);
        f.state("tab-after", false);
        f.move_to(f.center());
        f.down();
        f.state("disable-down", false);
        f.window.set_subject_enabled(false);
    }),
    (180, |f| {
        f.state("disable-while-pressed", true);
        f.up(f.center());
        f.state("disable-up", true);
        f.window.set_subject_enabled(true);
        f.move_to(OUTSIDE);
    }),
    (180, |f| {
        f.window.set_pending(true);
        f.move_to(f.center());
        f.down();
        f.up(f.center());
        f.move_to(OUTSIDE);
    }),
    (250, |f| {
        f.state("pending-early", true);
        f.window.set_pending(false);
    }),
    (800, |f| {
        f.state("pending-canceled", true);
        f.window.set_pending(true);
    }),
    (1200, |f| {
        f.state("pending-visible", true);
        f.window.set_pending(false);
    }),
    (180, |f| {
        f.state("pending-cleared", true);
        f.move_to(f.center());
    }),
    (180, |f| {
        f.window.set_reduced_motion(true);
        f.down();
    }),
    (16, |f| {
        f.state("reduced-motion-down", true);
        f.up(f.center());
    }),
    (16, |f| {
        f.state("reduced-motion-up", true);
    }),
];

fn next(frame: Frame, steps: &'static [Step]) {
    if let Some(((delay, action), remaining)) = steps.split_first() {
        slint::Timer::single_shot(Duration::from_millis(*delay), move || {
            action(&frame);
            next(frame, remaining);
        });
    } else {
        slint::quit_event_loop().expect("stop the verification window");
    }
}

pub fn trace() -> Result<(), PlatformError> {
    let window = ButtonProbe::new()?;
    window.set_example_icon(circle_icon());
    window
        .global::<ChrovelleafTheme>()
        .set_font_family("Arial".into());
    window.show()?;
    let output = std::env::args().nth(2);
    if let Some(output) = &output {
        fs::create_dir_all(output).expect("create capture directory");
    }
    next(Frame { window, output }, STEPS);
    slint::run_event_loop()
}

pub fn matrix() -> Result<(), PlatformError> {
    let window = ButtonProbe::new()?;
    window
        .global::<ChrovelleafTheme>()
        .set_font_family("Arial".into());
    window.set_reduced_motion(true);
    window.show()?;
    slint::Timer::single_shot(Duration::from_millis(200), move || {
        let frame = Frame {
            window,
            output: None,
        };
        let variants = [
            ("primary", ButtonVariant::Primary),
            ("secondary", ButtonVariant::Secondary),
            ("accent", ButtonVariant::Accent),
            ("negative", ButtonVariant::Negative),
            ("premium", ButtonVariant::Premium),
            ("genai", ButtonVariant::Genai),
        ];
        let fills = [
            ("fill", ButtonFillStyle::Fill),
            ("outline", ButtonFillStyle::Outline),
        ];
        let overlays = [
            ("none", StaticColor::None, None),
            ("white", StaticColor::White, Some([0, 0, 0])),
            ("black", StaticColor::Black, Some([255, 255, 255])),
            ("auto-white", StaticColor::Auto, Some([30, 50, 80])),
            ("auto-black", StaticColor::Auto, Some([245, 220, 170])),
        ];
        for theme in ["light", "dark", "forced"] {
            frame.window.set_dark(theme == "dark");
            frame.window.set_forced_colors(theme == "forced");
            for (context, overlay, custom_backdrop) in overlays {
                let [r, g, b] =
                    custom_backdrop.unwrap_or(if theme == "dark" { [17; 3] } else { [255; 3] });
                frame.window.set_backdrop(Color::from_rgb_u8(r, g, b));
                frame.window.set_static_color(overlay);
                for (variant, value) in variants {
                    frame.window.set_variant(value);
                    for (fill, fill_style) in fills {
                        frame.window.set_fill_style(fill_style);
                        frame.move_to(OUTSIDE);
                        frame.window.set_subject_enabled(true);
                        let prefix = format!("{theme}/{context}/{variant}/{fill}");
                        frame.state(&format!("{prefix}/idle"), true);
                        frame.move_to(frame.center());
                        frame.state(&format!("{prefix}/hover"), true);
                        frame.window.set_subject_enabled(false);
                        frame.state(&format!("{prefix}/disabled"), true);
                    }
                }
            }
        }
        slint::quit_event_loop().expect("close appearance matrix");
    });
    slint::run_event_loop()
}
