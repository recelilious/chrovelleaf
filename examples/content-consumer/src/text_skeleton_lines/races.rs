use super::{frame, TextSkeletonLinesWindow};
use slint::{
    platform::{
        software_renderer::{MinimalSoftwareWindow, RepaintBufferType},
        update_timers_and_animations, Platform, WindowAdapter,
    },
    ComponentHandle, LogicalSize, PlatformError,
};
use std::{cell::Cell, rc::Rc, time::Duration};

struct Offscreen {
    now: Rc<Cell<Duration>>,
}

impl Platform for Offscreen {
    fn create_window_adapter(&self) -> Result<Rc<dyn WindowAdapter>, PlatformError> {
        Ok(MinimalSoftwareWindow::new(RepaintBufferType::NewBuffer))
    }

    fn duration_since_start(&self) -> Duration {
        self.now.get()
    }
}

fn advance_measurement(now: &Cell<Duration>) {
    now.set(now.get() + Duration::from_millis(3));
    update_timers_and_animations();
}

fn assert_reflow(initial_width: f32, width: f32, line_height: f32, expected_tops: &[u32]) {
    let now = Rc::new(Cell::new(Duration::ZERO));
    slint::platform::set_platform(Box::new(Offscreen { now: now.clone() })).unwrap();
    let window = TextSkeletonLinesWindow::new().unwrap();
    window.set_copy("Bright red leaves drift past the garden gate.".into());
    window.set_sample_width(initial_width);
    window.set_line_height(28.0);
    window.set_loading(false);
    window.window().set_size(LogicalSize::new(330.0, 240.0));
    window.show().unwrap();
    frame(&window);

    window.set_loading(true);
    frame(&window);
    advance_measurement(&now);
    // The measurement timer ran, but no frame has created its per-line delegates yet.
    window.set_sample_width(width);
    window.set_line_height(line_height);
    frame(&window);
    advance_measurement(&now);
    let pixels = frame(&window);

    assert_eq!(window.get_measured_width(), width);
    assert_eq!(window.get_measured_height(), line_height * 3.0);
    let mut tops = Vec::new();
    let mut in_fill = false;
    for y in 20..pixels.height() {
        let pixel = pixels.as_slice()[(y * pixels.width() + 40) as usize];
        let fill = [pixel.r, pixel.g, pixel.b, pixel.a] == [233, 233, 233, 255];
        if fill && !in_fill {
            tops.push(y - 20);
        }
        in_fill = fill;
    }
    assert_eq!(tops, expected_tops);
}

#[test]
fn pending_wide_layout_is_replaced_after_resize() {
    assert_reflow(222.0, 158.0, 28.0, &[3, 31, 59]);
}

#[test]
fn pending_layout_is_replaced_after_line_height_changes() {
    assert_reflow(158.0, 158.0, 34.0, &[6, 40, 74]);
}
