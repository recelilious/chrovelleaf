// SPDX-License-Identifier: Apache-2.0
use super::*;
use i_slint_core::item_tree::ItemRc;
use slint::private_unstable_api::re_exports::WindowInner;

fn focus(ui: &ModalDelayFixture) -> ItemRc {
    WindowInner::from_pub(ui.window())
        .focus_item
        .borrow()
        .upgrade()
        .expect("focused item")
}

fn check_child(ui: &ModalDelayFixture, child: &ItemRc) {
    assert!(!ui.get_origin_focused() && !ui.get_outside_focused());
    assert!(
        child.is_visible() && focus(ui) == *child,
        "modal focus changed"
    );
}

#[cfg(test)]
#[test]
fn modal_delay_clock() {
    use i_slint_backend_testing::{init_no_event_loop, mock_elapsed_time};
    init_no_event_loop();
    let ui = ModalDelayFixture::new().unwrap();
    let weak = ui.as_weak();
    ui.global::<OverlayExitCapture>()
        .on_has_visible_focus(move || weak.upgrade().is_some_and(|ui| ui.get_outside_focused()));
    ui.show().unwrap();
    let advance = |ms| {
        mock_elapsed_time(Duration::from_millis(ms));
        for _ in 0..4 {
            let _ = (ui.get_alpha(), ui.get_offset());
            mock_elapsed_time(Duration::ZERO);
        }
    };
    for kind in 0..5 {
        ui.set_kind(kind);
        ui.invoke_focus_origin();
        advance(0);
        for mode in ["dismiss", "reopen", "settled", "reduce", "outside"] {
            let restored = ui.get_restored();
            ui.set_opened(true);
            advance(0);
            advance(80);
            assert_eq!(ui.get_offset(), 20.0);
            assert_eq!(ui.get_alpha(), 0.0);
            let child = focus(&ui);
            check_child(&ui, &child);
            if mode == "settled" {
                advance(330);
                assert_eq!(ui.get_alpha(), 1.0);
            }
            ui.set_opened(false);
            advance(0);
            assert_eq!(ui.get_restored(), restored, "early restore: {kind} {mode}");
            check_child(&ui, &child);
            match mode {
                "settled" => {
                    advance(129);
                    check_child(&ui, &child);
                    advance(1);
                }
                "reopen" => {
                    advance(32);
                    ui.set_opened(true);
                    advance(0);
                    advance(159);
                    assert_eq!(ui.get_alpha(), 0.0);
                    assert!((0.0..20.0).contains(&ui.get_offset()) && ui.get_offset() > 0.0);
                    advance(139);
                    assert_eq!(ui.get_offset(), 0.0);
                    assert!(ui.get_alpha() > 0.0 && ui.get_alpha() < 1.0);
                    advance(112);
                    assert_eq!(ui.get_alpha(), 1.0);
                    check_child(&ui, &child);
                    assert_eq!(ui.get_restored(), restored);
                    ui.set_opened(false);
                    advance(0);
                    advance(130);
                }
                "reduce" => {
                    ui.set_reduced(true);
                    advance(0);
                    ui.set_reduced(false);
                    advance(0);
                }
                _ => {
                    advance(170);
                    assert!(ui.get_offset() > 0.0 && ui.get_offset() < 20.0);
                    assert_eq!(ui.get_alpha(), 0.0);
                    check_child(&ui, &child);
                    if mode == "outside" {
                        ui.invoke_focus_outside();
                    }
                    advance(159);
                    assert_eq!(ui.get_restored(), restored);
                    advance(1);
                }
            }
            assert_eq!(ui.get_alpha(), 0.0);
            if mode == "outside" {
                assert!(ui.get_outside_focused());
                assert_eq!(ui.get_restored(), restored);
            } else {
                assert!(ui.get_origin_focused(), "origin: {kind} {mode}");
                assert_eq!(ui.get_restored(), restored + 1);
            }
        }
    }
}
