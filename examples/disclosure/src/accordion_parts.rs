use crate::AccordionPartsExample;
use i_slint_core::{input::TouchPhase, lengths::LogicalPoint, platform::InternalEvent};
use slint::platform::{Key, PointerEventButton, WindowEvent};
use slint::{ComponentHandle, LogicalPosition, Rgba8Pixel, SharedPixelBuffer, Timer};
use std::fs::{self, File};
use std::io::{BufWriter, Write};
use std::path::PathBuf;
use std::time::Duration;

struct Fixture {
    app: AccordionPartsExample,
    directory: PathBuf,
    trace: BufWriter<File>,
    tab_stops: usize,
    captures: Vec<(&'static str, SharedPixelBuffer<Rgba8Pixel>)>,
}

impl Fixture {
    fn key(&self, key: Key) {
        self.app
            .window()
            .dispatch_event(WindowEvent::KeyPressed { text: key.into() });
        self.app
            .window()
            .dispatch_event(WindowEvent::KeyReleased { text: key.into() });
    }

    fn click(&self, x: f32, y: f32) {
        if self.app.get_coarse_input() {
            for phase in [TouchPhase::Started, TouchPhase::Ended] {
                self.app
                    .window()
                    .dispatch_event(WindowEvent::internal(InternalEvent::Touch {
                        id: 0,
                        position: LogicalPoint::new(x, y),
                        phase,
                        event_time: None,
                        history: Default::default(),
                    }));
            }
            return;
        }
        let position = LogicalPosition::new(x, y);
        let button = PointerEventButton::Left;
        let window = self.app.window();
        window.dispatch_event(WindowEvent::PointerMoved { position });
        window.dispatch_event(WindowEvent::PointerPressed { position, button });
        window.dispatch_event(WindowEvent::PointerReleased { position, button });
        window.dispatch_event(WindowEvent::PointerMoved {
            position: LogicalPosition::new(380., 210.),
        });
    }

    fn click_title(&self) {
        let title = self.app.get_title_position();
        self.click(title.x + 80., title.y + 14.);
    }

    fn tab_from_before(&self, stops: usize) {
        self.app.invoke_focus_before();
        for _ in 0..stops {
            self.key(Key::Tab);
        }
    }

    fn click_center_of_title(&self) {
        let title = self.app.get_title_position();
        self.click(
            title.x + self.app.get_title_width() / 2.,
            title.y + self.app.get_title_height() / 2.,
        );
    }

    fn click_body(&self, y: f32) {
        let body = self.app.get_body_position();
        self.click(body.x + 5., body.y + y);
    }

    fn record(&mut self, step: &'static str) {
        let app = &self.app;
        let header = app.get_header_position();
        let title = app.get_title_position();
        let accessory = app.get_accessory_position();
        let panel = app.get_panel_position();
        let body = app.get_body_position();
        let scale = app.window().scale_factor();
        writeln!(self.trace,
            "{step}\t{}\t{}\t{}\t{}\t{}\t{scale}\t{},{},{},{}\t{},{},{},{}\t{},{},40,20\t{},{},{},{}\t{},{},56,{}",
            app.get_expanded(), app.get_active_part(), app.get_title_focus_visible(),
            app.get_accessory_activations(), app.get_body_activations(),
            header.x, header.y, app.get_header_width(), app.get_header_height(),
            title.x, title.y, app.get_title_width(), app.get_title_height(),
            accessory.x, accessory.y,
            panel.x, panel.y, app.get_panel_width(), app.get_panel_height(),
            body.x, body.y, app.get_body_height()
        ).unwrap();
        self.trace.flush().unwrap();

        self.captures
            .push((step, app.window().take_snapshot().unwrap()));
    }

    fn save_frames(&self) {
        for (step, pixels) in &self.captures {
            let file = File::create(self.directory.join(format!("{step}.png"))).unwrap();
            let mut encoder =
                png::Encoder::new(BufWriter::new(file), pixels.width(), pixels.height());
            encoder.set_color(png::ColorType::Rgba);
            encoder.set_depth(png::BitDepth::Eight);
            encoder
                .write_header()
                .unwrap()
                .write_image_data(pixels.as_bytes())
                .unwrap();
        }
    }
}

// Delays run in the winit event loop so the compositor remains active between captures.
type Step = (u64, fn(&mut Fixture));
const STEPS: &[Step] = &[
    (500, |f| {
        f.app.invoke_focus_before();
        f.record("closed");
    }),
    (0, |f| {
        f.key(Key::Tab);
        f.record("title-focus");
    }),
    (0, |f| f.key(Key::Return)),
    (65, |f| f.record("opening")),
    (230, |f| f.record("open")),
    (0, |f| {
        f.key(Key::Tab);
        f.key(Key::Space);
        f.record("accessory-input");
    }),
    (0, |f| {
        f.key(Key::Tab);
        f.key(Key::Space);
        f.record("body-input");
    }),
    (0, |f| {
        f.app.set_growing(true);
        f.record("grow-start");
    }),
    (230, |f| f.record("grown")),
    (0, |f| {
        f.app.invoke_focus_before();
        f.key(Key::Tab);
        f.key(Key::Space);
    }),
    (65, |f| {
        f.record("closing");
        let body = f.app.get_body_position();
        f.click(body.x + 5., body.y + 5.);
        f.record("closing-hit");
        f.app.invoke_focus_before();
        f.key(Key::Tab);
        f.key(Key::Space);
    }),
    (33, |f| f.record("reopening")),
    (230, |f| f.record("reopened")),
    (0, |f| {
        f.tab_from_before(3);
        f.app.invoke_set_open(false);
    }),
    (55, |f| {
        f.record("closing-focused");
        let body = f.app.get_body_position();
        f.click(body.x + 5., body.y + f.app.get_body_height() - 2.);
        f.record("closing-outside");
        f.tab_from_before(3);
        f.record("closing-tab");
    }),
    (230, |f| {
        f.record("closed-focus");
        f.tab_from_before(3);
        f.record("closed-tab");
    }),
    (0, |f| {
        f.app.set_disabled(true);
        f.app.invoke_focus_before();
        f.key(Key::Tab);
    }),
    (180, |f| f.record("disabled-tab")),
    (0, |f| {
        f.click_title();
        let body = f.app.get_body_position();
        f.click(body.x + 5., body.y + 5.);
        f.record("disabled-click");
    }),
    (0, |f| {
        let accessory = f.app.get_accessory_position();
        f.click(accessory.x + 5., accessory.y + 5.);
        f.record("disabled-accessory");
        f.app.invoke_set_open(true);
    }),
    (230, |f| {
        let body = f.app.get_body_position();
        f.click(body.x + 5., body.y + 5.);
        f.record("disabled-open-body");
    }),
    (0, |f| {
        f.app.set_disabled(false);
        f.app.set_reduced_motion(true);
        f.app.invoke_set_open(false);
    }),
    (16, |f| f.click_title()),
    (16, |f| {
        f.record("reduced-pointer-open");
        f.click_title();
    }),
    (16, |f| {
        f.record("reduced-pointer-closed");
        f.app.invoke_set_open(true);
        f.tab_from_before(3);
        assert_eq!(f.app.get_active_part(), "body");
        f.app.invoke_set_open(false);
        // The first traversal after the host update must already skip the collapsed body.
        f.tab_from_before(3);
        f.record("reduced-host-closed");
    }),
];

fn next(mut fixture: Fixture, mut steps: std::collections::VecDeque<Step>) {
    if let Some((delay, step)) = steps.pop_front() {
        Timer::single_shot(Duration::from_millis(delay), move || {
            step(&mut fixture);
            next(fixture, steps);
        });
    } else {
        fixture.app.hide().unwrap();
        fixture.save_frames();
        slint::quit_event_loop().unwrap();
    }
}

const START_PROFILE: &[Step] = &[
    (500, |f| {
        f.tab_from_before(0);
        f.record("closed");
        f.tab_from_before(1);
        f.record("title-focus");
        f.tab_from_before(0);
        f.click_center_of_title();
    }),
    (230, |f| {
        f.record("open");
        let accessory = f.app.get_accessory_position();
        f.click(accessory.x + 5., accessory.y + 5.);
        f.record("accessory-pointer");
        f.tab_from_before(f.tab_stops);
        f.record("body-focus");
        f.app.invoke_set_open(false);
    }),
];

const INTERRUPTED: &[Step] = &[
    (55, |f| {
        f.record("closing-focused");
        f.click_body(5.);
        f.record("exposed-pointer");
        f.click_body(f.app.get_body_height() - 2.);
        f.record("clipped-pointer");
        if f.app.get_accessory_disabled() {
            let accessory = f.app.get_accessory_position();
            f.click(accessory.x + 5., accessory.y + 5.);
            f.record("disabled-accessory-closing");
        }
        f.tab_from_before(f.tab_stops);
        f.record("closing-tab");
        f.app.invoke_set_open(true);
    }),
    (33, |f| f.record("reversing")),
    (230, |f| {
        f.record("reopened");
        f.app.invoke_set_open(false);
    }),
    (116, |f| f.record("late-collapse")),
    (230, |f| {
        f.record("closed-focus");
        f.tab_from_before(f.tab_stops);
        f.record("closed-tab");
    }),
];

const REDUCED: &[Step] = &[
    (0, |f| f.record("reduced-close")),
    (32, |f| {
        f.record("reduced-focus-settled");
        f.click_body(5.);
        f.record("reduced-clipped-pointer");
        f.tab_from_before(f.tab_stops);
        f.record("closed-tab");
        f.app.invoke_set_open(true);
        f.record("reopened");
        f.click_center_of_title();
        f.record("pointer-closed");
    }),
    // Keep the window available for Slint's first frame report after the last sample.
    (500, |_| {}),
];

// Keep the compiled consumer layout covered when direction or the wrapped title changes.
const RTL_LAYOUT: &[Step] = &[
    (0, |f| {
        f.tab_from_before(1);
        assert_eq!(f.app.get_active_part(), "title");
        f.app.set_title_text(
            "A long title with words that wrap across several lines in a narrow disclosure".into(),
        );
        f.app.set_subject_width(230.);
        f.app.set_header_padding(6.);
    }),
    (40, |f| {
        let header = f.app.get_header_position();
        let title = f.app.get_title_position();
        let accessory = f.app.get_accessory_position();
        assert_eq!(f.app.get_active_part(), "title");
        assert!(f.app.get_title_height() > 32., "title wraps after resize");
        assert_eq!(accessory.x, header.x + 6.);
        assert_eq!(title.x, accessory.x + 44.);
        assert_eq!(
            title.x + f.app.get_title_width(),
            header.x + f.app.get_header_width() - 6.
        );
        f.app.set_rtl(false);
    }),
    (40, |f| {
        let header = f.app.get_header_position();
        let title = f.app.get_title_position();
        let accessory = f.app.get_accessory_position();
        assert_eq!(f.app.get_active_part(), "title");
        assert_eq!(title.x, header.x + 6.);
        assert_eq!(accessory.x, title.x + f.app.get_title_width() + 4.);
        assert!(
            f.app.get_title_height() > 32.,
            "title remains wrapped in LTR"
        );
        f.key(Key::Tab);
        assert_eq!(f.app.get_active_part(), "accessory");
    }),
];

pub fn run(directory: PathBuf) -> Result<(), slint::PlatformError> {
    launch(AccordionPartsExample::new()?, directory, STEPS)
}

pub fn run_profile(
    control: &str,
    profile: &str,
    directory: PathBuf,
) -> Result<(), slint::PlatformError> {
    assert!(
        matches!(control, "accordion" | "disclosure"),
        "unknown control"
    );
    assert!(
        matches!(
            profile,
            "coarse" | "dark-rtl" | "disabled-accessory" | "reduced-motion"
        ),
        "unknown profile"
    );
    let app = AccordionPartsExample::new()?;
    app.set_standalone(control == "disclosure");
    app.set_coarse_input(profile == "coarse");
    app.set_dark(profile == "dark-rtl");
    app.set_rtl(profile == "dark-rtl");
    app.set_accessory_disabled(profile == "disabled-accessory");
    app.set_reduced_motion(profile == "reduced-motion");
    fs::create_dir_all(&directory).unwrap();
    fs::write(
        directory.join("profile.tsv"),
        format!(
            "{control}\t{profile}\t{}\t{}\t{}\t{}\t{}\t{}\n",
            app.get_coarse_input(),
            app.get_dark(),
            app.get_rtl(),
            app.get_reduced_motion(),
            app.get_accessory_disabled(),
            if app.get_coarse_input() {
                "slint-touch"
            } else {
                "slint-pointer"
            }
        ),
    )
    .unwrap();
    let end = if app.get_reduced_motion() {
        REDUCED
    } else {
        INTERRUPTED
    };
    let layout = if app.get_rtl() { RTL_LAYOUT } else { &[] };
    let steps = [START_PROFILE, end, layout].concat();
    launch(app, directory, &steps)
}

fn launch(
    app: AccordionPartsExample,
    directory: PathBuf,
    steps: &[Step],
) -> Result<(), slint::PlatformError> {
    fs::create_dir_all(&directory).unwrap();
    let trace = BufWriter::new(File::create(directory.join("trace.tsv")).unwrap());
    app.show()?;
    let tab_stops = if app.get_accessory_disabled() { 2 } else { 3 };
    next(
        Fixture {
            app,
            directory,
            trace,
            tab_stops,
            captures: Vec::new(),
        },
        steps.iter().copied().collect(),
    );
    slint::run_event_loop()
}
