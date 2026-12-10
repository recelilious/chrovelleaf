use i_slint_backend_testing::{init_no_event_loop, mock_elapsed_time, ElementHandle};
use slint::platform::{PointerEventButton, WindowEvent};
use slint::{ComponentHandle, LogicalPosition};
use std::time::Duration;

use crate::{palette, ChrovelleafTheme, SelectionSample};

const REFERENCE: &str = include_str!("../../../reference/selection-motion.tsv");

#[test]
fn switch_reverses_from_the_displayed_frame_on_the_shortened_timeline() {
    init_no_event_loop();
    let tick = |ms| mock_elapsed_time(Duration::from_millis(ms));
    for row in REFERENCE.lines().skip(1) {
        let fields: Vec<_> = row.split('\t').collect();
        let direction = fields[0];
        let initial: bool = fields[1].parse().unwrap();
        let interrupt: u64 = fields[2].parse().unwrap();
        let reverse: f32 = fields[3].parse().unwrap();
        let numbers: Vec<f32> = fields[4..]
            .iter()
            .map(|field| field.parse().unwrap())
            .collect();
        assert_eq!(numbers.len(), 10);
        let frames: Vec<_> = numbers
            .chunks_exact(2)
            .map(|pair| (pair[0], pair[1]))
            .collect();

        let view = SelectionSample::new().unwrap();
        view.set_kind("switch".into());
        view.set_live(true);
        view.set_mark_width(26.0);
        view.set_right_to_left(direction == "rtl");
        view.set_live_checked(initial);
        view.show().unwrap();
        tick(0);
        let thumb = ElementHandle::find_by_element_id(&view, "SelectionControl::switch-thumb")
            .next()
            .expect("Switch thumb");
        let track = ElementHandle::find_by_element_id(&view, "SelectionControl::face")
            .next()
            .expect("Switch track");
        let measure = || {
            let width = thumb.size().width;
            (
                thumb.absolute_position().x - track.absolute_position().x + width / 2.0,
                width,
            )
        };
        let check = |step: &str, (expected_center, expected_width): (f32, f32), tolerance: f32| {
            let (center, width) = measure();
            assert!((center - expected_center).abs() < tolerance && (width - expected_width).abs() < tolerance,
                "{direction}, initial={initial}, interrupted at {interrupt} ms, {step}: expected ({expected_center}, {expected_width}), got ({center}, {width})");
        };
        check("resting", frames[0], 0.03);
        view.set_reduced_motion(false);
        view.set_live_checked(!initial);
        tick(0);
        tick(interrupt);
        check("interrupted", frames[1], 0.10);
        view.global::<ChrovelleafTheme>()
            .set_system_preferences(palette::preferences(true, None));
        check("palette activation during travel", frames[1], 0.10);
        view.set_live_checked(initial);
        tick(0);
        check("handoff", frames[2], 0.10);
        let half = (reverse / 2.0).round() as u64;
        tick(half);
        check("midpoint", frames[3], 0.15);
        view.global::<ChrovelleafTheme>()
            .set_system_preferences(palette::preferences(false, None));
        check("palette deactivation during reversal", frames[3], 0.15);
        let before_end = (reverse * 0.75).floor() as u64;
        tick(before_end - half);
        assert!(
            (measure().0 - frames[0].0).abs() > 0.08,
            "{row}: ended too early"
        );
        tick(reverse.ceil() as u64 - before_end);
        check("settled", frames[4], 0.03);

        view.set_live_checked(!initial);
        tick(0);
        tick(75);
        view.set_reduced_motion(true);
        tick(0);
        assert!((measure().1 - if initial { 8.0 } else { 10.0 }).abs() < 0.03);
        view.set_live_checked(initial);
        tick(0);
        check("reduced motion", frames[0], 0.03);
    }
}

#[test]
fn switch_press_reverses_on_pointer_exit_and_reentry() {
    init_no_event_loop();
    let tick = |ms| mock_elapsed_time(Duration::from_millis(ms));
    for row in include_str!("../../../reference/selection-press.tsv")
        .lines()
        .skip(1)
    {
        let fields: Vec<_> = row.split('\t').collect();
        let rtl: bool = fields[0].parse().unwrap();
        let checked: bool = fields[1].parse().unwrap();
        let at: u64 = fields[2].parse().unwrap();
        let measurements: Vec<f64> = fields[3..]
            .iter()
            .map(|field| field.parse().unwrap())
            .collect();
        let [reverse, interrupted, reverse_mid, reentry, reentry_mid, endpoint, full_release_mid, resting] =
            measurements.try_into().unwrap();

        let view = SelectionSample::new().unwrap();
        view.set_live(true);
        view.set_kind("switch".into());
        view.set_mark_width(26.0);
        view.set_right_to_left(rtl);
        view.set_live_checked(checked);
        view.set_reduced_motion(false);
        view.show().unwrap();
        tick(0);
        let thumb = ElementHandle::find_by_element_id(&view, "SelectionControl::switch-thumb")
            .next()
            .expect("Switch thumb");
        let window = view.window();
        let inside = LogicalPosition::new(if rtl { 112. } else { 208. }, 48.);
        let outside = LogicalPosition::new(20., 90.);
        let move_to = |position| {
            window.dispatch_event(WindowEvent::PointerMoved { position });
            tick(0);
        };
        let assert_width = |step: &str, expected: f64| {
            let width = f64::from(thumb.size().width);
            assert!((width - expected).abs() < 0.065,
                "{step} with RTL={rtl}, checked={checked}, interrupted at {at} ms: {width:.4} vs Chromium {expected:.4}");
        };

        move_to(inside);
        window.dispatch_event(WindowEvent::PointerPressed {
            position: inside,
            button: PointerEventButton::Left,
        });
        tick(0);
        tick(at);
        assert_width("interrupted press", interrupted);
        move_to(outside);
        assert_width("handoff to release", interrupted);
        tick((reverse / 2.).round() as u64);
        assert_width("shortened release midpoint", reverse_mid);
        move_to(inside);
        assert_width("handoff to re-entry", reverse_mid);
        let midpoint = (reentry / 2.).round() as u64;
        tick(midpoint);
        assert_width("re-entry midpoint", reentry_mid);
        tick(reentry.ceil() as u64 - midpoint);
        assert_width("settled press", endpoint);
        move_to(outside);
        window.dispatch_event(WindowEvent::PointerReleased {
            position: outside,
            button: PointerEventButton::Left,
        });
        tick(0);
        assert_width("handoff to final release", endpoint);
        tick(75);
        assert_width("full release midpoint", full_release_mid);
        tick(75);
        assert_width("settled release", resting);
        assert_eq!(view.get_live_checked(), checked);

        view.set_reduced_motion(false);
        move_to(inside);
        window.dispatch_event(WindowEvent::PointerPressed {
            position: inside,
            button: PointerEventButton::Left,
        });
        tick(0);
        tick(at);
        assert_width("second interrupted press", interrupted);
        view.set_reduced_motion(true);
        tick(0);
        assert_width("runtime reduced motion while pressing", endpoint);
        move_to(outside);
        assert_width("reduced-motion exit", resting);
        move_to(inside);
        view.set_reduced_motion(false);
        move_to(outside);
        tick(75);
        assert_width("release before runtime reduced motion", full_release_mid);
        view.set_reduced_motion(true);
        tick(0);
        assert_width("runtime reduced motion while releasing", resting);
    }
}
