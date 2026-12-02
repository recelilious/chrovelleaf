use crate::{Example, TabEntry};
use i_slint_backend_testing::{AccessibleRole, ElementHandle};
use slint::platform::{Key, PointerEventButton, WindowEvent};
use slint::{ComponentHandle, LogicalPosition, Model, SharedString};
use std::fs::{self, File};
use std::io::BufWriter;
use std::path::Path;
use std::rc::Rc;
use std::time::Duration;

const LEFT: PointerEventButton = PointerEventButton::Left;

fn has_child(parent: Option<&ElementHandle>, name: &str, role: AccessibleRole) -> bool {
    parent.is_some_and(|node| {
        node.query_descendants()
            .match_accessible_label(name)
            .find_all()
            .into_iter()
            .any(|child| child.accessible_role() == Some(role))
    })
}

struct Trace<'a> {
    app: Example,
    simulated: bool,
    output: Option<&'a Path>,
    theme: &'static str,
}

impl Trace<'_> {
    fn send(&self, event: WindowEvent) {
        self.app.window().dispatch_event(event);
        self.advance(0);
    }

    fn advance(&self, millis: u64) {
        self.update();
        let duration = Duration::from_millis(millis);
        if self.simulated {
            i_slint_backend_testing::mock_elapsed_time(duration);
        } else if millis > 0 {
            std::thread::sleep(duration);
        }
        self.update();
    }

    fn update(&self) {
        // Changed callbacks, layout and animation reads can schedule another zero-delay update.
        for _ in 0..4 {
            slint::platform::update_timers_and_animations();
            let _ = self.app.get_focused_tab();
            let _ = self.app.get_indicator_width();
            let _ = self.app.get_panel_height();
        }
    }

    fn down(&self, key: Key) {
        self.send(WindowEvent::KeyPressed { text: key.into() });
    }
    fn up(&self, key: Key) {
        self.send(WindowEvent::KeyReleased { text: key.into() });
    }
    fn key(&self, key: Key) {
        self.down(key);
        self.up(key);
    }

    fn position(&self) -> LogicalPosition {
        LogicalPosition::new(self.app.get_title_x() + 50., self.app.get_title_y() + 16.)
    }

    fn pointer_down(&self, position: LogicalPosition) {
        self.send(WindowEvent::PointerMoved { position });
        self.send(WindowEvent::PointerPressed {
            position,
            button: LEFT,
        });
    }

    fn pointer_up(&self, position: LogicalPosition) {
        self.send(WindowEvent::PointerMoved { position });
        self.send(WindowEvent::PointerReleased {
            position,
            button: LEFT,
        });
    }

    fn keys(&self) -> Vec<SharedString> {
        self.app
            .get_expanded_keys()
            .split('|')
            .filter(|key| !key.is_empty())
            .map(Into::into)
            .collect()
    }

    fn node(&self, name: &str, role: AccessibleRole) -> Option<ElementHandle> {
        ElementHandle::find_by_accessible_label(&self.app, name)
            .find(|node| node.accessible_role() == Some(role))
    }

    fn focus(&self) -> &str {
        if self.app.get_disclosure_focused() {
            "Settings"
        } else if self.app.get_inside_focused() {
            "inside"
        } else if self.app.get_sibling_focused() {
            "sibling"
        } else if self.app.get_first_focused() {
            "Row A"
        } else if self.app.get_last_focused() {
            "Row C"
        } else if self.app.get_history_focused() {
            "history"
        } else if self.app.get_overview_panel_focused() {
            "Overview body"
        } else if self.app.get_after_focused() {
            "after"
        } else {
            match self.app.get_focused_tab().as_str() {
                "a" => "Overview",
                "b" => "Details",
                "c" => "History",
                _ => "",
            }
        }
    }

    fn step(&self, name: &str) {
        let rows = self
            .keys()
            .iter()
            .map(|key| {
                if key.as_str() == "a" {
                    "Row A"
                } else {
                    "Row C"
                }
            })
            .collect::<Vec<_>>()
            .join(",");
        let selected = match self.app.get_effective_key().as_str() {
            "a" => "Overview",
            "b" => "Details",
            "c" => "History",
            _ => "",
        };
        println!(
            "state\t{}\t{name}\t{}\t{rows}\t{selected}\t{}\t{}",
            self.theme,
            self.app.get_expanded(),
            self.focus(),
            self.app.get_events()
        );
        self.parts(name);
    }

    fn parts(&self, step: &str) {
        let app = &self.app;
        let disclosure = self.node("Settings", AccessibleRole::Button).unwrap();
        let disclosure_group = self.node("Settings", AccessibleRole::Groupbox);
        let input = has_child(
            disclosure_group.as_ref(),
            "Inside",
            AccessibleRole::TextInput,
        );
        let list = self.node("Sections", AccessibleRole::TabList).unwrap();
        let accordion = [
            ("Row A", "Body A"),
            ("Row B", "Body B"),
            ("Row C", "Body C"),
        ]
        .map(|(name, body)| {
            let title = self.node(name, AccessibleRole::Button).unwrap();
            let group = self.node(name, AccessibleRole::Groupbox);
            format!(
                "{},{},{},{}",
                title.accessible_enabled().unwrap(),
                title.accessible_expanded().unwrap(),
                group.is_some(),
                has_child(group.as_ref(), body, AccessibleRole::Text)
            )
        });
        let tabs = ["Overview", "Details", "History"].map(|name| {
            let tab = self.node(name, AccessibleRole::Tab).unwrap();
            format!(
                "{},{},{},{}",
                tab.accessible_enabled().unwrap(),
                tab.accessible_item_selected().unwrap(),
                tab.accessible_item_index().unwrap(),
                self.node(name, AccessibleRole::TabPanel).is_some()
            )
        });
        let overview = has_child(
            self.node("Overview", AccessibleRole::TabPanel).as_ref(),
            "Overview body",
            AccessibleRole::Text,
        );
        let history = has_child(
            self.node("History", AccessibleRole::TabPanel).as_ref(),
            "History action",
            AccessibleRole::Button,
        );
        println!(
            "parts\t{}\t{step}\t{}\t{}\t{}\t{}\t{}\t{}\t{}\t{}\t{}\t{}\t{overview},{history}\t{:?}\t{}\t{}\t{}",
            self.theme, disclosure.accessible_expanded().unwrap(), disclosure_group.is_some(), input,
            app.get_disclosure_height(), app.get_panel_height(), app.get_header_gap(), app.get_header_center_offset(),
            app.get_expanded_keys(), app.get_accordion_commits(), accordion.join(";"),
            list.accessible_orientation().unwrap(), list.accessible_item_count().unwrap(),
            app.get_effective_key(), tabs.join(";")
        );
    }

    fn snapshot(&self, step: &str) {
        let app = &self.app;
        println!(
            "bounds\t{}\t{step}\t{}\t{}\t{}\t{}\t{}\t{}\t{}\t{}\t{}\t{}\t{}",
            self.theme,
            app.get_title_x(),
            app.get_title_y(),
            app.get_title_width(),
            app.get_title_height(),
            app.get_panel_height(),
            app.get_tabs_x(),
            app.get_tabs_y(),
            app.get_indicator_x(),
            app.get_indicator_y(),
            app.get_indicator_width(),
            app.get_indicator_height()
        );
        if let Some(directory) = self.output {
            let pixels = app.window().take_snapshot().unwrap();
            let file = File::create(directory.join(format!("{}-{step}.png", self.theme))).unwrap();
            let mut encoder =
                png::Encoder::new(BufWriter::new(file), pixels.width(), pixels.height());
            encoder.set_color(png::ColorType::Rgba);
            encoder.set_depth(png::BitDepth::Eight);
            encoder
                .write_header()
                .unwrap()
                .write_image_data(pixels.as_bytes())
                .unwrap();
        }
    }
}

fn disclosure(t: &Trace<'_>) {
    let app = &t.app;
    let trigger = t.node("Settings", AccessibleRole::Button).unwrap();
    assert_eq!(trigger.accessible_expanded(), Some(false));
    assert!(t.node("Settings", AccessibleRole::Groupbox).is_none());
    assert!(t.node("Inside", AccessibleRole::TextInput).is_none());
    t.step("initial");
    t.snapshot("idle");

    let position = t.position();
    let outside = LogicalPosition::new(475., 40.);
    t.send(WindowEvent::PointerMoved { position });
    t.advance(170);
    t.snapshot("hover");
    t.pointer_down(position);
    assert!(!app.get_expanded());
    assert!(!app.get_disclosure_focus_visible());
    t.step("disclosure-mouse-down");
    t.advance(170);
    t.snapshot("pressed");
    t.pointer_up(outside);
    assert!(!app.get_expanded());
    t.step("disclosure-mouse-cancel");
    t.pointer_down(position);
    t.pointer_up(position);
    assert!(app.get_expanded());
    t.step("disclosure-mouse-release");
    t.advance(170);
    let height = app.get_panel_height();
    assert!(
        height > 24. && t.node("Settings", AccessibleRole::Groupbox).is_some(),
        "open {height}"
    );
    assert_eq!(trigger.accessible_expanded(), Some(true));
    t.step("disclosure-open-settled");
    t.snapshot("expanded");

    app.invoke_focus_inside();
    assert!(app.get_inside_focused());
    t.step("disclosure-open-child-focused");
    let events = app.get_events();
    app.set_expanded(false);
    t.advance(170);
    assert_eq!(app.get_events(), events);
    assert_eq!(app.get_panel_height(), 0.);
    assert!(t.node("Inside", AccessibleRole::TextInput).is_none());
    t.step("disclosure-host-collapse");

    app.invoke_focus_before();
    t.key(Key::Tab);
    assert!(app.get_disclosure_focus_visible());
    t.advance(170);
    t.snapshot("focus");
    t.down(Key::Return);
    assert!(app.get_expanded());
    t.step("disclosure-enter-down");
    t.send(WindowEvent::KeyPressRepeated {
        text: Key::Return.into(),
    });
    t.step("disclosure-enter-repeat");
    t.up(Key::Return);
    t.step("disclosure-enter-up");
    assert_eq!(app.get_events().as_str(), "d+ d+ ");
    t.key(Key::Space);
    assert!(!app.get_expanded());
    t.advance(170);
    t.step("disclosure-space");

    t.key(Key::Tab);
    t.key(Key::Space);
    assert!(app.get_events().ends_with("help "));
    t.advance(170);
    t.step("disclosure-sibling");

    app.set_disclosure_enabled(false);
    t.advance(0);
    trigger.invoke_accessible_default_action();
    assert!(!app.get_expanded());
    assert_eq!(trigger.accessible_enabled(), Some(false));
    app.set_disclosure_enabled(true);
    t.advance(0);
    trigger.invoke_accessible_default_action();
    t.advance(170);
    assert!(app.get_expanded());
    app.set_growing(true);
    t.advance(170);
    let grown_height = app.get_panel_height();
    assert!(grown_height > height);
    t.snapshot("grown");
    app.set_expanded(false);
    t.advance(170);

    app.set_expanded(true);
    t.advance(0);
    t.advance(60);
    let opening = app.get_panel_height();
    app.set_expanded(false);
    t.advance(0);
    t.advance(25);
    let reversing = app.get_panel_height();
    if t.simulated {
        assert!(
            opening > 0. && opening < grown_height,
            "intermediate panel height {opening}"
        );
        assert!(
            reversing > 0. && reversing < opening * 0.75,
            "shortened reversal from {opening} to {reversing}"
        );
    }
    t.advance(170);
    assert_eq!(app.get_panel_height(), 0.);
    println!("panel-motion\t{}\t{opening}\t{reversing}", t.theme);
}

fn accordion(t: &Trace<'_>) {
    t.app.invoke_focus_first();
    t.key(Key::DownArrow);
    assert_eq!(t.focus(), "Row A");
    t.step("accordion-arrow");
    t.key(Key::Return);
    assert_eq!(t.keys(), ["a"]);
    t.advance(170);
    t.step("accordion-first");
    t.key(Key::Tab);
    assert_eq!(t.focus(), "Row C");
    t.step("accordion-tab-skips-disabled");
    t.key(Key::Space);
    assert_eq!(t.keys(), ["c"]);
    t.advance(170);
    t.step("accordion-third");
    let disabled = t.node("Row B", AccessibleRole::Button).unwrap();
    let origin = disabled.absolute_position();
    let position = LogicalPosition::new(origin.x + 30., origin.y + disabled.size().height / 2.);
    let events = t.app.get_events();
    t.pointer_down(position);
    t.pointer_up(position);
    assert_eq!(t.app.get_events(), events);
    t.step("accordion-disabled-pointer");
}

fn tabs(t: &Trace<'_>) {
    let app = &t.app;
    let group = t.node("Sections", AccessibleRole::TabList).unwrap();
    assert_eq!(group.accessible_item_count(), Some(3));
    assert_eq!(
        t.node("Details", AccessibleRole::Tab)
            .unwrap()
            .accessible_enabled(),
        Some(false)
    );
    assert_eq!(
        t.node("Overview", AccessibleRole::Tab)
            .unwrap()
            .accessible_item_selected(),
        Some(true)
    );
    assert!(t.node("History", AccessibleRole::TabPanel).is_none());

    t.key(Key::Tab);
    assert_eq!(t.focus(), "Overview");
    t.key(Key::RightArrow);
    assert_eq!(app.get_effective_key().as_str(), "c");
    assert_eq!(t.focus(), "History");
    t.step("tabs-right-skips-disabled");
    t.key(Key::RightArrow);
    assert_eq!(app.get_effective_key().as_str(), "a");
    t.step("tabs-right-wrap");
    t.key(Key::End);
    assert_eq!(app.get_effective_key().as_str(), "c");
    t.step("tabs-end");
    t.key(Key::Tab);
    assert!(app.get_history_focused());
    t.step("tabs-panel-child");
    t.down(Key::Shift);
    t.key(Key::Tab);
    t.up(Key::Shift);
    t.key(Key::Home);
    assert_eq!(app.get_effective_key().as_str(), "a");
    t.step("tabs-home");
    t.key(Key::Tab);
    assert!(app.get_overview_panel_focused());
    t.step("tabs-panel-stop");
    t.key(Key::Tab);
    assert!(app.get_after_focused());

    t.advance(240);
    assert_eq!(app.get_indicator_height(), 2.);
    assert!(app.get_indicator_width() > 0., "marker has a target");
    let start = app.get_indicator_x();
    let position = LogicalPosition::new(app.get_tabs_x() + 190., app.get_tabs_y() + 20.);
    t.pointer_down(position);
    assert_eq!(app.get_effective_key().as_str(), "c");
    t.step("tabs-mouse-down");
    t.advance(60);
    let intermediate = app.get_indicator_x();
    t.snapshot("indicator-moving");
    t.pointer_up(LogicalPosition::new(475., 40.));
    assert_eq!(app.get_effective_key().as_str(), "c");
    t.step("tabs-mouse-cancel");

    app.set_selected_key("a".into());
    t.advance(0);
    t.advance(35);
    t.snapshot("indicator-reversed");
    if t.simulated {
        assert!(
            intermediate > start,
            "indicator moves from {start} to {intermediate}"
        );
        assert!(app.get_indicator_x() < intermediate);
    }
    app.set_selected_key("c".into());
    t.advance(0);
    t.advance(240);
    t.snapshot("indicator-settled");
    t.step("tabs-host-selection");
    let reversed: Vec<TabEntry> = app
        .get_entries()
        .iter()
        .collect::<Vec<_>>()
        .into_iter()
        .rev()
        .collect();
    app.set_entries(slint::ModelRc::new(slint::VecModel::from(reversed)));
    t.advance(240);
    assert_eq!(app.get_effective_key().as_str(), "c");
    assert_eq!(t.focus(), "History");
    t.step("tabs-reorder");
}

fn tabs_model_changes(simulated: bool) {
    let app = Example::new().unwrap();
    app.set_manual(true);
    app.set_reduced_motion(true);
    app.set_tab_disabled_keys("".into());
    app.set_selected_key("a".into());
    if !simulated {
        app.show().unwrap();
    }
    let t = Trace {
        app,
        simulated,
        output: None,
        theme: "model-changes",
    };
    let tab = |key: &str| TabEntry {
        key: key.into(),
        label: key.into(),
        ..TabEntry::default()
    };
    let replace = |keys: &[&str]| {
        let model = Rc::new(slint::VecModel::from(
            keys.iter().map(|key| tab(key)).collect::<Vec<_>>(),
        ));
        t.app.set_entries(model.clone().into());
        model
    };
    let focused = |expected: &str| assert_eq!(t.app.get_focused_tab().as_str(), expected);
    let listener = |previous: &str, expected: &str| {
        let events = t.app.get_tab_focus_events();
        assert_eq!(
            events.strip_prefix(previous),
            Some(expected),
            "focus listener got {events}"
        );
    };

    replace(&["a", "b", "c"]);
    t.advance(0);
    t.app.invoke_focus_first();
    t.key(Key::Tab);
    t.key(Key::Tab);
    t.key(Key::RightArrow);
    focused("b");

    let previous = t.app.get_tab_focus_events();
    replace(&["c", "a", "b"]);
    t.key(Key::RightArrow);
    focused("c");
    listener(&previous, "<c>");

    let previous = t.app.get_tab_focus_events();
    let model = replace(&["a", "b"]);
    t.advance(0);
    focused("a");
    listener(&previous, "<a>");
    t.key(Key::RightArrow);
    focused("b");

    let previous = t.app.get_tab_focus_events();
    model.set_row_data(1, tab("x"));
    t.advance(0);
    focused("a");
    listener(&previous, "<a>");
    t.key(Key::RightArrow);
    focused("x");

    let previous = t.app.get_tab_focus_events();
    replace(&["a", "x", "b"]);
    t.advance(0);
    focused("x");
    listener(&previous, "");
    replace(&["x", "a", "b"]);
    t.key(Key::RightArrow);
    focused("a");
    t.key(Key::LeftArrow);
    focused("x");

    let previous = t.app.get_tab_focus_events();
    replace(&["a", "b"]);
    t.key(Key::RightArrow);
    focused("b");
    listener(&previous, "<a><b>");

    let model = replace(&["a", "b"]);
    t.advance(0);
    t.key(Key::LeftArrow);
    focused("a");
    let previous = t.app.get_tab_focus_events();
    model.set_row_data(0, tab("x"));
    t.advance(0);
    focused("x");
    listener(&previous, "<x>");
    t.key(Key::RightArrow);
    focused("b");

    let previous = t.app.get_tab_focus_events();
    model.remove(1);
    t.advance(0);
    focused("x");
    listener(&previous, "<x>");
    model.remove(0);
    t.advance(0);
    focused("");
    assert_eq!(t.app.get_effective_key().as_str(), "");
    assert_eq!(t.app.get_selected_key().as_str(), "a");
    assert!(
        t.app.get_events().is_empty(),
        "manual navigation must not commit selection"
    );
    println!("tab-model-changes\tpassed");
}

pub fn run(simulated: bool, output: Option<&Path>) {
    for theme in PROFILES {
        let app = Example::new().unwrap();
        configure(&app, theme);
        if !simulated {
            app.show().unwrap();
        }
        run_profile(app, simulated, output, theme);
    }
    tabs_model_changes(simulated);
}

pub const PROFILES: &[&str] = &["light", "dark", "manual", "rtl", "vertical", "multiple"];

pub fn configure(app: &Example, theme: &str) {
    app.set_dark(theme == "dark");
    app.set_manual(theme == "manual");
    app.set_rtl(theme == "rtl");
    app.set_vertical(theme == "vertical");
    app.set_multiple(theme == "multiple");
    app.set_reduced_motion(theme != "light" && theme != "dark");
}

pub fn run_profile(app: Example, simulated: bool, output: Option<&Path>, theme: &'static str) {
    if let Some(directory) = output {
        fs::create_dir_all(directory).unwrap();
    }
    let t = Trace {
        app,
        simulated,
        output,
        theme,
    };
    t.advance(240);
    println!("scale\t{theme}\t{}", t.app.window().scale_factor());
    if theme == "light" || theme == "dark" {
        disclosure(&t);
        accordion(&t);
        tabs(&t);
    } else if theme == "multiple" {
        t.app.invoke_focus_first();
        t.key(Key::Return);
        t.key(Key::Tab);
        t.key(Key::Space);
        assert_eq!(t.keys(), ["a", "c"]);
        t.step("multiple");
    } else {
        t.app.invoke_focus_first();
        t.key(Key::Tab);
        t.key(Key::Tab);
        assert_eq!(t.focus(), "Overview");
        t.key(match theme {
            "rtl" => Key::LeftArrow,
            "vertical" => Key::DownArrow,
            _ => Key::RightArrow,
        });
        assert_eq!(t.focus(), "History");
        assert_eq!(
            t.app.get_effective_key().as_str(),
            if theme == "manual" { "a" } else { "c" }
        );
        t.step("move");
        t.down(Key::Space);
        assert_eq!(t.app.get_effective_key().as_str(), "c");
        t.step("space-down");
        t.up(Key::Space);
        t.snapshot("reduced");
    }
}
