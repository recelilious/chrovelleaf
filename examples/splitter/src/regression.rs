// SPDX-License-Identifier: Apache-2.0
use super::{apply_forced_colors, SplitterExample};
use i_slint_backend_testing::{
    mock_elapsed_time, AccessibleRole, ElementHandle, Orientation, TestingBackend,
    TestingBackendOptions,
};
use slint::platform::{Key, PointerEventButton, WindowEvent};
use slint::{ComponentHandle, LogicalPosition};
use std::{cell::RefCell, rc::Rc, time::Duration};

type Events = Rc<RefCell<Vec<(&'static str, f32)>>>;

struct Fixture {
    app: SplitterExample,
    events: Events,
}

impl Fixture {
    fn new() -> Self {
        let app = SplitterExample::new().unwrap();
        apply_forced_colors(&app);
        app.show().unwrap();
        let events = Events::default();
        let capture = |label| {
            let events = events.clone();
            move |size| events.borrow_mut().push((label, size))
        };
        app.on_pane_moved(capture("move"));
        app.on_pane_committed(capture("commit"));
        app.on_footer_moved(capture("footer move"));
        app.on_footer_committed(capture("footer commit"));
        let fixture = Self { app, events };
        fixture.send(WindowEvent::WindowActiveChanged(true));
        fixture
    }

    fn send(&self, event: WindowEvent) {
        self.app.window().dispatch_event(event);
        mock_elapsed_time(Duration::ZERO);
    }

    fn key(&self, key: Key) {
        self.send(WindowEvent::KeyPressed { text: key.into() });
        self.send(WindowEvent::KeyReleased { text: key.into() });
    }

    fn press(&self, x: f32, y: f32) {
        self.send(WindowEvent::PointerPressed {
            position: LogicalPosition::new(x, y),
            button: PointerEventButton::Left,
        });
    }

    fn move_to(&self, x: f32, y: f32) {
        self.send(WindowEvent::PointerMoved {
            position: LogicalPosition::new(x, y),
        });
    }

    fn release(&self, x: f32, y: f32) {
        self.send(WindowEvent::PointerReleased {
            position: LogicalPosition::new(x, y),
            button: PointerEventButton::Left,
        });
    }

    fn expect(&self, expected: &[(&str, f32)]) {
        assert_eq!(&self.events.take(), expected);
    }

    fn element(&self, name: &str) -> ElementHandle {
        let elements: Vec<_> = ElementHandle::find_by_accessible_label(&self.app, name).collect();
        assert_eq!(elements.len(), 1);
        elements.into_iter().next().unwrap()
    }

    fn assert_rail(&self, color: [u8; 3]) {
        let image = self.app.window().take_snapshot().unwrap();
        let offset = (128 * image.width() + self.app.get_pane_divider_x() as u32) as usize;
        let samples: Vec<_> = image.as_slice()[offset - 2..=offset + 2]
            .iter()
            .map(|pixel| [pixel.r, pixel.g, pixel.b])
            .collect();
        assert!(
            samples.contains(&color),
            "expected {color:?} in {samples:?}"
        );
    }
}

#[test]
fn logical_drag_and_rollback() {
    i_slint_backend_testing::init_no_event_loop();
    let fixture = Fixture::new();
    for scale in [1., 1.25, 1.5] {
        fixture.send(WindowEvent::ScaleFactorChanged {
            scale_factor: scale,
        });
        fixture.app.set_pane_width(176.);
        fixture.expect(&[]);
        fixture.press(171., 135.);
        fixture.move_to(191., 135.);
        fixture.move_to(204., 135.);
        fixture.move_to(600., 135.);
        fixture.move_to(210., 135.);
        fixture.release(215., 31.);
        assert_eq!(fixture.app.get_pane_width(), 220.);
        assert_eq!(fixture.app.get_pane_divider_x(), 220.);
        fixture.expect(&[
            ("move", 196.),
            ("move", 209.),
            ("move", 320.),
            ("move", 215.),
            ("move", 220.),
            ("commit", 220.),
        ]);
        mock_elapsed_time(Duration::from_secs(1));
    }

    fixture.press(220., 135.);
    fixture.move_to(235., 135.);
    fixture.key(Key::Escape);
    fixture.move_to(245., 135.);
    fixture.release(245., 135.);
    fixture.expect(&[("move", 235.), ("move", 220.)]);

    fixture.press(220., 135.);
    fixture.move_to(246., 135.);
    assert!(fixture.app.get_pane_focused() && fixture.app.get_pane_dragging());
    fixture.send(WindowEvent::PointerExited);
    assert!(fixture.app.get_pane_focused() && !fixture.app.get_pane_dragging());
    fixture.release(246., 135.);
    fixture.expect(&[("move", 246.), ("move", 220.)]);

    fixture.press(220., 135.);
    fixture.move_to(249., 135.);
    fixture.send(WindowEvent::WindowActiveChanged(false));
    fixture.release(249., 135.);
    fixture.expect(&[("move", 249.), ("move", 220.)]);
    fixture.send(WindowEvent::WindowActiveChanged(true));

    fixture.press(220., 135.);
    fixture.move_to(242., 135.);
    fixture.app.set_splitters_enabled(false);
    mock_elapsed_time(Duration::ZERO);
    assert_eq!(fixture.app.get_pane_width(), 220.);
    fixture.release(242., 135.);
    fixture.press(220., 135.);
    fixture.move_to(245., 135.);
    fixture.release(245., 135.);
    fixture.expect(&[("move", 242.), ("move", 220.)]);
    fixture.app.set_splitters_enabled(true);

    fixture.send(WindowEvent::PointerPressed {
        position: LogicalPosition::new(220., 135.),
        button: PointerEventButton::Right,
    });
    fixture.move_to(245., 135.);
    fixture.send(WindowEvent::PointerReleased {
        position: LogicalPosition::new(245., 135.),
        button: PointerEventButton::Right,
    });
    fixture.expect(&[]);

    let y = fixture.app.get_footer_divider_y();
    fixture.press(410., y + 5.);
    fixture.move_to(410., y - 21.);
    fixture.release(410., y - 34.);
    fixture.expect(&[
        ("footer move", 130.),
        ("footer move", 143.),
        ("footer commit", 143.),
    ]);
}

#[test]
fn keyboard_accessibility_and_paint() {
    slint::platform::set_platform(Box::new(TestingBackend::new(TestingBackendOptions {
        mock_time: true,
        threading: false,
        renderer_name: Some("software".into()),
    })))
    .unwrap();
    let fixture = Fixture::new();
    let pane = fixture.element("Sidebar width");
    let footer = fixture.element("Output height");
    assert_eq!(pane.accessible_role(), Some(AccessibleRole::Slider));
    assert_eq!(pane.accessible_orientation(), Some(Orientation::Horizontal));
    assert_eq!(footer.accessible_orientation(), Some(Orientation::Vertical));
    assert_eq!(pane.size().width, 12.);
    assert_eq!(footer.size().height, 12.);
    assert_eq!(pane.accessible_value_minimum(), Some(100.));
    assert_eq!(pane.accessible_value_maximum(), Some(320.));
    assert_eq!(pane.accessible_value_step(), Some(10.));
    assert_eq!(pane.accessible_value().unwrap().as_str(), "176");
    assert_eq!(
        pane.accessible_description().unwrap().as_str(),
        "176 logical pixels wide"
    );

    fixture.assert_rail([218, 218, 218]);
    fixture.app.set_dark_mode(true);
    fixture.assert_rail([57, 57, 57]);
    fixture.app.set_dark_mode(false);
    fixture.move_to(180., 128.);
    fixture.assert_rail([59, 99, 251]);
    fixture.move_to(420., 128.);

    fixture.app.invoke_focus_toolbar();
    for _ in 0..3 {
        fixture.key(Key::Tab);
    }
    fixture.assert_rail([59, 99, 251]);
    fixture.app.set_contrast_mode(true);
    fixture.assert_rail([255, 230, 0]);
    fixture.key(Key::RightArrow);
    fixture.send(WindowEvent::KeyPressRepeated {
        text: Key::RightArrow.into(),
    });
    fixture.send(WindowEvent::KeyReleased {
        text: Key::RightArrow.into(),
    });
    fixture.key(Key::Home);
    fixture.key(Key::LeftArrow);
    fixture.key(Key::End);
    fixture.key(Key::UpArrow);
    fixture.key(Key::Return);
    fixture.expect(&[
        ("move", 186.),
        ("commit", 186.),
        ("move", 196.),
        ("commit", 196.),
        ("move", 100.),
        ("commit", 100.),
        ("move", 320.),
        ("commit", 320.),
        ("move", 176.),
        ("commit", 176.),
    ]);
    pane.invoke_accessible_increment_action();
    pane.invoke_accessible_decrement_action();
    fixture.expect(&[
        ("move", 186.),
        ("commit", 186.),
        ("move", 176.),
        ("commit", 176.),
    ]);
    fixture.key(Key::Tab);
    fixture.key(Key::UpArrow);
    fixture.key(Key::DownArrow);
    fixture.expect(&[
        ("footer move", 114.),
        ("footer commit", 114.),
        ("footer move", 104.),
        ("footer commit", 104.),
    ]);
    fixture.assert_rail([255, 255, 255]);

    fixture.app.set_pane_width(209.);
    fixture.app.set_pane_default(55.);
    fixture.expect(&[]);
    mock_elapsed_time(Duration::from_secs(1));
    fixture.press(209., 135.);
    fixture.release(209., 135.);
    fixture.expect(&[]);
    mock_elapsed_time(Duration::from_millis(60));
    fixture.press(209., 135.);
    fixture.release(209., 135.);
    fixture.expect(&[("move", 100.), ("commit", 100.)]);

    mock_elapsed_time(Duration::from_secs(1));
    fixture.press(100., 135.);
    fixture.move_to(104., 135.);
    fixture.release(104., 135.);
    mock_elapsed_time(Duration::from_millis(60));
    fixture.press(104., 135.);
    fixture.release(104., 135.);
    fixture.expect(&[("move", 104.), ("commit", 104.)]);

    fixture.app.set_splitters_enabled(false);
    fixture.assert_rail([155, 155, 155]);
    assert_eq!(pane.accessible_enabled(), Some(false));
    pane.invoke_accessible_increment_action();
    fixture.key(Key::RightArrow);
    fixture.expect(&[]);
}
