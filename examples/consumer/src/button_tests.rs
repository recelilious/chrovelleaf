use i_slint_backend_testing::{
    init_no_event_loop, mock_elapsed_time, AccessibleLiveness, AccessibleRole, ElementHandle,
};

use super::*;

fn expect_button_liveness(button: &ElementHandle, expected: AccessibleLiveness) {
    let provider_liveness = if cfg!(target_os = "linux") {
        AccessibleLiveness::Off
    } else {
        expected
    };
    assert_eq!(button.accessible_live_region(), Some(provider_liveness));
}

#[test]
fn pending_arcs_keep_the_small_stroke_and_wait_a_full_interval_on_restart() {
    use crate::{ActionSize, ControlSize, PendingArcSample, PendingArcWindow};
    use i_slint_backend_testing::ElementQuery;
    use slint::{ModelRc, VecModel};

    init_no_event_loop();
    let fixture = PendingArcWindow::new().unwrap();
    fixture.set_coarse(true);
    fixture.set_stationary(true);
    fixture.set_samples(ModelRc::new(VecModel::from(vec![
        PendingArcSample {
            name: "button".into(),
            button_size: ControlSize::S,
            ..Default::default()
        },
        PendingArcSample {
            name: "action".into(),
            action: true,
            action_size: ActionSize::Xs,
            ..Default::default()
        },
    ])));
    fixture.show().unwrap();
    let tick = |ms| mock_elapsed_time(Duration::from_millis(ms));
    let progress = |name: &str| {
        ElementQuery::from_root(&fixture)
            .match_accessible_role(AccessibleRole::ProgressIndicator)
            .match_accessible_label(name.to_owned())
            .find_first()
    };
    let stroke = |node: &ElementHandle| {
        node.query_descendants()
            .match_id("ButtonProgress::arc-sample")
            .find_first()
            .unwrap()
            .size()
            .width
    };

    fixture.set_pending(true);
    tick(0);
    tick(400);
    fixture.set_pending(false);
    tick(0);
    fixture.set_pending(true);
    tick(0);
    tick(999);
    assert!(progress("button-pending").is_none());
    assert!(progress("action-pending").is_none());
    tick(1);
    for (name, diameter, expected_stroke) in [
        ("button-pending", 17.5, 2.0),
        ("action-pending", 16.0, 2.0),
        ("table-pending", 40.0, 3.75),
    ] {
        let node = progress(name).unwrap();
        assert_eq!(node.size().width, diameter);
        assert_eq!(stroke(&node), expected_stroke);
        assert_eq!(node.accessible_live_region(), Some(AccessibleLiveness::Off));
    }

    let leading_sample = || {
        progress("action-pending")
            .unwrap()
            .query_descendants()
            .match_id("ButtonProgress::arc-sample")
            .find_first()
            .unwrap()
            .absolute_position()
    };
    fixture.set_stationary(false);
    tick(0);
    let first = leading_sample();
    tick(300);
    assert_ne!(leading_sample(), first);
    tick(699);
    let before_cycle = leading_sample();
    assert!((before_cycle.x - first.x).abs() < 0.15);
    assert!((before_cycle.y - first.y).abs() < 0.15);
    tick(1);
    assert_eq!(leading_sample(), first);
}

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
    expect_button_liveness(&button, AccessibleLiveness::Off);
    window.set_pending(true);
    tick(0);
    expect_button_liveness(&button, AccessibleLiveness::Assertive);
    assert_eq!(button.accessible_enabled(), Some(false));
    button.invoke_accessible_default_action();
    frame.key(Key::Space);
    assert_eq!(window.get_activations(), 3);
    tick(500);
    assert!(progress().is_none());
    window.set_pending(false);
    tick(0);
    expect_button_liveness(&button, AccessibleLiveness::Polite);
    tick(600);
    assert!(progress().is_none());
    window.set_pending(true);
    tick(0);
    expect_button_liveness(&button, AccessibleLiveness::Assertive);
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
    expect_button_liveness(&button, AccessibleLiveness::Polite);
    frame.key(Key::Tab);
    tick(0);
    expect_button_liveness(&button, AccessibleLiveness::Off);
    window.set_pending(true);
    tick(0);
    window.set_pending(false);
    tick(0);
    expect_button_liveness(&button, AccessibleLiveness::Off);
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
    let expect_live = |mode| expect_button_liveness(&button, mode);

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

#[test]
fn button_pending_accessibility_keeps_content_and_explicit_names_distinct() {
    use crate::PendingReaderWindow;
    use i_slint_backend_testing::ElementQuery;

    init_no_event_loop();
    for explicit in [false, true] {
        let window = PendingReaderWindow::new().unwrap();
        window.set_explicit_name(explicit);
        window.set_progress_label("working".into());
        window.show().unwrap();
        let button = ElementQuery::from_root(&window)
            .match_accessible_role(AccessibleRole::Button)
            .match_accessible_label("Archive samples")
            .find_first()
            .expect("one Button with the original accessible name");
        let progress = || {
            button
                .query_descendants()
                .match_accessible_role(AccessibleRole::ProgressIndicator)
                .find_first()
        };
        let check = |expected: &str| {
            assert_eq!(button.accessible_label().as_deref(), Some(expected));
        };
        window.set_busy(true);
        mock_elapsed_time(Duration::ZERO);
        assert_eq!(button.accessible_enabled(), Some(false));
        check(if cfg!(target_os = "linux") && explicit {
            "Archive samples working"
        } else {
            "Archive samples"
        });
        mock_elapsed_time(Duration::from_millis(400));
        assert!(progress().is_none());
        window.set_busy(false);
        mock_elapsed_time(Duration::ZERO);
        assert_eq!(button.accessible_enabled(), Some(true));
        check("Archive samples");

        window.set_busy(true);
        mock_elapsed_time(Duration::ZERO);
        mock_elapsed_time(Duration::from_millis(999));
        assert!(progress().is_none());
        mock_elapsed_time(Duration::from_millis(1));
        let indicator = progress().expect("independent named progress indicator");
        assert_eq!(indicator.accessible_label().as_deref(), Some("working"));
        if cfg!(target_os = "linux") {
            check(if explicit {
                "Archive samples working"
            } else {
                "working"
            });
        }
        window.set_button_label("Review samples".into());
        mock_elapsed_time(Duration::ZERO);
        check(if cfg!(target_os = "linux") {
            if explicit {
                "Review samples working"
            } else {
                "working"
            }
        } else {
            "Review samples"
        });
        window.set_busy(false);
        mock_elapsed_time(Duration::ZERO);
        check("Review samples");
        assert!(progress().is_none());
        assert_eq!(button.accessible_enabled(), Some(true));
    }
}

#[test]
fn button_and_derivatives_preserve_host_accessibility_bindings() {
    use crate::ButtonAccessibilityProbe;
    use i_slint_backend_testing::ElementQuery;

    init_no_event_loop();
    let window = ButtonAccessibilityProbe::new().unwrap();
    window.show().unwrap();
    assert_eq!(window.get_button_label().as_str(), "Show details");
    let buttons = || ElementQuery::from_root(&window).match_accessible_role(AccessibleRole::Button);
    assert_eq!(buttons().find_all().len(), 4);

    for (label, description) in [
        ("Show details", "Details for this export"),
        ("Show dialog", "Details for this dialog"),
        ("Read link details", "Details for this link"),
    ] {
        let node = buttons()
            .match_accessible_label(label)
            .find_first()
            .unwrap();
        assert_eq!(node.accessible_description().as_deref(), Some(description));
        assert_eq!(node.accessible_expandable(), Some(true));
        for expanded in [false, true] {
            assert_eq!(window.get_expanded(), expanded);
            assert_eq!(node.accessible_expanded(), Some(expanded));
            node.invoke_accessible_expand_action();
            assert_eq!(window.get_expanded(), !expanded);
        }
    }

    let overridden = buttons()
        .match_accessible_label("Exact host label")
        .find_first()
        .unwrap();
    assert_eq!(overridden.accessible_expandable(), None);
    assert_eq!(overridden.accessible_expanded(), None);
    overridden.invoke_accessible_expand_action();
    assert!(!window.get_expanded());
    window.set_pending(true);
    mock_elapsed_time(Duration::ZERO);
    assert_eq!(window.get_button_label().as_str(), "Show details");
    mock_elapsed_time(Duration::from_millis(1_000));
    let shown_label = if cfg!(target_os = "linux") {
        "pending"
    } else {
        "Show details"
    };
    assert_eq!(window.get_button_label().as_str(), shown_label);
    assert_eq!(
        overridden.accessible_label().as_deref(),
        Some("Exact host label")
    );
    window.set_pending(false);
    mock_elapsed_time(Duration::ZERO);
    assert_eq!(window.get_button_label().as_str(), "Show details");
}
