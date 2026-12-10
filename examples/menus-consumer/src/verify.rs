use crate::MenuWindow;
use serde_json::{json, Value};
use slint::{
    platform::{Key, PointerEventButton, WindowEvent},
    ComponentHandle, LogicalPosition, Model, ModelRc, Rgba8Pixel, SharedPixelBuffer, Timer,
    VecModel,
};
use std::{
    cell::RefCell,
    fs,
    path::{Path, PathBuf},
    rc::Rc,
    time::Duration,
};

fn key(window: &MenuWindow, text: impl Into<slint::SharedString>) {
    let text = text.into();
    window
        .window()
        .dispatch_event(WindowEvent::KeyPressed { text: text.clone() });
    window
        .window()
        .dispatch_event(WindowEvent::KeyReleased { text });
}

fn click(window: &MenuWindow, x: f32, y: f32) {
    let position = LogicalPosition::new(x, y);
    let button = PointerEventButton::Left;
    window
        .window()
        .dispatch_event(WindowEvent::PointerMoved { position });
    window
        .window()
        .dispatch_event(WindowEvent::PointerPressed { position, button });
    window
        .window()
        .dispatch_event(WindowEvent::PointerReleased { position, button });
}

fn scroll_rows(last_first: bool) -> ModelRc<crate::MenuRow> {
    let mut rows: Vec<_> = (0..20)
        .map(|index| crate::MenuRow {
            key: format!("row-{index}").into(),
            label: format!("Row {index}").into(),
            enabled: true,
            ..Default::default()
        })
        .collect();
    if last_first {
        rows.rotate_right(1);
    }
    ModelRc::new(VecModel::from(rows))
}

fn capture_frame(
    window: &MenuWindow,
    directory: &Path,
    name: &str,
) -> SharedPixelBuffer<Rgba8Pixel> {
    capture_window_frame(window.window(), directory, name)
}

pub(crate) fn capture_window_frame(
    window: &slint::Window,
    directory: &Path,
    name: &str,
) -> SharedPixelBuffer<Rgba8Pixel> {
    let snapshot = window.take_snapshot().expect("winit software screenshot");
    let file = fs::File::create(directory.join(format!("{name}.png"))).unwrap();
    let mut png = png::Encoder::new(file, snapshot.width(), snapshot.height());
    png.set_color(png::ColorType::Rgba);
    png.set_depth(png::BitDepth::Eight);
    png.write_header()
        .unwrap()
        .write_image_data(snapshot.as_bytes())
        .unwrap();
    snapshot
}

fn measure(
    snapshot: &SharedPixelBuffer<Rgba8Pixel>,
    scale: f32,
    bounds: [f32; 4],
    heading: bool,
) -> Value {
    let [x, y, width, height] = bounds;
    assert!(width > 0.0 && height > 0.0, "no content at {bounds:?}");
    let pixel_at = |x: usize, y: usize| snapshot.as_slice()[y * snapshot.width() as usize + x];
    let sample_y = if heading { 3.0 } else { height / 2.0 };
    let pixel = pixel_at(
        ((x + 4.0) * scale) as usize,
        ((y + sample_y) * scale) as usize,
    );
    let mut result =
        json!({"bounds": bounds, "pixel": [pixel.r, pixel.g, pixel.b, pixel.a], "scale": scale});
    if heading {
        let mut ink = 0;
        let left = ((x + 4.0) * scale).ceil() as usize;
        let right = ((x + width - 4.0) * scale).floor() as usize;
        let top = ((y + height / 4.0) * scale).ceil() as usize;
        let bottom = ((y + height * 3.0 / 4.0) * scale).floor() as usize;
        for row in top..bottom {
            for column in left..right {
                if pixel_at(column, row).r.abs_diff(pixel.r) >= 20 {
                    ink += 1;
                }
            }
        }
        result["ink"] = json!(ink);
    }
    result
}

fn capture(window: &MenuWindow, directory: &Path, name: &str, bounds: [f32; 4]) -> Value {
    measure(
        &capture_frame(window, directory, name),
        window.window().scale_factor(),
        bounds,
        false,
    )
}

fn option_geometry(
    window: &MenuWindow,
    directory: &Path,
    name: &str,
    control: &str,
    coarse: bool,
    preferred_top: bool,
) -> Value {
    let snapshot = capture_frame(window, directory, name);
    let (bounds, anchor_x) = if control == "picker" {
        (
            [
                window.get_picker_popup_x(),
                window.get_picker_popup_y(),
                window.get_picker_popup_width(),
                window.get_picker_popup_height(),
            ],
            96.0,
        )
    } else {
        (
            [
                window.get_combo_popup_x(),
                window.get_combo_popup_y(),
                window.get_combo_popup_width(),
                window.get_combo_popup_height(),
            ],
            360.0,
        )
    };
    let row = if coarse { 40.0 } else { 32.0 };
    let gap = if coarse { 15.0 } else { 12.0 };
    let label = if coarse { 32.0 } else { 25.0 };
    let anchor_y = if preferred_top { 16.0 } else { 378.0 } + label;
    let panel_height = 16.0 + 7.0 * row + gap;
    let panel_y = if preferred_top {
        anchor_y + row + 6.0
    } else {
        anchor_y - panel_height - 6.0
    };
    let panel_x = anchor_x - if window.get_rtl() { 40.0 } else { 0.0 };
    assert_eq!(
        bounds,
        [panel_x, panel_y, 232.0, panel_height],
        "{name} {control}"
    );

    let scale = window.window().scale_factor();
    let mut measured = measure(&snapshot, scale, bounds, false);
    assert_eq!(
        measured["pixel"],
        if window.get_dark() {
            json!([34, 34, 34, 255])
        } else {
            json!([255, 255, 255, 255])
        }
    );
    let pixel = |x: f32, y: f32| {
        let value = snapshot.as_slice()
            [((y * scale) as usize) * snapshot.width() as usize + (x * scale) as usize];
        [value.r, value.g, value.b, value.a]
    };
    let divider_y = 8.0 + 4.0 * row + gap / 2.0;
    let middle_x = panel_x + 116.0;
    let surface = pixel(panel_x + 4.0, panel_y + divider_y);
    let divider = pixel(middle_x, panel_y + divider_y);
    assert_ne!(divider, surface, "{name} divider");
    assert_eq!(pixel(middle_x, panel_y + divider_y - 3.0), surface);
    assert_eq!(pixel(middle_x, panel_y + divider_y + 3.0), surface);
    assert_eq!(
        pixel(middle_x, panel_y + 8.0 + row),
        surface,
        "{name} no divider before the first group"
    );
    measured["anchor"] = json!([anchor_x, anchor_y, 192.0, row]);
    measured["placement"] = json!(if preferred_top { "bottom" } else { "top" });
    measured["divider"] = json!({"center": divider_y, "pixel": divider});
    measured["backdrop"] = json!(pixel(0.0, 0.0));
    measured
}

struct Trace {
    directory: PathBuf,
    result: Value,
    step: usize,
    profile: usize,
    backend: &'static str,
}

impl Trace {
    fn advance(&mut self, window: &MenuWindow) -> bool {
        let (dark, coarse, profile) = [
            (false, false, "light-fine"),
            (false, true, "light-coarse"),
            (true, false, "dark-fine"),
            (true, true, "dark-coarse"),
        ][self.profile];
        match self.step {
            0 => {
                window.set_dark(dark);
                window.set_coarse(coarse);
                window.set_rtl(false);
                window.set_geometry_mode(false);
                window.set_geometry_scroll(false);
                window.set_move_command_enabled(true);
                window.set_last_action("".into());
                window.set_selection_count(0);
                window.invoke_set_combo_choice("".into());
                window.invoke_set_picker_choice("".into());
                window.invoke_focus_menu();
                key(window, Key::DownArrow);
            }
            1 => {
                assert!(window.get_menu_open());
                assert_eq!(window.get_menu_focus(), "edit");
                let bounds = [
                    window.get_menu_popup_x(),
                    window.get_menu_popup_y(),
                    window.get_menu_popup_width(),
                    window.get_menu_popup_height(),
                ];
                assert_eq!(
                    [bounds[0], bounds[1], bounds[2]],
                    [32.0, if coarse { 80.0 } else { 72.0 }, 180.0]
                );
                self.result[profile]["menu"] =
                    capture(window, &self.directory, &format!("{profile}-menu"), bounds);
                self.result[profile]["parts"]["MenuTrigger"] = json!({
                    "opened": window.get_menu_open(),
                    "initial": window.get_menu_focus().as_str()
                });
                key(window, Key::DownArrow);
                assert_eq!(
                    window.get_menu_focus(),
                    "more",
                    "disabled Archive is skipped"
                );
                key(window, Key::RightArrow);
            }
            2 => {
                assert_eq!(window.get_menu_focus(), "folder");
                self.result[profile]["parts"]["SubmenuTrigger"]["first"] =
                    json!(window.get_menu_focus().as_str());
                assert!(window.get_submenu_popup_x() > window.get_menu_popup_x());
                key(window, Key::RightArrow);
            }
            3 => {
                assert_eq!(window.get_menu_focus(), "local");
                let parts = &mut self.result[profile]["parts"];
                parts["SubmenuTrigger"]["second"] = json!(window.get_menu_focus().as_str());
                key(window, Key::Escape);
                assert_eq!(window.get_menu_focus(), "folder");
                parts["SubmenuTrigger"]["innerReturn"] = json!(window.get_menu_focus().as_str());
                key(window, Key::Escape);
                assert_eq!(window.get_menu_focus(), "more");
                parts["SubmenuTrigger"]["outerReturn"] = json!(window.get_menu_focus().as_str());
                key(window, Key::Escape);
                assert!(!window.get_menu_open());
                assert!(window.get_menu_trigger_focus());
                parts["MenuTrigger"]["restored"] = json!(if window.get_menu_trigger_focus() {
                    "actions"
                } else {
                    ""
                });
                click(window, 158.0, 42.0);
            }
            4 => {
                assert!(window.get_action_menu_open());
                let opened = window.get_action_menu_open();
                let y = if coarse { 80.0 } else { 72.0 };
                click(window, 170.0, y + 20.0);
                assert!(!window.get_action_menu_open());
                assert_eq!(window.get_last_action(), "edit");
                self.result[profile]["parts"]["ActionMenu"] = json!({
                    "opened": opened,
                    "action": window.get_last_action().as_str(),
                    "restored": window.get_action_menu_trigger_focus()
                });
                window.invoke_show_picker();
            }
            5 => {
                assert!(window.get_picker_open());
                let bounds = [
                    window.get_picker_popup_x(),
                    window.get_picker_popup_y(),
                    window.get_picker_popup_width(),
                    window.get_picker_popup_height(),
                ];
                self.result[profile]["picker"] = capture(
                    window,
                    &self.directory,
                    &format!("{profile}-picker"),
                    bounds,
                );
                key(window, Key::DownArrow);
                key(window, Key::Return);
                assert_eq!(window.get_picker_key(), "maple");
                self.result[profile]["parts"]["PickerItem"]["selected"] =
                    json!(window.get_picker_key() == "maple");
                self.result[profile]["parts"]["PickerItem"]["committed"] =
                    json!(window.get_picker_key().as_str());
                assert!(!window.get_picker_open());
                window.invoke_focus_combo();
                key(window, "a");
                key(window, "p");
                key(window, "l");
            }
            6 => {
                assert_eq!(window.get_combo_query(), "apl");
                assert!(window.get_combo_open());
                assert!(window.get_combo_trigger_focus());
                let bounds = [
                    window.get_combo_popup_x(),
                    window.get_combo_popup_y(),
                    window.get_combo_popup_width(),
                    window.get_combo_popup_height(),
                ];
                self.result[profile]["combo"] =
                    capture(window, &self.directory, &format!("{profile}-combo"), bounds);
                window.set_composition(true);
                let prior = window.get_combo_focus();
                let edits = window.get_combo_edits();
                let accepts = window.get_combo_accepts();
                let selections = window.get_selection_count();
                for composing_key in [Key::UpArrow, Key::DownArrow, Key::Return, Key::Escape] {
                    key(window, composing_key);
                    assert_eq!(window.get_combo_focus(), prior);
                    assert_eq!(window.get_combo_query(), "apl");
                    assert!(window.get_combo_open());
                    assert!(window.get_combo_trigger_focus());
                    assert_eq!(window.get_combo_edits(), edits);
                    assert_eq!(window.get_combo_accepts(), accepts);
                    assert_eq!(window.get_selection_count(), selections);
                }
                window.set_composition(false);
                key(window, Key::DownArrow);
                assert_eq!(window.get_combo_focus(), "maple");
                self.result[profile]["parts"]["ComboBoxItem"]["active"] =
                    json!(window.get_combo_focus() == "maple");
                key(window, Key::Return);
                assert_eq!(window.get_combo_query(), "Maple");
                assert_eq!(window.get_combo_key(), "maple");
                self.result[profile]["parts"]["ComboBoxItem"]["committed"] =
                    json!(window.get_combo_key().as_str());
                assert!(!window.get_combo_open());
                self.result[profile]["selectionCount"] = json!(window.get_selection_count());
                window.invoke_focus_search();
            }
            7 => {
                window.set_capture_parts(true);
                let snapshot = capture_frame(window, &self.directory, &format!("{profile}-parts"));
                let scale = window.window().scale_factor();
                for part in window.get_part_bounds().iter() {
                    let measured = measure(
                        &snapshot,
                        scale,
                        [part.x, part.y, part.width, part.height],
                        part.name.as_str().ends_with("Section"),
                    );
                    for (key, value) in measured.as_object().unwrap() {
                        self.result[profile]["parts"][part.name.as_str()][key.as_str()] =
                            value.clone();
                    }
                }
                window.set_capture_parts(false);
                assert!(
                    window.get_search_trigger_focus(),
                    "Autocomplete should keep editor focus"
                );
                key(window, Key::DownArrow);
                assert_eq!(window.get_search_focus(), "granite");
                let active = window.get_search_focus();
                let editor_focused = window.get_search_trigger_focus();
                key(window, Key::Return);
                assert_eq!(window.get_last_action(), "granite");
                self.result[profile]["parts"]["Autocomplete"] = json!({
                    "active": active.as_str(),
                    "editorFocused": editor_focused,
                    "action": window.get_last_action().as_str()
                });
                window.invoke_focus_menu();
                key(window, Key::DownArrow);
            }
            8 => {
                assert_eq!(window.get_menu_focus(), "edit");
                key(window, Key::DownArrow);
                key(window, Key::RightArrow);
            }
            9 => {
                assert_eq!(window.get_menu_focus(), "folder");
                window.set_move_command_enabled(false);
            }
            10 => {
                assert!(window.get_menu_open());
                assert_eq!(window.get_menu_focus(), "edit");
                assert_eq!(window.get_last_action(), "granite");
                key(window, Key::Escape);
                assert!(!window.get_menu_open());
                window.set_review_mode(true);
                window.invoke_set_combo_choice("".into());
                window.invoke_focus_combo();
            }
            11 => {
                assert_eq!(window.get_combo_query(), "");
                key(window, "a");
            }
            12 => {
                assert!(window.get_combo_open());
                key(window, Key::DownArrow);
                assert_eq!(window.get_combo_focus(), "apple");
                key(window, "p");
                assert_eq!(window.get_combo_query(), "ap");
                assert_eq!(
                    window.get_combo_focus(),
                    "",
                    "an edit clears the active option"
                );
                key(window, Key::Return);
                assert_eq!(window.get_combo_query(), "");
                assert_eq!(window.get_combo_key(), "");
                assert_eq!(window.get_selection_count(), 2);
                assert!(!window.get_combo_open());
                key(window, Key::Tab);
            }
            13 => {
                assert!(
                    window.get_search_trigger_focus(),
                    "one Tab reaches the next input"
                );
                window.invoke_focus_combo();
                key(window, Key::DownArrow);
            }
            14 => {
                assert!(window.get_combo_open());
                let position = LogicalPosition::new(600.0, 55.0);
                window
                    .window()
                    .dispatch_event(WindowEvent::PointerMoved { position });
                window.window().dispatch_event(WindowEvent::PointerPressed {
                    position,
                    button: PointerEventButton::Left,
                });
            }
            15 => {
                assert!(
                    !window.get_combo_open(),
                    "the arrow closes an open popup on pointer down"
                );
                let position = LogicalPosition::new(600.0, 55.0);
                window
                    .window()
                    .dispatch_event(WindowEvent::PointerReleased {
                        position,
                        button: PointerEventButton::Left,
                    });
                assert!(
                    !window.get_combo_open(),
                    "the same gesture must not reopen the popup"
                );
                window.invoke_focus_menu();
                key(window, Key::DownArrow);
            }
            16 => {
                assert_eq!(window.get_menu_focus(), "apple");
                key(window, "a");
                assert_eq!(
                    window.get_menu_focus(),
                    "apple",
                    "typeahead includes the focused row"
                );
                key(window, Key::Escape);
                assert!(!window.get_menu_open());
                window.invoke_focus_menu();
                key(window, Key::DownArrow);
            }
            17 => {
                for text in ["s", "a", "v", "e", " "] {
                    key(window, text);
                }
                assert_eq!(window.get_menu_focus(), "save-as");
                assert_eq!(
                    window.get_last_action(),
                    "granite",
                    "Space extends typeahead without activation"
                );
                assert!(window.get_menu_open());
                key(window, Key::Escape);
                window.set_scroll_rows(scroll_rows(false));
            }
            18 => {
                window.invoke_focus_scroll_menu();
                assert_eq!(window.get_scroll_focus(), "row-19");
                assert!((232.0..352.0).contains(&window.get_scroll_focused_y()));
                window.set_scroll_rows(scroll_rows(true));
            }
            19 => {
                assert_eq!(window.get_scroll_focus(), "row-19");
                assert_eq!(
                    window.get_scroll_focused_y(),
                    232.0,
                    "a retained key is scrolled into view after reorder"
                );
                window.set_scroll_rows(ModelRc::default());
                window.set_review_mode(false);
            }
            20 => {
                window.set_move_command_enabled(true);
                window.set_last_action("".into());
                window.invoke_focus_menu();
                key(window, Key::DownArrow);
            }
            21 => {
                assert_eq!(window.get_menu_focus(), "edit");
                key(window, Key::DownArrow);
                key(window, Key::DownArrow);
                assert_eq!(window.get_menu_focus(), "export");
                key(window, Key::RightArrow);
            }
            22 => {
                let explained =
                    window.get_submenu_popup_width() > 0.0 && window.get_menu_focus() == "ok";
                capture_frame(window, &self.directory, &format!("{profile}-unavailable"));
                click(window, 620.0, 440.0);
                self.result[profile]["parts"]["UnavailableMenuItemTrigger"] = json!({
                    "explained": explained,
                    "committed": !window.get_last_action().is_empty(),
                    "child": "menu list",
                    "dismissed": !window.get_menu_open()
                });
            }
            23..=38 => {
                let stage = self.step - 23;
                let preferred_top = stage / 4 < 2;
                let rtl = stage / 4 % 2 == 1;
                let direction = if preferred_top { "top" } else { "bottom" };
                let writing = if rtl { "rtl" } else { "ltr" };
                let scenario = format!("{direction}-{writing}");
                match stage % 4 {
                    0 => {
                        window.set_geometry_mode(true);
                        window.set_geometry_top(preferred_top);
                        window.set_rtl(rtl);
                        window.invoke_set_picker_choice("".into());
                        window.invoke_set_combo_choice("".into());
                        window.invoke_show_picker();
                        window.window().take_snapshot().expect("first Picker frame");
                    }
                    1 => {
                        assert!(window.get_picker_open());
                        assert_eq!(window.get_picker_focus(), "first");
                        self.result[profile]["geometry"][&scenario]["picker"] = option_geometry(
                            window,
                            &self.directory,
                            &format!("{profile}-geometry-{scenario}-picker"),
                            "picker",
                            coarse,
                            preferred_top,
                        );
                        key(window, Key::Escape);
                        assert!(!window.get_picker_open());
                        assert!(window.get_picker_trigger_focus());
                        self.result[profile]["geometry"][&scenario]["picker"]["focusRestored"] =
                            json!(true);
                    }
                    2 => {
                        window.invoke_focus_combo();
                        key(window, Key::DownArrow);
                        window
                            .window()
                            .take_snapshot()
                            .expect("first ComboBox frame");
                    }
                    _ => {
                        assert!(window.get_combo_open());
                        assert!(window.get_combo_trigger_focus());
                        assert_eq!(window.get_combo_focus(), "first");
                        self.result[profile]["geometry"][&scenario]["combo"] = option_geometry(
                            window,
                            &self.directory,
                            &format!("{profile}-geometry-{scenario}-combo"),
                            "combo",
                            coarse,
                            preferred_top,
                        );
                        key(window, Key::Escape);
                        assert!(!window.get_combo_open());
                        assert!(window.get_combo_trigger_focus());
                        self.result[profile]["geometry"][&scenario]["combo"]["focusRestored"] =
                            json!(true);
                    }
                }
            }
            39 => {
                window.set_rtl(false);
                window.set_geometry_top(true);
                window.set_geometry_scroll(true);
                window.invoke_show_picker();
            }
            40 => {
                key(window, Key::End);
                assert_eq!(window.get_picker_focus(), "oak");
            }
            41 => {
                let row = if coarse { 40.0 } else { 32.0 };
                click(
                    window,
                    window.get_picker_popup_x() + 30.0,
                    window.get_picker_popup_y() + window.get_picker_popup_height() - row + 2.0,
                );
                assert_eq!(
                    window.get_picker_key(),
                    "oak",
                    "last option is fully revealed past the divider"
                );
                assert!(!window.get_picker_open());
                self.result[profile]["geometry"]["scrollAfterDivider"] = json!(true);
            }
            42 => {
                window.set_bounds_case(1);
                window.set_bounds_scrolled(false);
                window.set_bounds_query("".into());
                let _ = window
                    .window()
                    .take_snapshot()
                    .expect("grouped bounds layout");
            }
            43 => {
                let row = if coarse { 40.0 } else { 32.0 };
                let gap = if coarse { 15.0 } else { 12.0 };
                for (key_name, top, expected) in [
                    ("bounds-b", window.get_bounds_b_y(), 28.0 + 3.0 * row + gap),
                    (
                        "bounds-c",
                        window.get_bounds_c_y(),
                        28.0 + 5.0 * row + 2.0 * gap,
                    ),
                ] {
                    assert_eq!(
                        top, expected,
                        "{key_name} includes preceding group dividers"
                    );
                    window.set_last_action("".into());
                    click(window, 52.0, top + 1.0);
                    assert_eq!(
                        window.get_last_action(),
                        key_name,
                        "{key_name} reported top hits the row"
                    );
                }
                window.set_bounds_scrolled(true);
                window.invoke_focus_bounds_c();
            }
            44 => {
                let row = if coarse { 40.0 } else { 32.0 };
                let top = window.get_bounds_c_y();
                assert_eq!(top, 170.0 - row, "item-bounds includes the scroll offset");
                window.set_last_action("".into());
                click(window, 52.0, top + 1.0);
                assert_eq!(window.get_last_action(), "bounds-c");
                window.set_bounds_scrolled(false);
                window.set_bounds_query("C".into());
                let _ = window
                    .window()
                    .take_snapshot()
                    .expect("filtered bounds layout");
            }
            45 => {
                let row = if coarse { 40.0 } else { 32.0 };
                let top = window.get_bounds_c_y();
                assert_eq!(
                    top,
                    28.0 + row,
                    "the retained key moves after filtering removes two groups"
                );
                window.set_last_action("".into());
                click(window, 52.0, top + 1.0);
                assert_eq!(window.get_last_action(), "bounds-c");
                window.set_bounds_case(2);
                window.invoke_show_bounds_trigger();
                let _ = window
                    .window()
                    .take_snapshot()
                    .expect("grouped submenu layout");
            }
            46 => {
                key(window, Key::End);
            }
            47 => {
                assert_eq!(window.get_bounds_submenu_focus(), "bounds-branch");
                key(window, Key::RightArrow);
            }
            48 => {
                let row = if coarse { 40.0 } else { 32.0 };
                let gap = if coarse { 15.0 } else { 12.0 };
                assert_eq!(window.get_bounds_submenu_focus(), "bounds-child");
                // The -8 px submenu cross offset cancels the parent menu's 8 px inset.
                assert_eq!(
                    window.get_bounds_submenu_y(),
                    window.get_bounds_popup_y() + 6.0 * row + 2.0 * gap
                );
                key(window, Key::Escape);
                key(window, Key::Escape);
                window.set_bounds_case(0);
                self.result[profile]["geometry"]["reportedRowHitTests"] = json!("passed");
            }
            _ => unreachable!(),
        }
        self.step += 1;
        if self.step == 49 {
            println!("{profile}: keyboard, directed pointer and software snapshot passed");
            self.step = 0;
            self.profile += 1;
            if self.profile == 4 {
                let report = json!({"input": "Slint WindowEvent", "platform": std::env::consts::OS, "backend": self.backend, "profiles": self.result});
                fs::write(
                    self.directory.join("observed.json"),
                    serde_json::to_vec_pretty(&report).unwrap(),
                )
                .unwrap();
                return false;
            }
        }
        true
    }
}

fn schedule(window: slint::Weak<MenuWindow>, trace: Rc<RefCell<Trace>>) {
    Timer::single_shot(Duration::from_millis(75), move || {
        let Some(app) = window.upgrade() else {
            return;
        };
        if trace.borrow_mut().advance(&app) {
            schedule(window, trace);
        } else {
            slint::quit_event_loop().unwrap();
        }
    });
}

pub fn run(window: &MenuWindow, directory: PathBuf) {
    fs::create_dir_all(&directory).unwrap();
    schedule(
        window.as_weak(),
        Rc::new(RefCell::new(Trace {
            directory,
            result: json!({}),
            step: 0,
            profile: 0,
            backend: "winit/software",
        })),
    );
}

pub(crate) struct Offscreen(pub Rc<slint::platform::software_renderer::MinimalSoftwareWindow>);

impl slint::platform::Platform for Offscreen {
    fn create_window_adapter(
        &self,
    ) -> Result<Rc<dyn slint::platform::WindowAdapter>, slint::PlatformError> {
        Ok(self.0.clone())
    }
}

pub fn run_offscreen(directory: PathBuf) -> Result<(), slint::PlatformError> {
    use slint::platform::software_renderer::{MinimalSoftwareWindow, RepaintBufferType};

    let surface = MinimalSoftwareWindow::new(RepaintBufferType::NewBuffer);
    slint::platform::set_platform(Box::new(Offscreen(surface.clone())))
        .expect("set the offscreen Slint backend");
    let window = MenuWindow::new()?;
    crate::install_menu_logic(window.global::<crate::MenuLogic>());
    window.show()?;
    surface.set_size(slint::PhysicalSize::new(640, 470));
    window
        .window()
        .dispatch_event(WindowEvent::WindowActiveChanged(true));
    fs::create_dir_all(&directory).unwrap();
    let mut trace = Trace {
        directory,
        result: json!({}),
        step: 0,
        profile: 0,
        backend: "minimal/software",
    };
    loop {
        for _ in 0..3 {
            slint::platform::update_timers_and_animations();
            std::thread::sleep(Duration::from_millis(8));
        }
        if !trace.advance(&window) {
            break;
        }
    }
    Ok(())
}
