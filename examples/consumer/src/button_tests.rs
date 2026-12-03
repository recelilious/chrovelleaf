use i_slint_backend_testing::{
    init_no_event_loop, mock_elapsed_time, AccessibleLiveness, AccessibleRole, ElementHandle,
};

use super::*;

#[test]
fn button_motion_and_pending_semantics() {
    init_no_event_loop();
    let window = ButtonProbe::new().unwrap();
    window.set_example_icon(circle_icon());
    window.show().unwrap();
    let frame = Frame {
        window,
        output: None,
    };
    let tick = |ms| mock_elapsed_time(Duration::from_millis(ms));
    tick(0);

    let window = &frame.window;
    let mut matches = ElementHandle::find_by_accessible_label(window, "Reference button");
    let button = matches
        .next()
        .expect("button role and default accessible name");
    assert_eq!(button.accessible_role(), Some(AccessibleRole::Button));
    assert!(matches.next().is_none());
    let icon = ElementHandle::find_by_accessible_label(window, "Example icon")
        .find(|element| element.accessible_role() == Some(AccessibleRole::Button))
        .expect("icon-only button has the host-supplied name");
    assert_eq!(icon.size().width, 32.0);
    assert_eq!(icon.size().height, 32.0);
    assert_eq!(button.accessible_enabled(), Some(true));
    button.invoke_accessible_default_action();
    assert_eq!(window.get_activations(), 1);

    use crate::ControlSize;
    window.set_label("Go".into());
    for (size, fine, coarse) in [
        (ControlSize::S, 24.0, 30.0),
        (ControlSize::M, 32.0, 40.0),
        (ControlSize::L, 40.0, 50.0),
        (ControlSize::Xl, 48.0, 60.0),
    ] {
        window.set_control_size(size);
        window.set_coarse_input(false);
        assert_eq!(window.get_subject_height(), fine);
        window.set_coarse_input(true);
        assert_eq!(window.get_subject_height(), coarse);
    }
    window.set_label("Reference button".into());
    window.set_control_size(ControlSize::M);
    window.set_coarse_input(false);

    let face = ElementHandle::find_by_element_id(window, "Button::face")
        .find(|element| (element.absolute_position().x - window.get_subject_x()).abs() < 0.1)
        .expect("find the subject's face to measure visual motion");
    let full_width = face.size().width;
    let width_at = |reference_width: f32| {
        let expected = full_width * reference_width / 147.125;
        assert!(
            (face.size().width - expected).abs() < 0.06,
            "face width {}, expected {expected}",
            face.size().width
        );
    };
    assert_eq!(face.size().height, 32.0);
    frame.move_to(frame.center());
    frame.down();
    tick(0);
    width_at(147.125);
    tick(37);
    width_at(147.007);
    tick(38);
    width_at(144.900);
    tick(75);
    width_at(141.360);
    frame.up(frame.center());
    tick(0);
    tick(150);
    width_at(147.125);

    frame.down();
    tick(0);
    tick(50);
    width_at(146.680);
    let interrupted = face.size().width;
    frame.up(frame.center());
    tick(0);
    assert!((face.size().width - interrupted).abs() < 0.001);
    tick(35);
    assert!(face.size().width > interrupted && face.size().width < full_width);
    tick(8);
    assert_eq!(face.size().width, full_width);

    frame.key_down(Key::Shift);
    frame.key(Key::Tab);
    frame.key_up(Key::Shift);
    frame.key(Key::Tab);
    assert!(window.get_subject_focus_visible());

    let progress = || {
        ElementHandle::find_by_accessible_label(window, "pending")
            .find(|element| element.accessible_role() == Some(AccessibleRole::ProgressIndicator))
    };
    assert_eq!(
        button.accessible_live_region(),
        Some(AccessibleLiveness::Off)
    );
    window.set_pending(true);
    tick(0);
    assert_eq!(
        button.accessible_live_region(),
        Some(AccessibleLiveness::Assertive)
    );
    assert_eq!(button.accessible_enabled(), Some(false));
    button.invoke_accessible_default_action();
    frame.key(Key::Space);
    assert_eq!(window.get_activations(), 3);
    tick(500);
    assert!(progress().is_none());
    window.set_pending(false);
    tick(0);
    assert_eq!(
        button.accessible_live_region(),
        Some(AccessibleLiveness::Polite)
    );
    tick(600);
    assert!(progress().is_none());
    window.set_pending(true);
    tick(0);
    assert_eq!(
        button.accessible_live_region(),
        Some(AccessibleLiveness::Assertive)
    );
    tick(999);
    assert!(progress().is_none());
    tick(1);
    let spinner = progress().expect("named progress at 1000 ms");
    assert_eq!(spinner.size().width, 18.0);
    assert_eq!(
        spinner.accessible_live_region(),
        Some(AccessibleLiveness::Off)
    );
    assert_eq!(face.size().width, full_width);
    assert!(window.get_subject_focus_visible());
    window.set_pending(false);
    tick(0);
    assert!(progress().is_none());
    assert_eq!(button.accessible_enabled(), Some(true));
    assert_eq!(
        button.accessible_live_region(),
        Some(AccessibleLiveness::Polite)
    );
    frame.key(Key::Tab);
    tick(0);
    assert_eq!(
        button.accessible_live_region(),
        Some(AccessibleLiveness::Off)
    );
    window.set_pending(true);
    tick(0);
    window.set_pending(false);
    tick(0);
    assert_eq!(
        button.accessible_live_region(),
        Some(AccessibleLiveness::Off)
    );
}

#[test]
fn button_announces_pending_edges_without_announcing_label_edits_as_live_updates() {
    init_no_event_loop();
    let window = ButtonProbe::new().unwrap();
    window.show().unwrap();
    let frame = Frame {
        window,
        output: None,
    };
    let tick = |ms| mock_elapsed_time(Duration::from_millis(ms));
    let window = &frame.window;
    frame.key(Key::Tab);
    frame.key(Key::Tab);
    assert!(window.get_subject_focus_visible());
    let button = ElementHandle::find_by_accessible_label(window, "Reference button")
        .next()
        .unwrap();
    let expect_live = |mode| assert_eq!(button.accessible_live_region(), Some(mode));

    window.set_pending(true);
    tick(0);
    expect_live(AccessibleLiveness::Assertive);
    tick(80);
    window.set_pending(false);
    tick(0);
    expect_live(AccessibleLiveness::Polite);
    tick(45);
    expect_live(AccessibleLiveness::Polite);
    tick(75);
    expect_live(AccessibleLiveness::Off);
    window.set_label("New idle label".into());
    tick(0);
    expect_live(AccessibleLiveness::Off);

    window.set_pending(true);
    tick(0);
    expect_live(AccessibleLiveness::Assertive);
    tick(20);
    window.set_pending(false);
    tick(0);
    expect_live(AccessibleLiveness::Polite);
    window.set_label("Edited before expiry".into());
    expect_live(AccessibleLiveness::Off);
    tick(0);
    window.set_label("New idle label".into());
    tick(0);
    expect_live(AccessibleLiveness::Off);

    window.set_pending(true);
    tick(0);
    expect_live(AccessibleLiveness::Assertive);
    window.set_subject_enabled(false);
    expect_live(AccessibleLiveness::Off);
    tick(0);
    window.set_pending(false);
    tick(0);
    window.set_subject_enabled(true);
    tick(120);
    expect_live(AccessibleLiveness::Off);

    for _ in 0..5 {
        if window.get_subject_focus_visible() {
            break;
        }
        frame.key(Key::Tab);
    }
    assert!(window.get_subject_focus_visible());
    window.set_pending(true);
    tick(0);
    expect_live(AccessibleLiveness::Assertive);
    drop(button);
    drop(frame);
    tick(120);
}
