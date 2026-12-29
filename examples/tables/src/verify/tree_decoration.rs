use super::*;
use i_slint_backend_testing::{AccessibleRole, ElementHandle, ElementQuery};
use slint::{Image, Rgba8Pixel, SharedPixelBuffer};

#[track_caller]
fn row(window: &TablesDemo, name: &str) -> ElementHandle {
    let rows = ElementQuery::from_root(window)
        .match_accessible_role(AccessibleRole::ListItem)
        .match_accessible_label(name)
        .find_all();
    assert_eq!(rows.len(), 1, "one accessible row named {name}");
    rows.into_iter().next().unwrap()
}

#[track_caller]
fn button(window: &TablesDemo, name: &str) -> ElementHandle {
    ElementQuery::from_root(window)
        .match_accessible_role(AccessibleRole::Button)
        .match_accessible_label(name)
        .find_first()
        .unwrap_or_else(|| panic!("missing button {name}"))
}

fn click_center(window: &TablesDemo, item: &ElementHandle) {
    let origin = item.absolute_position();
    let size = item.size();
    click(
        window,
        origin.x + size.width / 2.0,
        origin.y + size.height / 2.0,
    );
}

fn icon_pixels(window: &TablesDemo) -> Vec<(f32, f32)> {
    let buffer = window.window().take_snapshot().unwrap();
    buffer
        .as_slice()
        .iter()
        .enumerate()
        .filter(|(_, pixel)| (pixel.r, pixel.g, pixel.b) == (255, 0, 255))
        .map(|(index, _)| {
            let width = buffer.width() as usize;
            ((index % width) as f32, (index / width) as f32)
        })
        .collect()
}

#[test]
fn tree_decorations_follow_keys_and_preserve_row_interaction() -> Result<(), Box<dyn Error>> {
    let window = offscreen_window()?;
    let shared = connect(&window);
    configure(&window, &shared);
    window.set_drag_enabled(false);
    let original = window.window().take_snapshot()?;
    let docs = row(&window, "Documents");
    let expander = button(&window, "Expand Documents").absolute_position();
    let child_roles = || {
        row(&window, "Documents")
            .query_descendants()
            .find_all()
            .iter()
            .filter_map(ElementHandle::accessible_role)
            .filter(|role| *role != AccessibleRole::None)
            .collect::<Vec<_>>()
    };
    let original_roles = child_roles();
    assert_eq!(docs.accessible_description().as_deref(), Some("Collapsed"));

    let mut pixels = SharedPixelBuffer::<Rgba8Pixel>::new(4, 4);
    pixels.make_mut_slice().fill(Rgba8Pixel {
        r: 255,
        g: 0,
        b: 255,
        a: 255,
    });
    let icon = Image::from_rgba8(pixels);
    let lookups = Rc::new(RefCell::new(Vec::new()));
    let calls = lookups.clone();
    window.on_tree_decoration(move |key, revision| {
        calls.borrow_mut().push(key.clone());
        match (key.as_str(), revision) {
            (_, 0) => TreeRowDecoration::default(),
            ("docs", _) | ("deep-13", _) | ("node0", _) => TreeRowDecoration {
                icon: icon.clone(),
                status: "*".into(),
                status_label: if revision == 1 {
                    "Unsaved changes"
                } else {
                    "Locked"
                }
                .into(),
            },
            ("reports", _) => TreeRowDecoration {
                status: "!".into(),
                ..Default::default()
            },
            _ => TreeRowDecoration::default(),
        }
    });
    assert_eq!(
        original.as_bytes(),
        window.window().take_snapshot()?.as_bytes()
    );

    window.set_tree_decoration_revision(1);
    assert!(!icon_pixels(&window).is_empty());
    let decorated = window.window().take_snapshot()?;
    assert!(
        (34..46).any(|y| (700..716).any(|x| {
            let index = y * original.width() as usize + x;
            original.as_slice()[index] != decorated.as_slice()[index]
        })),
        "the trailing mark is painted"
    );
    assert_eq!(
        docs.accessible_description().as_deref(),
        Some("Collapsed, Unsaved changes")
    );
    assert_eq!(child_roles(), original_roles);
    assert_eq!(
        button(&window, "Expand Documents").absolute_position(),
        expander
    );
    window.set_tree_decoration_revision(2);
    assert_eq!(
        docs.accessible_description().as_deref(),
        Some("Collapsed, Locked")
    );
    click(&window, 711.0, 40.0);
    assert_eq!(
        shared.borrow().events.last(),
        Some(&json!(["tree-action", "docs"]))
    );
    click(&window, 498.0, 40.0);
    click_center(&window, &button(&window, "Expand Documents"));
    assert!(shared.borrow().tree.selection().contains("docs"));
    assert_eq!(
        row(&window, "Reports").accessible_description().as_deref(),
        Some("Collapsed, !")
    );

    {
        let mut state = shared.borrow_mut();
        let mut parent = "docs".to_owned();
        for depth in 0..15 {
            let key = format!("deep-{depth}");
            state.tree_nodes.push(node(
                &key,
                &parent,
                &format!("Depth {depth}"),
                depth < 14,
                false,
            ));
            if depth < 13 {
                state.expanded.insert(key.clone());
            }
            parent = key;
        }
    }
    publish_tree(&window, &shared, None);
    window.set_tree_width(120.0);
    let deep_index = window.invoke_tree_at("deep-13".into());
    window.invoke_tree_jump(deep_index);
    assert_eq!(
        row(&window, "Depth 13").accessible_item_index(),
        Some(deep_index as usize)
    );
    assert!(icon_pixels(&window).is_empty());
    window.set_tree_indent_limit(8.0);

    for rtl in [false, true] {
        window.set_rtl(rtl);
        let target = button(&window, "Expand Depth 13");
        let position = target.absolute_position();
        assert_eq!(position.x, if rtl { 524.0 } else { 516.0 });
        let icons = icon_pixels(&window);
        assert!(!icons.is_empty());
        assert!(icons.iter().all(|&(x, y)| {
            let content = if rtl { 484.0..524.0 } else { 556.0..596.0 };
            content.contains(&x) && (position.y..position.y + 40.0).contains(&y)
        }));
        click_center(&window, &target);
        assert!(shared.borrow().expanded.contains("deep-13"));
        key(&window, Key::DownArrow);
        assert_eq!(shared.borrow().tree.focused_key(), Some("deep-14"));
        assert!(shared.borrow().tree.selection().contains("docs"));
        assert!(!shared.borrow().tree.selection().contains("deep-14"));
        let collapse = if rtl { Key::RightArrow } else { Key::LeftArrow };
        key(&window, collapse);
        assert_eq!(shared.borrow().tree.focused_key(), Some("deep-13"));
        key(&window, collapse);
        assert!(!shared.borrow().expanded.contains("deep-13"));
    }

    let nodes = Rc::new(Lazy {
        count: 1_000_000,
        reads: Cell::new(0),
        item: |i| match i {
            1 => TreeRowData::default(),
            2 => TreeRowData {
                key: "loader".into(),
                loader: true,
                loading: true,
                ..Default::default()
            },
            _ => node(&format!("node{i}"), "", &format!("Node {i}"), false, false),
        },
    });
    window.set_tree_index(-1);
    window.set_rtl(false);
    lookups.borrow_mut().clear();
    window.set_tree_items(ModelRc::from(nodes.clone()));
    window.invoke_tree_jump(0);
    assert!(!icon_pixels(&window).is_empty());
    assert_eq!(
        row(&window, "Node 0").accessible_description().as_deref(),
        Some("Locked")
    );
    window.invoke_tree_jump(100_008);
    assert!(icon_pixels(&window).is_empty());
    let ordinary = window.window().take_snapshot()?;
    let reads = nodes.reads.get();
    window.set_tree_scroll_hint(true);
    let with_hint = window.window().take_snapshot()?;
    assert_eq!(nodes.reads.get(), reads, "the hint cannot scan the model");
    let changed: Vec<_> = ordinary
        .as_slice()
        .iter()
        .zip(with_hint.as_slice())
        .enumerate()
        .filter_map(|(i, (a, b))| (a != b).then_some(i % ordinary.width() as usize))
        .collect();
    assert!(!changed.is_empty());
    assert!(
        changed.iter().all(|&x| (588..600).contains(&x)),
        "hint outside the trailing edge"
    );
    window.set_tree_scroll_hint(false);
    assert_eq!(
        ordinary.as_bytes(),
        window.window().take_snapshot()?.as_bytes()
    );
    assert!(row(&window, "Node 100008")
        .accessible_description()
        .is_none_or(|text| text.is_empty()));
    assert!(ElementHandle::find_by_accessible_label(&window, "Node 0")
        .next()
        .is_none());
    assert!(
        nodes.reads.get() < 150,
        "model reads: {}",
        nodes.reads.get()
    );
    let lookups = lookups.borrow();
    assert!(
        lookups.len() <= 2 * window.get_realized_tree_items() as usize,
        "lookups: {lookups:?}"
    );
    assert!(!lookups.iter().any(|key| key == "" || key == "loader"));
    Ok(())
}
