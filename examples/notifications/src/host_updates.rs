use super::{NotificationsWindow, ToastEntry};
use chrovelleaf::notifications::{DismissReason, Toast, ToastQueue};
use slint::{ComponentHandle, VecModel};
use std::{cell::Cell, rc::Rc, time::Duration};

fn model(keys: &[&str]) -> Rc<VecModel<ToastEntry>> {
    Rc::new(VecModel::from(
        keys.iter()
            .map(|key| ToastEntry {
                key: (*key).into(),
                message: "Same message".into(),
                ..Default::default()
            })
            .collect::<Vec<_>>(),
    ))
}

fn flush() {
    slint::platform::update_timers_and_animations();
}

fn settle_model() {
    flush();
    i_slint_backend_testing::mock_elapsed_time(Duration::from_millis(2));
    flush();
}

#[track_caller]
fn assert_focus(ui: &NotificationsWindow, key: &str) {
    assert_eq!(ui.get_focused_key().as_str(), key);
    assert_eq!(ui.get_toast_focused(), !key.is_empty());
}

#[test]
fn external_models_reconcile_focus_and_release_the_clock_without_dismissals() {
    i_slint_backend_testing::init_integration_test_with_mock_time();
    let ui = NotificationsWindow::new().unwrap();
    ui.show().unwrap();

    let dismissals = Rc::new(Cell::new(0));
    let observed = dismissals.clone();
    ui.on_dismiss(move |_, _| observed.set(observed.get() + 1));
    let restorations = Rc::new(Cell::new(0));
    let observed = restorations.clone();
    ui.on_restore_focus(move || observed.set(observed.get() + 1));

    ui.set_toasts(model(&["a"]).into());
    flush();
    ui.invoke_focus_toast("a".into());
    flush();
    assert_focus(&ui, "a");

    // Replacing the lead can reuse its Slint card, even with equal visible text.
    ui.set_toasts(model(&["b", "a"]).into());
    settle_model();
    assert_focus(&ui, "b");

    ui.invoke_open_notifications();
    i_slint_backend_testing::mock_elapsed_time(Duration::from_millis(30));
    flush();
    ui.invoke_focus_toast("a".into());
    flush();
    assert_focus(&ui, "a");
    ui.set_toasts(model(&["b"]).into());
    settle_model();
    assert_focus(&ui, "b");
    assert!(ui.get_toast_expanded());

    let updated = model(&["b", "c", "d"]);
    ui.set_toasts(updated.clone().into());
    settle_model();
    assert_focus(&ui, "b");
    updated.remove(0);
    flush();
    assert_ne!(ui.get_focused_key().as_str(), "b");
    // Row notifications can rebuild the repeater on the next update.
    settle_model();
    assert_focus(&ui, "c");

    let mut queue = ToastQueue::default();
    let timeout = Duration::from_secs(5);
    queue
        .push(Toast {
            key: "c".into(),
            timeout,
            ..Default::default()
        })
        .unwrap();
    let advance = |queue: &mut ToastQueue, now| {
        queue.advance(
            now,
            ui.get_toast_expanded(),
            ui.get_toast_hovered(),
            ui.get_toast_focused(),
        )
    };
    assert!(advance(&mut queue, Duration::ZERO).is_empty());
    assert_eq!(queue.next_deadline(), None);

    // Escape focuses the region, then F6 returns to the application's control.
    super::key(&ui, slint::platform::Key::Escape);
    flush();
    super::key(&ui, slint::platform::Key::F6);
    flush();
    assert_focus(&ui, "");
    ui.set_toasts(model(&["c", "d"]).into());
    flush();
    assert_focus(&ui, "");
    assert!(advance(&mut queue, timeout).is_empty());
    assert_eq!(queue.next_deadline(), Some(2 * timeout));
    assert_eq!(
        advance(&mut queue, 2 * timeout)[0].reason,
        DismissReason::Timeout
    );

    ui.invoke_focus_toast("c".into());
    flush();
    ui.set_toasts(model(&[]).into());
    flush();
    assert_focus(&ui, "");
    assert_eq!(dismissals.get(), 0);
    assert_eq!(restorations.get(), 1);
}
