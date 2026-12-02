use crate::MenuWindow;
use serde_json::{json, Value};
use slint::{
    platform::{Key, PointerEventButton, WindowEvent},
    ComponentHandle, LogicalPosition, ModelRc, Timer, VecModel,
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

fn capture(window: &MenuWindow, directory: &Path, name: &str, bounds: [f32; 4]) -> Value {
    let snapshot = window
        .window()
        .take_snapshot()
        .expect("winit software screenshot");
    let scale = window.window().scale_factor();
    let [x, y, width, height] = bounds;
    assert!(
        width > 0.0 && height > 0.0,
        "{name} has no content: {bounds:?}"
    );
    let x = ((x + 4.0) * scale) as usize;
    let y = ((y + height / 2.0) * scale) as usize;
    let pixel = snapshot.as_slice()[y * snapshot.width() as usize + x];
    let file = fs::File::create(directory.join(format!("{name}.png"))).unwrap();
    let mut png = png::Encoder::new(file, snapshot.width(), snapshot.height());
    png.set_color(png::ColorType::Rgba);
    png.set_depth(png::BitDepth::Eight);
    png.write_header()
        .unwrap()
        .write_image_data(snapshot.as_bytes())
        .unwrap();
    json!({"bounds": bounds, "pixel": [pixel.r, pixel.g, pixel.b, pixel.a], "scale": scale})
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
                assert!(window.get_submenu_popup_x() > window.get_menu_popup_x());
                key(window, Key::RightArrow);
            }
            3 => {
                assert_eq!(window.get_menu_focus(), "local");
                key(window, Key::Escape);
                assert_eq!(window.get_menu_focus(), "folder");
                key(window, Key::Escape);
                assert_eq!(window.get_menu_focus(), "more");
                key(window, Key::Escape);
                assert!(!window.get_menu_open());
                assert!(window.get_menu_trigger_focus());
                click(window, 158.0, 42.0);
            }
            4 => {
                assert!(window.get_action_menu_open());
                let y = if coarse { 80.0 } else { 72.0 };
                click(window, 170.0, y + 20.0);
                assert!(!window.get_action_menu_open());
                assert_eq!(window.get_last_action(), "edit");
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
                key(window, Key::Return);
                assert_eq!(window.get_combo_query(), "Maple");
                assert_eq!(window.get_combo_key(), "maple");
                assert!(!window.get_combo_open());
                self.result[profile]["selectionCount"] = json!(window.get_selection_count());
                window.invoke_focus_search();
            }
            7 => {
                assert!(
                    window.get_search_trigger_focus(),
                    "Autocomplete should keep editor focus"
                );
                key(window, Key::DownArrow);
                assert_eq!(window.get_search_focus(), "granite");
                key(window, Key::Return);
                assert_eq!(window.get_last_action(), "granite");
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
            _ => unreachable!(),
        }
        self.step += 1;
        if self.step == 20 {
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

struct Offscreen(Rc<slint::platform::software_renderer::MinimalSoftwareWindow>);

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
