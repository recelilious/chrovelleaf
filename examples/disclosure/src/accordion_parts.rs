use crate::AccordionPartsExample;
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

fn next(mut fixture: Fixture, steps: &'static [Step]) {
    if let Some((&(delay, step), remaining)) = steps.split_first() {
        Timer::single_shot(Duration::from_millis(delay), move || {
            step(&mut fixture);
            next(fixture, remaining);
        });
    } else {
        fixture.app.hide().unwrap();
        fixture.save_frames();
        slint::quit_event_loop().unwrap();
    }
}

pub fn run(directory: PathBuf) -> Result<(), slint::PlatformError> {
    fs::create_dir_all(&directory).unwrap();
    let trace = BufWriter::new(File::create(directory.join("trace.tsv")).unwrap());
    let app = AccordionPartsExample::new()?;
    app.show()?;
    next(
        Fixture {
            app,
            directory,
            trace,
            captures: Vec::new(),
        },
        STEPS,
    );
    slint::run_event_loop()
}
