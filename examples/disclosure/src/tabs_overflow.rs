use crate::{TabEntry, TabsOverflowExample};
use i_slint_backend_testing::{AccessibleRole, ElementHandle};
use slint::platform::{Key, PointerEventButton, WindowEvent};
use slint::{ComponentHandle, Model, ModelRc, Timer, VecModel};
use std::fs::{self, File};
use std::io::{BufWriter, Write};
use std::path::PathBuf;
use std::rc::Rc;
use std::time::Duration;

struct Trace {
    app: TabsOverflowExample,
    output: BufWriter<File>,
}

impl Trace {
    fn pump(&self) {
        for _ in 0..6 {
            slint::platform::update_timers_and_animations();
            let _ = self.app.get_collapsed();
            let _ = self.app.get_focused();
            let _ = self.app.get_panel();
        }
    }

    fn key(&self, key: Key) {
        self.app
            .window()
            .dispatch_event(WindowEvent::KeyPressed { text: key.into() });
        self.pump();
        self.app
            .window()
            .dispatch_event(WindowEvent::KeyReleased { text: key.into() });
        self.pump();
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
        let panels = ["Overview", "Details", "History"]
            .into_iter()
            .filter(|name| self.node(name, AccessibleRole::TabPanel).is_some())
            .collect::<Vec<_>>();
        let selected_panel = match self.app.get_panel().as_str() {
            "a" => "Overview",
            "b" => "Details",
            "c" => "History",
            key => panic!("unexpected focused fixture panel {key}"),
        };
        assert_eq!(
            panels,
            [selected_panel],
            "only the active panel is exposed at {name}"
        );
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
        writeln!(self.output, "state\t{name}\t{mode}\t{}\t{}\t{}\t{focus}\t{value}\t{disabled}\t{width}\t{height}\t{options}\t{}\t{}\t{expanded}\t{count}",
            self.app.get_tab_width(), self.app.get_selected_key(), self.app.get_panel(),
            self.app.get_commits(), self.app.get_indicator_height()).unwrap();
        self.output.flush().unwrap();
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
            "picker",
            "label mutation at the same container width"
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
    assert!(["automatic", "manual", "vertical", "boundaries"].contains(&profile.as_str()));
    fs::create_dir_all(&path).unwrap();
    let output = BufWriter::new(File::create(path.join(format!("{profile}.tsv"))).unwrap());
    let app = TabsOverflowExample::new()?;
    app.set_selected_key("a".into());
    app.set_manual(profile == "manual");
    app.set_vertical(profile == "vertical");
    app.show()?;
    Timer::single_shot(Duration::from_millis(1100), move || {
        slint::spawn_local(async move {
            let mut trace = Trace { app, output };
            match profile.as_str() {
                "boundaries" => trace.boundaries(),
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
