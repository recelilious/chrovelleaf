use crate::AccordionPartsExample;
use i_slint_backend_testing::{AccessibleRole, ElementHandle};
use slint::platform::{Key, PointerEventButton, WindowEvent, WindowEventDispatchResult};
use slint::{ComponentHandle, LogicalPosition, Timer};
use std::fs::{self, File};
use std::io::{BufWriter, Write};
use std::path::PathBuf;
use std::time::Duration;

struct Fixture {
    app: AccordionPartsExample,
    trace: BufWriter<File>,
}

const POINTER_CASES: &[&str] = &[
    "exposed",
    "padding",
    "outside",
    "neighbor",
    "disabled",
    "disabled-open",
];

impl Fixture {
    fn key(&self, key: impl Into<slint::SharedString>) {
        let text = key.into();
        let window = self.app.window();
        window.dispatch_event(WindowEvent::KeyPressed { text: text.clone() });
        window.dispatch_event(WindowEvent::KeyReleased { text });
    }

    fn tab_from_before_to_body(&self) {
        self.app.invoke_focus_before();
        self.key(Key::Tab);
        self.key(Key::Tab);
    }

    fn record(&mut self, name: &str, phase: &str, input: &str, point: Option<LogicalPosition>) {
        let app = &self.app;
        let panel = app.get_panel_position();
        let body = app.get_body_position();
        let body_accessible = ElementHandle::find_by_accessible_label(app, "Body action")
            .any(|node| node.accessible_role() == Some(AccessibleRole::Button));
        let point = point.map_or_else(|| "-".into(), |p| format!("{},{}", p.x, p.y));
        writeln!(
            self.trace,
            "{name}\t{phase}\t{}\t{input}\t{}\t{}\t{},{},{},{}\t{},{},56,{}\t{point}\t{}\t{}",
            app.get_active_part(),
            app.get_accessory_activations(),
            app.get_body_activations(),
            panel.x,
            panel.y,
            app.get_panel_width(),
            app.get_panel_height(),
            body.x,
            body.y,
            app.get_body_height(),
            body_accessible,
            app.get_neighbor_text(),
        )
        .unwrap();
        self.trace.flush().unwrap();
    }

    fn pointer(&self, event: WindowEvent) -> &'static str {
        match self.app.window().dispatch_event_with_result(event).unwrap() {
            WindowEventDispatchResult::Accepted => "accepted",
            WindowEventDispatchResult::Rejected => "rejected",
            _ => unreachable!("unknown result from pinned Slint"),
        }
    }
}

fn after(ms: u64, step: impl FnOnce() + 'static) {
    Timer::single_shot(Duration::from_millis(ms), step);
}

fn next_pointer_case(mut fixture: Fixture, index: usize) {
    let Some(&name) = POINTER_CASES.get(index) else {
        return reverse_and_reduce(fixture);
    };
    fixture.app.invoke_set_open(true);
    after(215, move || {
        if name == "disabled-open" {
            fixture.app.invoke_focus_before();
            fixture.key(Key::Tab);
        } else {
            fixture.tab_from_before_to_body();
        }
        let body = fixture.app.get_body_position();
        let panel = fixture.app.get_panel_position();
        let accessory = fixture.app.get_accessory_position();
        let point = match name {
            "exposed" => LogicalPosition::new(body.x + 5., body.y + 5.),
            "padding" => LogicalPosition::new(panel.x + 80., panel.y + 11.),
            "disabled" | "disabled-open" => {
                LogicalPosition::new(accessory.x + 5., accessory.y + 5.)
            }
            _ => LogicalPosition::new(body.x + 5., body.y + 38.),
        };
        if name == "neighbor" {
            fixture.app.set_neighbor_x(point.x - 2.);
            fixture.app.set_neighbor_y(point.y - 2.);
            fixture.app.set_neighbor_visible(true);
        }
        if name != "disabled-open" {
            fixture.app.invoke_set_open(false);
        }
        after(52, move || {
            fixture.record(name, "before", "-", Some(point));
            fixture.pointer(WindowEvent::PointerMoved { position: point });
            let button = PointerEventButton::Left;
            let down = fixture.pointer(WindowEvent::PointerPressed {
                position: point,
                button,
            });
            fixture.record(name, "down", down, Some(point));
            let up = fixture.pointer(WindowEvent::PointerReleased {
                position: point,
                button,
            });
            fixture.record(name, "up", up, Some(point));
            if name == "neighbor" {
                fixture.key("x");
            }
            fixture.record(name, "afterKey", "-", Some(point));
            fixture.app.set_neighbor_visible(false);
            // Settle the current closing lifecycle before opening for the next independent probe.
            after(190, move || next_pointer_case(fixture, index + 1));
        });
    });
}

fn reverse_and_reduce(mut fixture: Fixture) {
    fixture.app.invoke_set_open(true);
    after(215, move || {
        fixture.tab_from_before_to_body();
        fixture.app.invoke_set_open(false);
        after(52, move || {
            fixture.record("reversal", "closing", "-", None);
            fixture.app.invoke_set_open(true);
            after(37, move || {
                fixture.record("reversal", "reversing", "-", None);
                after(190, move || {
                    fixture.record("reversal", "open", "-", None);
                    fixture.app.set_growing(true);
                    fixture.record("reversal", "grown", "-", None);
                    fixture.app.set_reduced_motion(true);
                    fixture.record("reduced", "before", "-", None);
                    fixture.app.invoke_set_open(false);
                    fixture.record("reduced", "immediate", "-", None);
                    after(37, move || {
                        fixture.record("reduced", "stable", "-", None);
                        fixture.tab_from_before_to_body();
                        fixture.record("reduced", "tab", "-", None);
                        fixture.app.hide().unwrap();
                        slint::quit_event_loop().unwrap();
                    });
                });
            });
        });
    });
}

pub fn run(control: &str, mode: &str, directory: PathBuf) -> Result<(), slint::PlatformError> {
    assert!(matches!(control, "accordion" | "disclosure"));
    assert!(matches!(mode, "stock" | "policy"));
    fs::create_dir_all(&directory).unwrap();
    let mut trace = BufWriter::new(File::create(directory.join("focus.tsv")).unwrap());
    writeln!(trace, "{control}\t{mode}").unwrap();
    let app = AccordionPartsExample::new()?;
    app.set_standalone(control == "disclosure");
    app.set_accessory_disabled(true);
    if mode == "policy" {
        #[cfg(feature = "focus-policy")]
        app.window()
            .set_clear_focus_on_unhandled_primary_press(true);
        #[cfg(not(feature = "focus-policy"))]
        panic!("the focus policy requires the pinned Slint host adapter");
    }
    app.show()?;
    after(460, move || next_pointer_case(Fixture { app, trace }, 0));
    slint::run_event_loop()
}
