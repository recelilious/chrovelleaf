// SPDX-License-Identifier: Apache-2.0
// The composition test appends TextDamage from the prepared presenter.
#[derive(Clone, Copy, PartialEq, Debug)]
struct RECT {
    left: i32,
    top: i32,
    right: i32,
    bottom: i32,
}

#[test]
fn track_changes_at_both_edges_and_reset_on_a_gap() {
    let mut history = TextDamage::default();
    let region = RECT {
        left: 10,
        top: 4,
        right: 74,
        bottom: 68,
    };
    let mark = RECT {
        left: 0,
        top: 0,
        right: 4,
        bottom: 4,
    };
    let mut pixels = vec![0u32; 100 * 90];
    let mut update = |image: &[u32], mut boxes: Vec<RECT>| {
        history.refine(&mut boxes, image, 100);
        boxes
    };
    assert_eq!(update(&pixels, vec![mark, region]), [mark, region]);
    pixels[7 * 100 + 10] = 1;
    pixels[67 * 100 + 73] = 2;
    assert_eq!(
        update(&pixels, vec![mark, region]),
        [mark, RECT { top: 7, ..region }]
    );
    assert_eq!(update(&pixels, vec![mark, region]), [mark]);
    pixels[67 * 100 + 73] = 0;
    assert_eq!(
        update(&pixels, vec![region]),
        [RECT {
            top: 67,
            left: 73,
            ..region
        }]
    );
    // Single unchanged exposures still present. A missing frame or moved
    // rectangle must never compare with the former position's history.
    assert_eq!(update(&pixels, vec![region]), [region]);
    assert!(update(&pixels, vec![]).is_empty());
    assert_eq!(update(&pixels, vec![mark, region]), [mark, region]);
    let moved = RECT {
        left: 11,
        right: 75,
        ..region
    };
    assert_eq!(update(&pixels, vec![mark, moved]), [mark, moved]);
}
