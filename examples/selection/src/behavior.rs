use slint::platform::{update_timers_and_animations, Key, PointerEventButton, WindowEvent};
use slint::{ComponentHandle, LogicalPosition, Model, SharedString, VecModel};
use std::fmt::Write as _;
use std::path::Path;

use crate::SelectionBehavior;

struct Driver {
    view: SelectionBehavior,
}

impl Driver {
    fn dispatch(&self, event: WindowEvent) {
        self.view.window().dispatch_event(event);
        for _ in 0..3 {
            update_timers_and_animations();
        }
    }

    fn key(&self, key: impl Into<SharedString>) {
        let text = key.into();
        self.dispatch(WindowEvent::KeyPressed { text: text.clone() });
        self.dispatch(WindowEvent::KeyReleased { text });
    }

    fn back_tab(&self) {
        self.dispatch(WindowEvent::KeyPressed {
            text: Key::Shift.into(),
        });
        self.key(Key::Tab);
        self.dispatch(WindowEvent::KeyReleased {
            text: Key::Shift.into(),
        });
    }

    fn click(&self, x: f32, y: f32) {
        let position = LogicalPosition::new(x, y);
        self.dispatch(WindowEvent::PointerMoved { position });
        self.dispatch(WindowEvent::PointerPressed {
            position,
            button: PointerEventButton::Left,
        });
        self.dispatch(WindowEvent::PointerReleased {
            position,
            button: PointerEventButton::Left,
        });
    }

    fn arrow(&self, key: Key, expected: &str) {
        self.key(key);
        assert_eq!(self.view.get_radio_focused(), expected);
        assert_eq!(self.view.get_selected_value(), expected);
    }

    fn checked_values(&self, expected: &[&str]) {
        let actual: Vec<_> = self.view.get_checked_values().iter().collect();
        assert_eq!(actual, expected);
    }
}

pub fn run(artifact: Option<&Path>) -> Result<(), slint::PlatformError> {
    let driver = Driver {
        view: SelectionBehavior::new()?,
    };
    let view = &driver.view;
    view.show()?;
    driver.dispatch(WindowEvent::WindowActiveChanged(true));

    view.invoke_focus_before();
    driver.key(Key::Tab);
    assert!(view.get_checkbox_focused());
    assert!(view.get_mixed());
    driver.key(Key::Return);
    assert!(!view.get_checked());
    driver.dispatch(WindowEvent::KeyPressed { text: " ".into() });
    driver.dispatch(WindowEvent::KeyPressRepeated { text: " ".into() });
    assert!(!view.get_checked());
    driver.dispatch(WindowEvent::KeyReleased { text: " ".into() });
    assert!(view.get_checked());
    assert!(view.get_mixed());
    assert_eq!(view.get_checkbox_changes(), 1);
    driver.click(83.0, 37.0);
    assert!(!view.get_checked());
    assert_eq!(view.get_checkbox_changes(), 2);
    view.set_checked(true);
    view.set_mixed(false);
    assert_eq!(view.get_checkbox_changes(), 2);
    driver.dispatch(WindowEvent::KeyPressed { text: " ".into() });
    view.set_checkbox_enabled(false);
    update_timers_and_animations();
    driver.dispatch(WindowEvent::KeyReleased { text: " ".into() });
    assert!(view.get_checked());
    assert_eq!(view.get_checkbox_changes(), 2);
    view.set_checkbox_enabled(true);
    driver.click(83.0, 37.0);
    assert!(!view.get_checked());

    view.invoke_focus_switch();
    let selected_boxes = || {
        view.get_checked_values()
            .iter()
            .map(|value| value.to_string())
            .collect::<Vec<_>>()
            .join(",")
    };
    assert!(view.get_switch_focused());
    driver.key(Key::Return);
    assert!(!view.get_switched());
    driver.key(" ");
    assert!(view.get_switched());
    let position = LogicalPosition::new(80.0, 73.0);
    driver.dispatch(WindowEvent::PointerMoved { position });
    driver.dispatch(WindowEvent::PointerPressed {
        position,
        button: PointerEventButton::Left,
    });
    let outside = LogicalPosition::new(200.0, 90.0);
    driver.dispatch(WindowEvent::PointerMoved { position: outside });
    driver.dispatch(WindowEvent::PointerReleased {
        position: outside,
        button: PointerEventButton::Left,
    });
    assert!(view.get_switched());
    view.set_read_only(true);
    driver.key(" ");
    driver.click(80.0, 73.0);
    assert!(view.get_switched());
    assert_eq!(view.get_switch_changes(), 1);
    view.set_read_only(false);

    view.invoke_focus_switch();
    driver.key(Key::Tab);
    driver.key(Key::RightArrow);
    driver.key(" ");
    driver.checked_values(&["a"]);
    let first_boxes = selected_boxes();
    driver.key(Key::Tab);
    driver.key(" ");
    driver.checked_values(&["a", "c"]);
    let second_boxes = selected_boxes();
    driver.key(" ");
    driver.checked_values(&["a"]);
    driver.key(Key::Tab);
    driver.key(" ");
    driver.checked_values(&["a", "d"]);
    assert_eq!(view.get_boxes_changes(), 4);

    driver.key(Key::Tab);
    assert_eq!(view.get_radio_focused(), "a");
    let radio_entry = view.get_radio_focused();
    driver.key(Key::Return);
    assert_eq!(view.get_selected_value(), "a");
    driver.key(" ");
    assert_eq!(view.get_radio_changes(), 1);
    let mut radio_arrows = Vec::new();
    for (key, expected) in [
        (Key::RightArrow, "c"),
        (Key::DownArrow, "d"),
        (Key::UpArrow, "c"),
        (Key::LeftArrow, "a"),
        (Key::UpArrow, "d"),
    ] {
        driver.arrow(key, expected);
        radio_arrows.push(view.get_radio_focused().to_string());
    }
    driver.arrow(Key::DownArrow, "a");
    driver.arrow(Key::UpArrow, "d");
    driver.key(Key::Home);
    assert_eq!(view.get_radio_focused(), "d");
    driver.key(Key::Tab);
    assert!(view.get_after_focused());
    driver.back_tab();
    assert_eq!(view.get_radio_focused(), "d");
    let radio_selected_entry = view.get_radio_focused();
    view.set_read_only(true);
    driver.key(Key::DownArrow);
    assert_eq!(view.get_radio_focused(), "a");
    assert_eq!(view.get_selected_value(), "d");
    view.set_read_only(false);

    view.set_selected_value("".into());
    view.invoke_focus_after();
    update_timers_and_animations();
    driver.back_tab();
    assert_eq!(view.get_radio_focused(), "d");
    let radio_reverse_entry = view.get_radio_focused();
    driver.key(Key::Tab);
    assert!(view.get_after_focused());

    let mut radio_read_only = String::new();
    for (direction, rtl) in [("ltr", false), ("rtl", true)] {
        for (orientation, horizontal) in [("vertical", false), ("horizontal", true)] {
            view.set_horizontal(horizontal);
            view.set_right_to_left(rtl);
            view.set_selected_value("d".into());
            view.invoke_focus_after();
            driver.back_tab();
            view.set_read_only(true);
            let before = view.get_selected_value();
            let start = view.get_radio_focused();
            driver.key(Key::DownArrow);
            let focus = view.get_radio_focused();
            let after = view.get_selected_value();
            assert_eq!(
                [
                    before.as_str(),
                    start.as_str(),
                    focus.as_str(),
                    after.as_str()
                ],
                ["d", "d", "a", "d"],
                "{direction}-{orientation}"
            );
            writeln!(
                radio_read_only,
                "RadioReadOnly/{direction}-{orientation}\t{before}\t{start}\t{focus}\t{after}"
            )
            .unwrap();
            view.set_read_only(false);
        }
    }
    view.set_selected_value("".into());
    view.invoke_focus_after();
    view.set_horizontal(true);
    view.set_right_to_left(true);
    driver.back_tab();
    driver.arrow(Key::LeftArrow, "a");
    driver.arrow(Key::RightArrow, "d");
    driver.arrow(Key::DownArrow, "a");
    view.set_horizontal(false);
    driver.arrow(Key::RightArrow, "c");
    driver.dispatch(WindowEvent::KeyPressed {
        text: Key::DownArrow.into(),
    });
    assert_eq!(view.get_selected_value(), "d");
    driver.dispatch(WindowEvent::KeyPressRepeated {
        text: Key::DownArrow.into(),
    });
    assert_eq!(view.get_selected_value(), "a");
    driver.dispatch(WindowEvent::KeyReleased {
        text: Key::DownArrow.into(),
    });
    driver.arrow(Key::RightArrow, "c");

    let mut rows: Vec<_> = view.get_options().iter().collect();
    rows.reverse();
    view.set_options(VecModel::from_slice(&rows));
    update_timers_and_animations();
    assert_eq!(view.get_selected_value(), "c");
    assert_eq!(view.get_radio_focused(), "c");
    driver.checked_values(&["a", "d"]);
    view.invoke_focus_switch();
    driver.key(Key::Tab);
    driver.key(" ");
    driver.checked_values(&["a"]);
    driver.key(Key::Tab);
    driver.key(" ");
    driver.checked_values(&["a", "c"]);
    assert_eq!(view.get_boxes_changes(), 6);
    view.invoke_focus_after();
    driver.back_tab();
    assert_eq!(view.get_radio_focused(), "c");
    let remaining: Vec<_> = rows
        .iter()
        .filter(|row| row.key == "a" || row.key == "d")
        .cloned()
        .collect();
    view.set_options(VecModel::from_slice(&remaining));
    update_timers_and_animations();
    view.invoke_focus_after();
    view.set_options(VecModel::from_slice(&rows));
    update_timers_and_animations();
    assert!(view.get_after_focused());
    for row in &mut rows {
        row.disabled = true;
    }
    view.set_options(VecModel::from_slice(&rows));
    view.set_selected_value("".into());
    update_timers_and_animations();
    view.invoke_focus_after();
    driver.back_tab();
    assert!(view.get_switch_focused());
    assert_eq!(view.get_selected_value(), "");
    driver.checked_values(&["a", "c"]);
    view.hide()?;
    if let Some(artifact) = artifact {
        std::fs::write(
            artifact,
            format!(
                "CheckboxGroup\t{first_boxes}\t{second_boxes}\nRadioGroup\t{radio_entry}\t{}\t{radio_selected_entry}\t{radio_reverse_entry}\n{radio_read_only}",
                radio_arrows.join(",")
            ),
        )
        .map_err(|error| error.to_string())?;
    }
    println!("Selection behavior passed on winit with the software renderer.");
    Ok(())
}
