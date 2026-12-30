use crate::{StandaloneTabExample, TabEntry, TabsOverflowExample};
use i_slint_backend_testing::{AccessibleRole, ElementHandle, ElementRoot};
use slint::platform::{Key, PointerEventButton, WindowEvent};
use slint::{ComponentHandle, Model, ModelRc, Timer, TimerMode, VecModel};
use std::fs::{self, File};
use std::io::{BufWriter, Write};
use std::path::PathBuf;
use std::rc::Rc;
use std::time::Duration;

struct Trace<W: Write> {
    app: TabsOverflowExample,
    output: W,
}

pub fn run_dynamic_titles() -> Result<(), slint::PlatformError> {
    i_slint_backend_testing::init_no_event_loop();
    for compact in [false, true] {
        let app = TabsOverflowExample::new()?;
        app.set_tab_width(310.);
        app.set_selected_key("a".into());
        app.set_compact(compact);
        app.set_demo(true);
        app.set_manual(true);
        app.show()?;
        let trace = Trace {
            app,
            output: std::io::sink(),
        };
        trace.dynamic_titles();
        trace.app.hide()?;
        let density = if compact { "compact" } else { "regular" };
        println!("tabs-dynamic-titles\t{density}\tpassed");
    }
    Ok(())
}

pub fn check_standalone_tab() -> Result<(), slint::PlatformError> {
    let app = StandaloneTabExample::new()?;
    let tabs = app
        .root_element()
        .query_descendants()
        .match_accessible_role(AccessibleRole::Tab)
        .find_all();
    assert_eq!(tabs.len(), 3);
    assert_eq!(
        tabs.iter()
            .map(|tab| tab.accessible_label().unwrap().to_string())
            .collect::<Vec<_>>(),
        ["Named tab", "Override tab", "Disabled tab"]
    );
    assert_eq!(tabs[2].accessible_enabled(), Some(false));
    tabs[2].invoke_accessible_default_action();
    assert_eq!(app.get_activations(), 0);
    tabs[1].invoke_accessible_default_action();
    assert_eq!(app.get_activations(), 1);
    assert!(app.get_override_focused());
    println!("standalone-tab-accessible-label\tpassed");
    Ok(())
}

pub fn run_reader(directory: PathBuf) -> Result<(), slint::PlatformError> {
    let app = TabsOverflowExample::new()?;
    app.set_demo(true);
    app.set_selected_key("a".into());
    let app_handle = app.as_weak();
    let request = directory.join("tabs-request");
    let timer = Timer::default();
    timer.start(TimerMode::Repeated, Duration::from_millis(20), move || {
        let Ok(instruction) = fs::read_to_string(&request) else {
            return;
        };
        fs::remove_file(&request).unwrap();
        let Some(app) = app_handle.upgrade() else { return };
        match instruction.trim() {
            "narrow" => app.set_tab_width(110.),
            "wide" => app.set_tab_width(320.),
            "rename" | "restore" => {
                let label = if instruction.trim() == "rename" { "Summary" } else { "Overview" };
                let entries = app.get_entries();
                let mut rows: Vec<_> = entries.iter().collect();
                rows[0].label = label.into();
                app.set_entries(ModelRc::new(VecModel::from(rows)));
            }
            "stop" => slint::quit_event_loop().unwrap(),
            step => {
                // The session protocol only supplies ASCII fixture step IDs and draft text.
                println!("{{\"event\":\"sample\",\"step\":{step:?},\"compact\":{},\"key\":{:?},\"panel\":{:?},\"draft\":{:?},\"commits\":{:?}}}",
                    app.get_collapsed(), app.get_selected_key().as_str(), app.get_panel_name().as_str(),
                    app.get_draft_snapshot().as_str(), app.get_commits().as_str());
            }
        }
    });
    println!(
        "{{\"event\":\"native-ready\",\"processId\":{}}}",
        std::process::id()
    );
    app.run()
}

fn tap_key(app: &TabsOverflowExample, key: Key, pump: impl Fn()) {
    app.window()
        .dispatch_event(WindowEvent::KeyPressed { text: key.into() });
    pump();
    app.window()
        .dispatch_event(WindowEvent::KeyReleased { text: key.into() });
    pump();
}

impl<W: Write> Trace<W> {
    fn dynamic_titles(&self) {
        const LONG: &str = "Overview with a very long title for the current historical records";
        const FONT_PROBE: &str = "iiiiiiiiiiiiiiiiiiiiii";
        let order = [0, 1, 2];
        let short = self.app.get_entries().iter().collect::<Vec<_>>();
        let short_label = short[0].label.as_str();
        let mut long = short.clone();
        long[0].label = LONG.into();

        let entries = self.replace(&short, &order);
        self.expect_title_state("initial", "strip", short_label);
        entries.set_row_data(0, long[0].clone());
        self.expect_title_state("default mutation", "strip", LONG);
        entries.set_row_data(0, short[0].clone());
        self.replace(&long, &order);
        self.expect_title_state("default replacement", "strip", LONG);

        let entries = self.replace(&short, &order);
        self.app.invoke_enable_title_remeasurement();
        self.app.invoke_focus_draft();
        entries.set_row_data(0, long[0].clone());
        self.expect_title_state("title grows in place", "picker", LONG);
        assert!(self.app.get_draft_snapshot().ends_with("|true"));
        self.tab_from_before();
        assert_eq!(self.app.get_focused(), "picker");
        self.key(Key::Tab);
        assert!(self.app.get_draft_snapshot().ends_with("|true"));

        self.replace(&short, &order);
        self.expect_title_state("replacement shrinks title", "strip", short_label);
        assert!(self.app.get_draft_snapshot().ends_with("|true"));
        self.tab_from_before();
        assert_eq!(self.app.get_focused(), "a");
        self.key(Key::RightArrow);
        assert_eq!(self.app.get_focused(), "c");
        self.app.invoke_focus_draft();

        let entries = self.replace(&long, &order);
        self.expect_title_state("replacement grows title", "picker", LONG);
        assert!(self.app.get_draft_snapshot().ends_with("|true"));
        entries.set_row_data(0, short[0].clone());
        self.expect_title_state("title shrinks in replacement model", "strip", short_label);
        assert!(self.app.get_draft_snapshot().ends_with("|true"));

        // The narrow letters fit in Arial. The same labels overflow in Courier New.
        let mut font_probe = short[0].clone();
        font_probe.label = FONT_PROBE.into();
        entries.set_row_data(0, font_probe);
        self.expect_title_state("proportional font", "strip", FONT_PROBE);
        self.app.set_tab_font_family("Courier New".into());
        self.expect_title_state("monospace font", "picker", FONT_PROBE);
        self.app.set_tab_font_family("Arial".into());
        self.expect_title_state("proportional font restored", "strip", FONT_PROBE);
        assert!(self.app.get_draft_snapshot().ends_with("|true"));

        self.tab_from_before();
        assert_eq!(self.app.get_focused(), "a");
        let mut dirty = long[0].clone();
        dirty.label = format!("{LONG}  ●").into();
        entries.set_row_data(0, dirty.clone());
        self.expect_title_state("dirty focused title", "picker", dirty.label.as_str());
        assert_eq!(self.app.get_focused(), "picker");
        let mut renamed = short.clone();
        renamed[2].key = "replacement".into();
        self.replace(&renamed, &order);
        self.expect_title_state("new sibling key", "strip", short_label);
        assert_eq!(self.app.get_focused(), "a");
        let mut wide = renamed.clone();
        wide[0] = dirty.clone();
        self.replace(&wide, &order);
        self.expect_title_state("replace focused strip", "picker", dirty.label.as_str());
        assert_eq!(self.app.get_focused(), "picker");
        let entries = self.replace(&renamed, &order);
        self.expect_title_state("replace focused picker", "strip", short_label);
        assert_eq!(self.app.get_focused(), "a");
        self.key(Key::RightArrow);
        assert_eq!(self.app.get_focused(), "replacement");
        self.app.invoke_focus_draft();
        self.app.set_vertical(true);
        entries.set_row_data(0, long[0].clone());
        self.expect_title_state("long vertical title", "strip", LONG);
        self.app.set_vertical(false);
        self.expect_title_state("same title on horizontal return", "picker", LONG);
    }

    fn expect_title_state(&self, step: &str, mode: &str, selected_label: &str) {
        for elapsed in [0, 16, 250] {
            i_slint_backend_testing::mock_elapsed_time(Duration::from_millis(elapsed));
            self.pump();
            assert_eq!(self.mode(), mode, "header at {step}");
        }
        assert_eq!(self.app.get_tab_width(), 310., "fixed width at {step}");
        assert_eq!(self.app.get_selected_key(), "a", "selected key at {step}");
        assert_eq!(self.app.get_panel(), "a", "active panel at {step}");
        assert_eq!(self.app.get_commits(), "", "selection callbacks at {step}");
        let panel_name = if mode == "picker" {
            format!("Sections {selected_label}")
        } else {
            selected_label.to_owned()
        };
        assert_eq!(
            self.app.get_panel_name().as_str(),
            panel_name,
            "panel name at {step}"
        );
    }

    fn stateful_panel(&mut self) {
        self.app.invoke_focus_draft();
        for character in ["a", "b", "c"] {
            self.app.window().dispatch_event(WindowEvent::KeyPressed {
                text: character.into(),
            });
            self.app.window().dispatch_event(WindowEvent::KeyReleased {
                text: character.into(),
            });
        }
        self.key(Key::LeftArrow);
        for (step, width, name, collapsed) in [
            ("wide", 320., "Overview", false),
            ("narrow", 110., "Sections Overview", true),
            ("restored", 320., "Overview", false),
        ] {
            self.resize(width);
            let draft = self.app.get_draft_snapshot();
            assert_eq!(
                draft, "abc|2|3|true",
                "local text, caret, edit count and focus at {step}"
            );
            assert_eq!(self.app.get_collapsed(), collapsed);
            let panel = self
                .node(name, AccessibleRole::TabPanel)
                .expect("named stock panel");
            assert!(panel
                .query_descendants()
                .match_accessible_label("Draft field")
                .find_first()
                .is_some());
            writeln!(self.output, "{step}\t{draft}").unwrap();
        }
    }

    fn pump(&self) {
        for _ in 0..6 {
            slint::platform::update_timers_and_animations();
            let _ = self.app.get_collapsed();
            let _ = self.app.get_focused();
            let _ = self.app.get_panel();
        }
    }

    fn key(&self, key: Key) {
        tap_key(&self.app, key, || self.pump());
    }

    fn tab_from_before(&self) {
        self.app.invoke_focus_before();
        self.key(Key::Tab);
    }

    fn node(&self, label: &str, role: AccessibleRole) -> Option<ElementHandle> {
        ElementHandle::find_by_accessible_label(&self.app, label)
            .find(|node| node.accessible_role() == Some(role))
    }

    async fn click_option(&self, label: &str) {
        let node = self
            .node("Sections", AccessibleRole::List)
            .expect("open named picker list")
            .query_descendants()
            .match_accessible_role(AccessibleRole::ListItem)
            .match_accessible_label(label)
            .find_first()
            .expect("visible picker option");
        node.single_click(PointerEventButton::Left).await;
        self.pump();
    }

    fn resize(&self, width: f32) {
        self.app.set_tab_width(width);
        self.pump();
    }

    fn mode(&self) -> &'static str {
        let strip = self.node("Sections", AccessibleRole::TabList).is_some();
        let picker = self.node("Sections", AccessibleRole::Button).is_some();
        assert_ne!(
            strip,
            picker,
            "one accessible header at {}",
            self.app.get_tab_width()
        );
        assert_eq!(self.app.get_collapsed(), picker);
        if picker {
            "picker"
        } else {
            "strip"
        }
    }

    fn sample(&mut self, name: &str) {
        self.pump();
        let mode = self.mode();
        let panel_key = self.app.get_panel();
        let panel_name = self.app.get_panel_name();
        let panels = ElementHandle::find_by_accessible_label(&self.app, &panel_name)
            .filter(|node| {
                matches!(
                    node.accessible_role(),
                    Some(AccessibleRole::TabPanel | AccessibleRole::Groupbox)
                )
            })
            .collect::<Vec<_>>();
        assert_eq!(
            panels.len(),
            1,
            "only the active panel is exposed at {name}"
        );
        let panel_role = match panels[0].accessible_role() {
            Some(AccessibleRole::TabPanel) => "tabpanel",
            Some(AccessibleRole::Groupbox) => "group",
            _ => unreachable!(),
        };
        let panel_child = panel_key.as_str().to_uppercase();
        assert!(panels[0]
            .query_descendants()
            .match_accessible_label(&panel_child)
            .find_first()
            .is_some());
        let strip = self.strip();
        let trigger = self.node("Sections", AccessibleRole::Button);
        let expanded = trigger
            .as_ref()
            .and_then(ElementHandle::accessible_expanded)
            .unwrap_or(false);
        let (value, disabled, width, height) =
            trigger
                .as_ref()
                .map_or((String::new(), false, 0., 0.), |node| {
                    let size = node.size();
                    (
                        node.accessible_value().unwrap_or_default().to_string(),
                        node.accessible_enabled() == Some(false),
                        size.width,
                        size.height,
                    )
                });
        let list = self.node("Sections", AccessibleRole::List);
        assert_eq!(
            list.is_some(),
            expanded,
            "list is exposed only while open at {name}"
        );
        let focus = self.app.get_focused();
        let focus = if expanded && focus == "picker" {
            "list"
        } else {
            focus.as_str()
        };
        let (count, options) = list.map_or((0, String::new()), |list| {
            let count = list
                .accessible_item_count()
                .expect("picker list advertises its item count");
            let descendants = list
                .query_descendants()
                .match_accessible_role(AccessibleRole::ListItem)
                .find_all();
            assert_eq!(
                descendants.len(),
                count,
                "named list owns every option at {name}"
            );
            let entries = self.app.get_entries();
            assert_eq!(count, entries.row_count());
            let options = descendants
                .into_iter()
                .enumerate()
                .map(|(index, node)| {
                    assert_eq!(node.accessible_item_index(), Some(index));
                    assert_eq!(node.accessible_item_selectable(), Some(true));
                    let entry = entries.row_data(index).unwrap();
                    let label = node.accessible_label().expect("named picker option");
                    assert_eq!(label, entry.label);
                    let disabled = !node.accessible_enabled().expect("option enabled state");
                    let selected = node
                        .accessible_item_selected()
                        .expect("option selected state");
                    format!("{label}:{disabled}:{selected}:{}", entry.key == focus)
                })
                .collect::<Vec<_>>()
                .join(",");
            (count, options)
        });
        writeln!(self.output, "state\t{name}\t{mode}\t{}\t{}\t{panel_key}\t{focus}\t{value}\t{disabled}\t{width}\t{height}\t{options}\t{}\t{}\t{expanded}\t{count}\t{panel_role}\t{panel_name}\t{strip}",
            self.app.get_tab_width(), self.app.get_selected_key(),
            self.app.get_commits(), self.app.get_indicator_height()).unwrap();
        self.output.flush().unwrap();
    }

    fn strip(&self) -> String {
        let Some(list) = self.node("Sections", AccessibleRole::TabList) else {
            return String::new();
        };
        list.query_descendants()
            .match_accessible_role(AccessibleRole::Tab)
            .find_all()
            .into_iter()
            .map(|tab| {
                format!(
                    "{}:{}:{}:{}",
                    tab.accessible_label().unwrap(),
                    tab.accessible_enabled() == Some(false),
                    tab.absolute_position().x,
                    tab.size().width
                )
            })
            .collect::<Vec<_>>()
            .join(",")
    }

    fn sample_picker_edge(&mut self) {
        let trigger = self.node("Sections", AccessibleRole::Button).unwrap();
        let origin = trigger.absolute_position();
        let size = trigger.size();
        let scale = self.app.window().scale_factor();
        let x = ((origin.x + size.width / 2.) * scale).floor() as usize;
        let y = ((origin.y + size.height) * scale).floor() as usize;
        let raster = self.app.window().take_snapshot().unwrap();
        let pixels = raster.as_slice();
        write!(self.output, "paint\t{scale}").unwrap();
        for inset in [1, 2, 3, 4] {
            let pixel = pixels[(y - inset) * raster.width() as usize + x];
            write!(self.output, "\t{},{},{}", pixel.r, pixel.g, pixel.b).unwrap();
        }
        writeln!(self.output).unwrap();
    }

    fn boundary(&mut self, name: &str) {
        let mut below = 20;
        let mut fits = 500;
        while fits - below > 1 {
            let width = (below + fits) / 2;
            self.resize(width as f32);
            if self.mode() == "strip" {
                fits = width;
            } else {
                below = width;
            }
        }
        self.resize(below as f32);
        assert_eq!(self.mode(), "picker");
        let picker_height = self
            .node("Sections", AccessibleRole::Button)
            .unwrap()
            .size()
            .height;
        self.resize(fits as f32);
        assert_eq!(self.mode(), "strip");
        let (mut left, mut right) = (f32::INFINITY, f32::NEG_INFINITY);
        for entry in self.app.get_entries().iter() {
            let tab = self
                .node(&entry.label, AccessibleRole::Tab)
                .expect("visible tab at the fitted width");
            let x = tab.absolute_position().x;
            left = left.min(x);
            right = right.max(x + tab.size().width);
        }
        writeln!(
            self.output,
            "boundary\t{name}\t{below}\t{fits}\t{}\t{picker_height}",
            right - left,
        )
        .unwrap();
    }

    fn boundaries(&mut self) {
        self.boundary("regular");
        self.app.set_compact(true);
        self.boundary("compact");
        self.app.set_compact(false);
        self.app.set_rtl(true);
        self.boundary("rtl");
        self.app.set_rtl(false);
        self.resize(320.);
        assert_eq!(self.mode(), "strip");
        let entries: Rc<VecModel<TabEntry>> = Rc::new(VecModel::from(
            self.app.get_entries().iter().collect::<Vec<_>>(),
        ));
        self.app.set_entries(ModelRc::from(entries.clone()));
        entries.set_row_data(
            0,
            TabEntry {
                key: "a".into(),
                label: "Overview of the current historical records".into(),
                ..TabEntry::default()
            },
        );
        self.pump();
        assert_eq!(
            self.mode(),
            "strip",
            "same-count label mutation preserves the measured presentation"
        );
        self.boundary("long");
        entries.set_row_data(
            0,
            TabEntry {
                key: "a".into(),
                label: "Overview".into(),
                ..TabEntry::default()
            },
        );
        entries.remove(2);
        entries.remove(1);
        self.boundary("single");
        entries.remove(0);
        self.resize(110.);
        assert!(
            !self.app.get_collapsed(),
            "an empty header stays uncollapsed"
        );
    }

    fn narrow_parity(&mut self) {
        let mut initial = self.app.get_entries().iter().collect::<Vec<_>>();
        initial[2].disabled = true;
        let entries = self.replace(&initial, &[0, 1, 2]);
        self.tab_from_before();
        self.key(Key::RightArrow);
        self.sample("wide-disabled-row");
        self.resize(110.);
        self.tab_from_before();
        self.sample("narrow-trigger");
        self.key(Key::Tab);
        self.sample("narrow-panel");
        self.key(Key::Tab);
        self.sample("narrow-after");
        self.key(Key::Backtab);
        self.sample("narrow-panel-back");
        self.key(Key::Backtab);
        self.sample("narrow-trigger-back");
        self.key(Key::Space);
        self.key(Key::DownArrow);
        self.sample("narrow-row-option");
        self.key(Key::Tab);
        self.sample("popup-tab");
        self.key(Key::Backtab);
        self.sample("popup-backtab");
        self.key(Key::End);
        self.key(Key::Escape);
        self.sample("popup-escape");
        self.app.set_disabled_keys("|b||c|".into());
        self.pump();
        self.key(Key::DownArrow);
        self.key(Key::End);
        self.sample("key-overrides-row");
        self.key(Key::Return);
        self.sample("disabled-key-no-commit");
        self.app.set_disabled_keys("|b|".into());
        self.pump();
        self.key(Key::DownArrow);
        self.key(Key::End);
        self.key(Key::Return);
        self.sample("narrow-row-commits");
        self.app.set_disabled_keys("|b||c|".into());
        self.pump();
        self.tab_from_before();
        self.key(Key::DownArrow);
        self.sample("selected-key-disabled-open");
        self.key(Key::Escape);
        self.app.set_disabled_keys("|a||b||c|".into());
        self.pump();
        self.tab_from_before();
        self.key(Key::DownArrow);
        self.sample("all-keys-disabled-open");
        self.key(Key::Escape);
        self.app.set_disabled_keys("|b|".into());
        self.resize(320.);
        self.tab_from_before();
        self.sample("wide-selected-disabled-row");
        self.app.set_selected_key("a".into());
        initial[2].disabled = false;
        entries.set_row_data(2, initial[2].clone());
        entries.set_row_data(
            0,
            TabEntry {
                label: "Overview of the current historical records".into(),
                ..initial[0].clone()
            },
        );
        self.sample("label-grows-at-fixed-width");
        self.resize(321.);
        self.sample("label-grows-after-resize");
        entries.set_row_data(0, initial[0].clone());
        self.sample("label-shrinks-at-fixed-width");
        self.resize(320.);
        self.sample("label-shrinks-after-resize");
    }

    fn replace(&self, initial: &[TabEntry], order: &[usize]) -> Rc<VecModel<TabEntry>> {
        let entries = Rc::new(VecModel::from(
            order
                .iter()
                .map(|index| initial[*index].clone())
                .collect::<Vec<_>>(),
        ));
        self.app.set_entries(ModelRc::from(entries.clone()));
        self.pump();
        entries
    }

    fn open_model_changes(&mut self) {
        let initial = self.app.get_entries().iter().collect::<Vec<_>>();
        self.key(Key::DownArrow);
        self.key(Key::DownArrow);
        self.replace(&initial, &[0, 1, 2]);
        self.sample("replace-open");
        let reordered = self.replace(&initial, &[1, 2, 0]);
        self.sample("reorder-open");
        self.key(Key::DownArrow);
        self.sample("arrow-after-reorder");
        self.key(Key::UpArrow);
        self.app.set_disabled_keys("|c|".into());
        self.sample("disable-focused-key");
        self.key(Key::DownArrow);
        self.sample("arrow-after-disable");
        self.app.set_disabled_keys("|b|".into());
        self.pump();
        self.key(Key::Home);
        reordered.set_row_data(
            1,
            TabEntry {
                disabled: true,
                ..initial[2].clone()
            },
        );
        self.sample("disable-focused-row");
        reordered.set_row_data(1, initial[2].clone());
        self.pump();
        self.key(Key::Home);
        self.replace(&initial, &[0, 2, 1]);
        self.app.set_disabled_keys("".into());
        self.pump();
        self.replace(&initial, &[1, 0]);
        self.sample("remove-focused-row");
        self.key(Key::DownArrow);
        self.sample("arrow-after-removal");
        self.key(Key::Escape);
        self.replace(&initial, &[0, 1, 2]);
    }

    async fn flow(&mut self, manual: bool) {
        self.tab_from_before();
        self.key(Key::RightArrow);
        self.sample("wide-arrow");
        self.resize(110.);
        self.sample("narrow-from-strip");
        self.sample_picker_edge();
        self.tab_from_before();
        self.sample("narrow-tab");
        self.key(Key::DownArrow);
        self.sample("open");
        self.key(Key::Home);
        self.key(Key::DownArrow);
        self.sample("skip-disabled");
        self.click_option("Details").await;
        self.sample("disabled-pointer");
        if !manual {
            self.key(Key::Home);
        }
        self.key(Key::Return);
        self.sample("commit");
        self.key(Key::Escape);
        self.sample("menu-closed");
        self.app.set_selected_key("a".into());
        self.sample("host-selection");
        self.key(Key::RightArrow);
        self.sample("closed-arrow");
        self.key(Key::DownArrow);
        self.sample("reopen");
        self.resize(320.);
        self.sample("wide-from-open");
        self.key(Key::Tab);
        self.sample("wide-first-tab");
        self.key(Key::Tab);
        self.sample("wide-tab");
        self.resize(110.);
        self.tab_from_before();
        self.key(Key::DownArrow);
        self.click_option("Overview").await;
        self.sample("pointer-commit");
        self.open_model_changes();
        self.app.set_disabled_keys("|a||b||c|".into());
        self.tab_from_before();
        self.sample("all-disabled");
        self.app.set_enabled(false);
        self.tab_from_before();
        self.sample("control-disabled");
    }
}

pub fn run(profile: String, path: PathBuf) -> Result<(), slint::PlatformError> {
    assert!([
        "automatic",
        "manual",
        "vertical",
        "boundaries",
        "parity",
        "stateful"
    ]
    .contains(&profile.as_str()));
    fs::create_dir_all(&path).unwrap();
    let output = BufWriter::new(File::create(path.join(format!("{profile}.tsv"))).unwrap());
    let app = TabsOverflowExample::new()?;
    app.set_selected_key("a".into());
    app.set_manual(profile == "manual");
    app.set_vertical(profile == "vertical");
    app.set_demo(profile == "stateful");
    app.show()?;
    Timer::single_shot(Duration::from_millis(1100), move || {
        slint::spawn_local(async move {
            let mut trace = Trace { app, output };
            match profile.as_str() {
                "boundaries" => trace.boundaries(),
                "parity" => trace.narrow_parity(),
                "stateful" => trace.stateful_panel(),
                "vertical" => {
                    trace.resize(110.);
                    trace.sample("vertical");
                }
                _ => trace.flow(profile == "manual").await,
            }
            trace.app.window().request_redraw();
            Timer::single_shot(Duration::from_millis(400), move || {
                trace.app.hide().unwrap();
                slint::quit_event_loop().unwrap();
            });
        })
        .unwrap();
    });
    slint::run_event_loop()
}

pub fn run_accessibility(commands: PathBuf) -> Result<(), slint::PlatformError> {
    let app = TabsOverflowExample::new()?;
    let mut entries = app.get_entries().iter().collect::<Vec<_>>();
    entries[2].disabled = true;
    app.set_entries(ModelRc::new(VecModel::from(entries)));
    app.set_selected_key("a".into());
    let timer = Timer::default();
    let weak = app.as_weak();
    timer.start(TimerMode::Repeated, Duration::from_millis(35), move || {
        let Ok(command) = fs::read_to_string(&commands) else {
            return;
        };
        fs::remove_file(&commands).expect("remove consumed native probe command");
        let app = weak.unwrap();
        let key = |key| tap_key(&app, key, || {});
        match command.trim() {
            "narrow" => app.set_tab_width(110.),
            "wide" => app.set_tab_width(320.),
            "open" => {
                app.invoke_focus_before();
                key(Key::Tab);
                key(Key::DownArrow);
            }
            "next" => key(Key::DownArrow),
            "backtab" => key(Key::Backtab),
            "disable-history" => app.set_disabled_keys("|b||c|".into()),
            "enable-history" => app.set_disabled_keys("|b|".into()),
            "end" => key(Key::End),
            "commit" => key(Key::Return),
            "quit" => slint::quit_event_loop().unwrap(),
            command => panic!("unknown native probe command {command}"),
        }
    });
    app.run()
}
