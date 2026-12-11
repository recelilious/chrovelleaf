// SPDX-License-Identifier: Apache-2.0
use super::*;
use i_slint_backend_testing::{init_no_event_loop, mock_elapsed_time};

fn advance(ui: &MotionFixture, ms: u64) {
    mock_elapsed_time(Duration::from_millis(ms));
    // Flush change handlers and sample the two animated properties on this tick.
    for _ in 0..4 {
        let _ = (ui.get_bounds(), ui.get_opacity_sample());
        mock_elapsed_time(Duration::ZERO);
    }
}

#[test]
fn interrupted_dialog_entry() {
    init_no_event_loop();
    let ui = MotionFixture::new().unwrap();
    ui.show().unwrap();
    ui.invoke_focus_origin();
    advance(&ui, 0);
    let center = ui.get_bounds().y;
    let offset = || ui.get_bounds().y - center;
    let alpha = || ui.get_opacity_sample();
    for (index, reopen) in [false, true].into_iter().enumerate() {
        let restored = index as i32;
        ui.set_opened(true);
        advance(&ui, 0);
        advance(&ui, 159);
        assert_eq!(alpha(), 0.0);
        assert_eq!(offset(), 20.0);
        advance(&ui, 96);
        let before = alpha();
        let travel = offset();
        assert!((0.3..0.55).contains(&before), "entry opacity {before}");
        assert!((travel - 20.0 * (1.0 - before)).abs() < 0.01);
        ui.set_opened(false);
        advance(&ui, 0);
        assert_eq!(offset(), travel);
        assert_eq!(alpha(), before);
        let fade = (130.0 * before) as u64;
        if reopen {
            advance(&ui, 16);
            let partial = alpha();
            assert!(partial > 0.0 && partial < before);
            let y = offset();
            assert!(y > 0.0 && y < travel);
            ui.set_opened(true);
            advance(&ui, 0);
            assert_eq!(offset(), y);
            advance(&ui, 139);
            assert_eq!(offset(), 0.0);
            assert_eq!(alpha(), partial);
            assert_eq!(ui.get_restored(), restored);
            advance(&ui, 21);
            let rise = (250.0 * (1.0 - partial)) as u64;
            advance(&ui, rise - 2);
            assert!(alpha() > partial && alpha() < 1.0);
            advance(&ui, 3);
            assert_eq!(alpha(), 1.0);
            ui.set_opened(false);
            advance(&ui, 0);
            advance(&ui, 130);
        } else {
            advance(&ui, fade - 2);
            assert!(alpha() > 0.0 && alpha() < before);
            advance(&ui, 3);
            assert_eq!(alpha(), 0.0);
            assert!(offset() > 0.0 && offset() < travel);
            assert_eq!(ui.get_restored(), restored);
            advance(&ui, 154 - (fade + 1));
            assert_eq!(ui.get_restored(), restored);
            advance(&ui, 1);
        }
        assert_eq!(ui.get_restored(), restored + 1);
        assert_eq!(alpha(), 0.0);
        assert_eq!(offset(), 0.0);
    }

    // Reduction during the transparent tail must release focus once and
    // discard the old translation before the next presentation.
    ui.set_opened(true);
    advance(&ui, 0);
    advance(&ui, 255);
    ui.set_opened(false);
    advance(&ui, 0);
    advance(&ui, 80);
    assert_eq!(alpha(), 0.0);
    assert!(offset() > 0.0);
    assert_eq!(ui.get_restored(), 2);
    ui.set_local_reduced(true);
    advance(&ui, 0);
    assert_eq!(ui.get_restored(), 3);
    ui.set_local_reduced(false);
    advance(&ui, 0);
    ui.set_opened(true);
    advance(&ui, 0);
    assert_eq!(offset(), 20.0);
    advance(&ui, 410);
    assert_eq!(alpha(), 1.0);
    assert_eq!(offset(), 0.0);
    assert_eq!(ui.get_restored(), 3);
}
