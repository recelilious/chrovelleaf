use i_slint_backend_testing::{init_no_event_loop, mock_elapsed_time, ElementHandle};
use slint::ComponentHandle;
use std::time::Duration;

use crate::SelectionSample;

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
        view.set_live_checked(initial);
        tick(0);
        check("handoff", frames[2], 0.10);
        let half = (reverse / 2.0).round() as u64;
        tick(half);
        check("midpoint", frames[3], 0.15);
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
