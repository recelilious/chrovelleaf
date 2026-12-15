// SPDX-License-Identifier: Apache-2.0
use serde_json::{json, Value};
use slint::{
    platform::{Key, PointerEventButton, WindowEvent},
    ComponentHandle, LogicalPosition, ModelRc, Timer, VecModel,
};
use std::{
    cell::RefCell,
    error::Error,
    fs,
    future::poll_fn,
    path::{Path, PathBuf},
    rc::Rc,
    task::Poll,
    time::Duration,
};

include!(concat!(env!("OUT_DIR"), "/breadcrumb-intrinsic.rs"));

#[cfg(feature = "mount-font-probe")]
#[path = "breadcrumb-intrinsic/caption_edges.rs"]
mod caption_edges;
#[cfg(feature = "mount-font-probe")]
#[path = "breadcrumb-intrinsic/font_lifecycle.rs"]
mod font_lifecycle;

const SHORT: [&str; 6] = [
    "Home",
    "Documents",
    "Shared",
    "Reports",
    "Summary",
    "Details",
];
const LONG: [&str; 9] = [
    "Start",
    "A long project library",
    "Quarterly archive for the whole organization",
    "One more long folder",
    "Final review and supporting records",
    "Published details for this report",
    "Revisions for the next release",
    "Supporting decisions and notes",
    "Final published version",
];
const FULL_SWEEP: [u32; 17] = [
    600, 420, 340, 300, 280, 260, 240, 220, 210, 200, 190, 180, 160, 120, 80, 200, 600,
];

struct Probe {
    ui: BreadcrumbWindow,
    events: Rc<RefCell<Vec<String>>>,
}

impl Probe {
    fn new(frameless: bool) -> Result<Self, slint::PlatformError> {
        let ui = BreadcrumbWindow::new()?;
        ui.set_frameless(frameless);
        chrovelleaf::install_navigation_model!(ui.global::<NavigationModel>());
        let events = Rc::new(RefCell::new(Vec::new()));
        let record = Rc::clone(&events);
        ui.on_activated(move |key, target| {
            assert_eq!(target, format!("#{key}").as_str());
            record.borrow_mut().push(key.to_string());
        });
        Ok(Self { ui, events })
    }

    fn show(&self) -> Result<(), slint::PlatformError> {
        self.ui.show()?;
        self.ui
            .window()
            .dispatch_event(WindowEvent::WindowActiveChanged(true));
        Ok(())
    }

    fn use_rows(&self, labels: &[&str]) {
        self.use_rows_with_disabled(labels, &[]);
    }

    fn use_rows_with_disabled(&self, labels: &[&str], disabled: &[usize]) {
        self.ui.set_crumbs(ModelRc::new(VecModel::from(
            labels
                .iter()
                .enumerate()
                .map(|(index, label)| BreadcrumbData {
                    key: format!("k{index}").into(),
                    label: (*label).into(),
                    target: format!("#k{index}").into(),
                    disabled: disabled.contains(&index),
                    ..Default::default()
                })
                .collect::<Vec<_>>(),
        )));
    }

    fn key(&self, key: Key) {
        self.ui
            .window()
            .dispatch_event(WindowEvent::KeyPressed { text: key.into() });
        self.ui
            .window()
            .dispatch_event(WindowEvent::KeyReleased { text: key.into() });
    }

    fn hold_key(&self, key: Key, mut sample: impl FnMut()) {
        let window = self.ui.window();
        let text: slint::SharedString = key.into();
        window.dispatch_event(WindowEvent::KeyPressed { text: text.clone() });
        sample();
        for _ in 0..2 {
            window.dispatch_event(WindowEvent::KeyPressRepeated { text: text.clone() });
            sample();
        }
        window.dispatch_event(WindowEvent::KeyReleased { text });
    }

    fn click(&self, x: f32, y: f32) {
        let position = LogicalPosition::new(x, y);
        let button = PointerEventButton::Left;
        self.ui
            .window()
            .dispatch_event(WindowEvent::PointerMoved { position });
        self.ui
            .window()
            .dispatch_event(WindowEvent::PointerPressed { position, button });
        self.ui
            .window()
            .dispatch_event(WindowEvent::PointerReleased { position, button });
    }

    fn take_events(&self) -> Vec<String> {
        self.events.take()
    }

    #[cfg(feature = "mount-font-probe")]
    fn measured_crumbs(&self, count: usize) -> Vec<f32> {
        (0..count)
            .map(|index| {
                self.ui.set_width_sample_index(index as i32);
                self.ui.get_sampled_preferred_width()
            })
            .collect()
    }

    fn capture(&self, path: &Path) {
        let frame = self.ui.window().take_snapshot().unwrap();
        let mut encoder = png::Encoder::new(
            fs::File::create(path).unwrap(),
            frame.width(),
            frame.height(),
        );
        encoder.set_color(png::ColorType::Rgba);
        encoder.set_depth(png::BitDepth::Eight);
        encoder
            .write_header()
            .unwrap()
            .write_image_data(frame.as_bytes())
            .unwrap();
    }

    async fn assert_chevron_direction(&self) {
        self.ui.set_show_chevron_probe(true);
        wait(1).await;
        let frame = self.ui.window().take_snapshot().unwrap();
        self.ui.set_show_chevron_probe(false);
        let rtl = self.ui.get_rtl();
        let left = if rtl { 16 } else { 86 };
        let center_of_ink = |rows: std::ops::Range<usize>| {
            let mut position = 0;
            let mut weight = 0;
            for y in rows {
                for x in 0..10 {
                    let pixel = frame.as_slice()[y * frame.width() as usize + left + x];
                    let ink = usize::from(255 - pixel.r);
                    position += ink * x;
                    weight += ink;
                }
            }
            assert!(weight > 0, "the separator is painted");
            position as f32 / weight as f32
        };
        let tip = center_of_ink(115..118) - center_of_ink(111..114);
        assert!(
            if rtl { tip < -1. } else { tip > 1. },
            "separator direction, rtl={rtl}, tip={tip}"
        );
    }

    fn open_folder(&self, key: Key) {
        self.ui.invoke_focus_before();
        self.key(Key::Tab);
        self.key(Key::Tab);
        self.key(key);
        assert!(self.ui.get_open(), "folder opens from the second tab stop");
        assert!(self.take_events().is_empty());
    }

    fn tab_order(&self) -> Vec<String> {
        let mut order = Vec::new();
        self.ui.invoke_focus_before();
        for _ in 0..5 {
            self.key(Key::Tab);
            if self.ui.get_after_focused() {
                return order;
            }
            self.key(Key::Return);
            if self.ui.get_open() {
                assert!(self.take_events().is_empty());
                self.key(Key::Escape);
                assert!(!self.ui.get_open());
                order.push("folder".into());
            } else {
                let event = self.take_events();
                assert_eq!(event.len(), 1, "one activation at each inline tab stop");
                order.extend(event);
            }
        }
        panic!("tab leaves the trail after at most four controls");
    }

    async fn resize(&self, width: u32) {
        self.ui.set_trail_width(width as f32);
        wait(1).await;
    }

    async fn folders(&self) -> Value {
        let mut folders = json!({});
        for width in [120, 200, 600] {
            self.resize(width).await;
            let keys = self.folder_keys();
            if !keys.is_empty() {
                folders[width.to_string()] = json!(keys);
            }
        }
        folders
    }

    fn folder_keys(&self) -> Vec<String> {
        (0..self.ui.get_overflow_count())
            .map(|position| {
                self.open_folder(Key::Return);
                for _ in 0..position {
                    self.key(Key::DownArrow);
                }
                self.activate_focused_option()
            })
            .collect()
    }

    fn activate_focused_option(&self) -> String {
        self.key(Key::Return);
        assert!(!self.ui.get_open());
        let events = self.take_events();
        assert_eq!(events.len(), 1);
        events.into_iter().next().unwrap()
    }

    async fn folder_keyboard(&self) -> Value {
        self.use_rows_with_disabled(&SHORT, &[1, 4]);
        self.resize(120).await;
        self.open_folder(Key::DownArrow);
        let first = self.activate_focused_option();
        self.open_folder(Key::UpArrow);
        let last = self.activate_focused_option();

        self.key(Key::UpArrow);
        assert!(self.ui.get_open(), "activation restores the folder");
        self.resize(600).await;
        assert!(self.ui.get_open(), "resize keeps the folder open");
        let resized = self.activate_focused_option();
        self.key(Key::DownArrow);
        assert!(self.ui.get_open());
        self.key(Key::Escape);
        assert!(!self.ui.get_open());
        self.key(Key::DownArrow);
        assert!(
            self.ui.get_open(),
            "Escape after a resize restores the folder"
        );
        let reopened = self.activate_focused_option();

        self.resize(120).await;
        self.open_folder(Key::DownArrow);
        let (menu_y, row_height) = if self.ui.get_large() {
            (84., 40.)
        } else {
            (72., 32.)
        };
        let menu_x = if self.ui.get_rtl() { 560. } else { 110. };
        self.click(menu_x, menu_y);
        assert!(self.ui.get_open());
        assert!(
            self.take_events().is_empty(),
            "a disabled option ignores pointer release"
        );
        self.click(menu_x, menu_y + row_height);
        assert!(
            !self.ui.get_open(),
            "enabled option at the next row closes the menu"
        );
        let pointer = self.take_events();
        assert_eq!(pointer.len(), 1);

        self.use_rows_with_disabled(&SHORT, &[2]);
        self.open_folder(Key::DownArrow);
        self.key(Key::DownArrow);
        let skipped_down = self.activate_focused_option();
        self.open_folder(Key::UpArrow);
        self.key(Key::UpArrow);
        self.key(Key::UpArrow);
        let skipped_up = self.activate_focused_option();

        self.use_rows_with_disabled(&SHORT, &[1, 2, 3, 4]);
        for key in [Key::DownArrow, Key::UpArrow] {
            self.open_folder(key);
            self.key(Key::Return);
            assert!(self.ui.get_open());
            assert!(
                self.take_events().is_empty(),
                "an all-disabled menu has no routable option"
            );
            self.key(Key::Escape);
        }

        self.ui.set_trail_enabled(false);
        wait(1).await;
        self.ui.invoke_focus_before();
        self.key(Key::Tab);
        assert!(self.ui.get_after_focused(), "Tab skips the disabled group");
        let folder_x = if self.ui.get_rtl() { 584. } else { 96. };
        self.click(folder_x, 32.);
        self.key(Key::DownArrow);
        self.key(Key::UpArrow);
        self.key(Key::Return);
        assert!(!self.ui.get_open());
        assert!(self.take_events().is_empty());
        self.resize(600).await;
        self.key(Key::Return);
        assert!(!self.ui.get_open());
        assert!(self.take_events().is_empty());
        self.resize(120).await;
        self.ui.set_trail_enabled(true);
        self.click(folder_x, 32.);
        assert!(
            self.ui.get_open(),
            "the same target opens the re-enabled group"
        );
        self.key(Key::Escape);

        json!({"first": first, "last": last, "resized": resized, "reopened": reopened,
            "pointer": pointer, "skippedDown": skipped_down, "skippedUp": skipped_up,
            "disabledOptionIgnored": true, "allDisabledIgnored": true, "disabledGroupIgnored": true})
    }

    fn folder_state(&self) -> Value {
        let open = self.ui.get_open();
        let mut focus = None;
        if open {
            let frame = self.ui.window().take_snapshot().unwrap();
            let width = frame.width() as usize;
            let (center, height) = if self.ui.get_large() {
                (84, 40)
            } else {
                (72, 32)
            };
            for index in 0..self.ui.get_overflow_count() as usize {
                let start = (center + index * height) * width;
                let row = &frame.as_slice()[start..start + width];
                // Measure the rendered navigation highlight at the center of each menu row.
                let highlighted = row
                    .iter()
                    .filter(|pixel| [pixel.r, pixel.g, pixel.b] == [225; 3])
                    .count();
                if highlighted > 40 {
                    assert!(focus.is_none(), "only one keyboard option is highlighted");
                    focus = Some(format!("k{}", index + 1));
                }
            }
        }
        json!({"open": open, "focus": focus, "events": &*self.events.borrow()})
    }

    async fn begin_boundary(&self, opener: Key, count: usize, disabled: &[usize]) -> Value {
        if self.ui.get_open() {
            self.key(Key::Escape);
        }
        self.take_events();
        self.use_rows_with_disabled(&SHORT[..count], disabled);
        self.resize(120).await;
        self.open_folder(opener);
        self.folder_state()
    }

    fn boundary_key(&self, key: Key) -> Value {
        self.key(key);
        self.folder_state()
    }

    async fn folder_boundaries(&self) -> Value {
        let down = [
            self.begin_boundary(Key::DownArrow, 6, &[]).await,
            self.boundary_key(Key::UpArrow),
            self.boundary_key(Key::DownArrow),
        ];
        let up = [
            self.begin_boundary(Key::UpArrow, 6, &[]).await,
            self.boundary_key(Key::DownArrow),
            self.boundary_key(Key::UpArrow),
        ];
        let mut held_down = vec![self.begin_boundary(Key::UpArrow, 6, &[]).await];
        self.hold_key(Key::DownArrow, || held_down.push(self.folder_state()));
        let mut held_up = vec![self.begin_boundary(Key::DownArrow, 6, &[]).await];
        self.hold_key(Key::UpArrow, || held_up.push(self.folder_state()));
        let endpoints = [
            self.begin_boundary(Key::DownArrow, 6, &[1, 4]).await,
            self.boundary_key(Key::UpArrow),
            self.boundary_key(Key::DownArrow),
            self.boundary_key(Key::DownArrow),
            self.boundary_key(Key::Return),
        ];
        let mut single = vec![
            self.begin_boundary(Key::UpArrow, 6, &[1, 3, 4]).await,
            self.boundary_key(Key::DownArrow),
            self.boundary_key(Key::UpArrow),
        ];
        self.hold_key(Key::Return, || single.push(self.folder_state()));
        single.push(self.folder_state());
        single.push(self.boundary_key(Key::DownArrow));

        let back_tab_start = self.begin_boundary(Key::DownArrow, 6, &[]).await;
        self.ui.window().dispatch_event(WindowEvent::KeyPressed {
            text: Key::Shift.into(),
        });
        let back_tab_hold = self.boundary_key(Key::Tab);
        self.ui.window().dispatch_event(WindowEvent::KeyReleased {
            text: Key::Shift.into(),
        });
        let back_tab = [
            back_tab_start,
            back_tab_hold,
            self.boundary_key(Key::Return),
        ];
        let forward_tab = [
            self.begin_boundary(Key::UpArrow, 6, &[]).await,
            self.boundary_key(Key::Tab),
            self.boundary_key(Key::Return),
        ];
        let escaped = [
            self.begin_boundary(Key::DownArrow, 6, &[]).await,
            self.boundary_key(Key::UpArrow),
            self.boundary_key(Key::Escape),
            self.boundary_key(Key::UpArrow),
        ];
        let removed_start = self.begin_boundary(Key::DownArrow, 4, &[]).await;
        self.resize(600).await;
        let removed = [
            removed_start,
            self.folder_state(),
            self.boundary_key(Key::Return),
        ];
        json!({"down": down, "up": up, "heldDown": held_down, "heldUp": held_up,
            "endpoints": endpoints, "single": single, "backTab": back_tab, "forwardTab": forward_tab,
            "escaped": escaped, "removed": removed})
    }

    async fn interactions(&self) -> Value {
        let mut output = json!({});
        for (name, count, navigation) in [
            ("within", 6, Key::DownArrow),
            ("moves-to-inline", 6, Key::End),
            ("removes", 4, Key::DownArrow),
        ] {
            self.use_rows(&SHORT[..count]);
            self.resize(120).await;
            self.open_folder(Key::Return);
            self.key(navigation);
            self.resize(600).await;
            let open_after_resize = self.ui.get_open();
            self.key(Key::Return);
            let activated = self.take_events();
            let open_after_enter = self.ui.get_open();
            if name == "removes" {
                assert!(
                    activated.is_empty(),
                    "Enter after losing the folder does not route"
                );
            }
            if open_after_resize && !open_after_enter {
                self.key(Key::Return);
                assert!(self.ui.get_open(), "selection restores focus to the folder");
            }
            self.key(Key::Escape);
            assert!(!self.ui.get_open(), "Escape dismisses an open folder");
            assert!(self.take_events().is_empty(), "Escape does not route");
            self.key(Key::Return);
            let reopened_after_escape = self.ui.get_open();
            assert_eq!(
                reopened_after_escape, open_after_resize,
                "Escape restores a surviving folder and leaves a missing folder inert"
            );
            assert!(self.take_events().is_empty());
            if reopened_after_escape {
                self.key(Key::Escape);
            }
            assert!(!self.ui.get_open());
            let x = if self.ui.get_rtl() { 648. } else { 32. };
            self.click(x, 33.);
            assert_eq!(self.take_events(), ["k0"], "settled root link hit");
            output[name] = json!({
                "openAfterResize": open_after_resize,
                "openAfterEnter": open_after_enter,
                "activated": activated,
                "reopenedAfterEscape": reopened_after_escape,
            });
        }
        output
    }
}

async fn wait(ms: u64) {
    let mut scheduled = false;
    poll_fn(|cx| {
        if scheduled {
            return Poll::Ready(());
        }
        scheduled = true;
        let waker = cx.waker().clone();
        Timer::single_shot(Duration::from_millis(ms), move || waker.wake());
        Poll::Pending
    })
    .await;
}

#[cfg(feature = "mount-font-probe")]
async fn capture_rtl_fonts(output: &Path, extra_fonts: Vec<Vec<u8>>, frameless: bool) {
    use slint::fontique_012::{fontique::Blob, shared_collection};
    use std::sync::Arc;

    for data in extra_fonts {
        let registered = shared_collection().register_fonts(Blob::new(Arc::new(data)), None);
        assert!(
            !registered.is_empty(),
            "the local comparison font was registered"
        );
    }
    let probe = Probe::new(frameless).unwrap();
    probe.show().unwrap();
    probe.ui.set_rtl(true);
    let mut profiles = json!({});
    let mut bindings = json!({});
    for (size, count, start, end) in [("M", 4, 214, 230), ("L", 6, 244, 270)] {
        probe.ui.set_large(size == "L");
        probe.use_rows(&SHORT[..count]);
        for (locale, family) in [("ar", "Microsoft YaHei UI"), ("en-US", "Arial")] {
            assert!(
                shared_collection().family_by_name(family).is_some(),
                "missing {family}"
            );
            probe.ui.set_trail_font(family.into());
            let widths = probe.measured_crumbs(count);
            let mut caption_widths = json!({});
            for scale in [1, 8, 16, 32] {
                probe.ui.set_width_sample_scale(scale as f32);
                let samples: Vec<_> = (0..count)
                    .map(|index| {
                        probe.ui.set_width_sample_index(index as i32);
                        probe.ui.get_scaled_caption_width()
                    })
                    .collect();
                caption_widths[scale.to_string()] = json!(samples);
            }
            let mut frames = Vec::new();
            for width in start..=end {
                probe.resize(width).await;
                let keys = probe.tab_order();
                frames.push(json!({
                    "width": width, "keys": keys, "visible": probe.ui.get_visible_count(),
                    "overflow": probe.ui.get_overflow_count(),
                }));
            }
            profiles[format!("{size}-{locale}")] = json!({"family": family, "widths": widths, "captions": caption_widths, "frames": frames});
        }
        let width = if size == "M" { 220 } else { 260 };
        probe.resize(width).await;
        let before_keys = probe.tab_order();
        probe.ui.set_trail_font("Microsoft YaHei UI".into());
        wait(1).await;
        assert!(
            probe.take_events().is_empty(),
            "a font binding does not route"
        );
        let after_keys = probe.tab_order();
        bindings[size] = json!({"width": probe.ui.get_trail_width(), "before": before_keys, "after": after_keys});
    }
    fs::create_dir_all(output).unwrap();
    let report =
        json!({"platform": std::env::consts::OS, "profiles": profiles, "bindings": bindings});
    fs::write(
        output.join("rtl-fonts-native.json"),
        serde_json::to_vec_pretty(&report).unwrap(),
    )
    .unwrap();
    // Keep the real surface mapped through a software frame for the protocol receipt.
    wait(1200).await;
    probe.resize(266).await;
    probe.ui.window().request_redraw();
    wait(250).await;
    probe.ui.hide().unwrap();
    println!("fixture: Breadcrumbs RTL font metrics captured.");
}

#[cfg(feature = "mount-font-probe")]
async fn capture_mounts(output: &Path, font: Vec<u8>, frameless: bool) {
    use slint::fontique_012::{fontique::Blob, shared_collection};
    use std::sync::Arc;

    let font = Blob::new(Arc::new(font));
    let register = || {
        let families = shared_collection().register_fonts(font.clone(), None);
        assert!(
            !families.is_empty(),
            "the unrelated local font was registered"
        );
        families.len()
    };
    let state = |probe: &Probe| {
        json!({
            "visible": probe.ui.get_visible_count(), "overflow": probe.ui.get_overflow_count(),
        })
    };
    let mut reports = json!({});
    for (size, large) in [("M", false), ("L", true)] {
        for width in [200, 600] {
            for phase in [
                "present-ready",
                "present-held",
                "assigned-before-ready",
                "assigned-after-ready",
            ] {
                let probe = Probe::new(frameless).unwrap();
                probe.ui.set_large(large);
                probe.ui.set_trail_width(width as f32);
                let registered_before_show = if phase == "present-ready" {
                    register()
                } else {
                    0
                };
                if phase.starts_with("present") {
                    probe.use_rows(&SHORT);
                }
                let before_show = state(&probe);
                probe.show().unwrap();
                let after_show = state(&probe);
                wait(1).await;
                probe.ui.window().take_snapshot().unwrap();
                let first_snapshot = state(&probe);
                if phase == "assigned-before-ready" {
                    probe.use_rows(&SHORT);
                }
                let before_registration = state(&probe);
                let measured_before_registration = if phase == "assigned-after-ready" {
                    Vec::new()
                } else {
                    probe.measured_crumbs(SHORT.len())
                };
                let registered_after_show = if phase == "present-ready" {
                    0
                } else {
                    register()
                };
                let after_registration = state(&probe);
                let measured_after_registration = if phase == "assigned-after-ready" {
                    Vec::new()
                } else {
                    probe.measured_crumbs(SHORT.len())
                };
                if phase == "assigned-after-ready" {
                    probe.use_rows(&SHORT);
                }
                let after_assignment = state(&probe);
                wait(1).await;
                let settled = state(&probe);
                let cold_folder_keys = probe.folder_keys();
                let tab_order = probe.tab_order();
                let original_height = probe.ui.get_trail_height();
                probe.ui.set_extra_trail_height(8.);
                wait(1).await;
                let after_height_resize = state(&probe);
                let height_after_resize = probe.ui.get_trail_height();
                let width_after_height_resize = probe.ui.get_trail_width();
                let after_height_folder_keys = probe.folder_keys();
                probe.resize(width - 1).await;
                probe.resize(width).await;
                let resized = state(&probe);
                let after_resize_folder_keys = probe.folder_keys();
                assert_eq!(settled, resized);
                assert_eq!(before_registration, after_registration);
                assert_eq!(after_assignment, settled);
                if reports.as_object().unwrap().is_empty() {
                    // Keep one window mapped long enough for the software frame receipt.
                    wait(1200).await;
                    probe.resize(width + 2).await;
                    probe.ui.window().request_redraw();
                    wait(250).await;
                }
                probe.ui.hide().unwrap();
                reports[format!("{size}-{width}-{phase}")] = json!({
                    "registeredBeforeShow": registered_before_show,
                    "registeredAfterShow": registered_after_show,
                    "beforeShow": before_show, "afterShow": after_show, "firstSnapshot": first_snapshot,
                    "beforeRegistration": before_registration, "afterRegistration": after_registration,
                    "measuredBeforeRegistration": measured_before_registration,
                    "measuredAfterRegistration": measured_after_registration,
                    "heightBeforeResize": original_height, "heightAfterResize": height_after_resize,
                    "widthAfterHeightResize": width_after_height_resize, "afterHeightResize": after_height_resize,
                    "afterHeightFolderKeys": after_height_folder_keys,
                    "afterAssignment": after_assignment, "settled": settled, "resized": resized,
                    "tabOrder": tab_order, "coldFolderKeys": cold_folder_keys,
                    "afterResizeFolderKeys": after_resize_folder_keys,
                });
            }
        }
    }
    fs::create_dir_all(output).unwrap();
    fs::write(
        output.join("mount-native.json"),
        serde_json::to_vec_pretty(&reports).unwrap(),
    )
    .unwrap();
    println!("fixture: Breadcrumbs mount and host font registration captured.");
}

fn main() -> Result<(), Box<dyn Error>> {
    let mut args = std::env::args_os().skip(1);
    let output = PathBuf::from(args.next().expect("provide an evidence directory"));
    let options: Vec<_> = args.collect();
    let frameless = options.iter().any(|arg| arg == "--frameless");
    let boundaries = options.iter().any(|arg| arg == "--folder-boundaries");
    let backend = slint::BackendSelector::new()
        .backend_name("winit".into())
        .renderer_name("software".into());
    #[cfg(windows)]
    let backend =
        backend.with_winit_window_attributes_hook(|attributes| attributes.with_active(false));
    backend.select()?;
    if options.iter().any(|arg| arg == "--current-caption") {
        #[cfg(feature = "mount-font-probe")]
        return caption_edges::run(output, &options, frameless);
        #[cfg(not(feature = "mount-font-probe"))]
        return Err("build with --features mount-font-probe to use --current-caption".into());
    }
    if options.iter().any(|arg| arg == "--font-lifecycle") {
        #[cfg(feature = "mount-font-probe")]
        return font_lifecycle::run(output, &options, frameless);
        #[cfg(not(feature = "mount-font-probe"))]
        return Err("build with --features mount-font-probe to use --font-lifecycle".into());
    }
    if options.iter().any(|arg| arg == "--rtl-fonts") {
        #[cfg(feature = "mount-font-probe")]
        {
            let font_data = options
                .windows(2)
                .filter(|pair| pair[0] == "--rtl-font-file")
                .map(|pair| fs::read(&pair[1]))
                .collect::<Result<Vec<_>, _>>()?;
            slint::spawn_local(async move {
                capture_rtl_fonts(&output, font_data, frameless).await;
                slint::quit_event_loop().unwrap();
            })?;
            return Ok(slint::run_event_loop_until_quit()?);
        }
        #[cfg(not(feature = "mount-font-probe"))]
        return Err("build with --features mount-font-probe to use --rtl-fonts".into());
    }
    if options.iter().any(|arg| arg == "--mount") {
        #[cfg(feature = "mount-font-probe")]
        {
            let font_path = options
                .windows(2)
                .find(|pair| pair[0] == "--mount")
                .map(|pair| &pair[1])
                .ok_or("provide an unrelated local font file after --mount")?;
            let font = fs::read(font_path)?;
            slint::spawn_local(async move {
                capture_mounts(&output, font, frameless).await;
                slint::quit_event_loop().unwrap();
            })?;
            return Ok(slint::run_event_loop_until_quit()?);
        }
        #[cfg(not(feature = "mount-font-probe"))]
        return Err("build with --features mount-font-probe to use --mount".into());
    }
    let probe = Probe::new(frameless)?;
    probe.show()?;
    slint::spawn_local(async move {
        fs::create_dir_all(&output).unwrap();
        if boundaries {
            let mut profiles = json!({});
            for (size, large) in [("M", false), ("L", true)] {
                for (direction, rtl) in [("ltr", false), ("rtl", true)] {
                    probe.ui.set_large(large);
                    probe.ui.set_rtl(rtl);
                    profiles[format!("{size}-{direction}")] = probe.folder_boundaries().await;
                }
            }
            let report = json!({"platform": std::env::consts::OS, "profiles": profiles});
            fs::write(
                output.join("folder-boundaries-native.json"),
                serde_json::to_vec_pretty(&report).unwrap(),
            )
            .unwrap();
            // Leave a mapped window for the WSLg software-frame receipt.
            wait(1200).await;
            probe.resize(590).await;
            probe.ui.window().request_redraw();
            wait(250).await;
            println!("fixture: Breadcrumbs folder boundaries captured.");
            slint::quit_event_loop().unwrap();
            return;
        }
        let mut profiles = json!({});
        let mut interactions = json!({});
        let mut folder_keyboard = json!({});
        for (size, large) in [("M", false), ("L", true)] {
            for (direction, rtl) in [("ltr", false), ("rtl", true)] {
                probe.ui.set_large(large);
                probe.ui.set_rtl(rtl);
                probe.assert_chevron_direction().await;
                for (name, labels) in [
                    ("0", &SHORT[..0]),
                    ("1", &SHORT[..1]),
                    ("2", &SHORT[..2]),
                    ("4", &SHORT[..4]),
                    ("6", &SHORT[..]),
                    ("long", &LONG[..]),
                ] {
                    probe.use_rows(labels);
                    let widths: &[u32] = if labels.len() < 4 {
                        &[600, 200, 80, 600]
                    } else {
                        &FULL_SWEEP
                    };
                    let mut frames = Vec::new();
                    for &width in widths {
                        probe.resize(width).await;
                        frames.push(json!({
                            "width": width,
                            "inlineTabOrder": probe.tab_order(),
                            "visible": probe.ui.get_visible_count(),
                            "overflow": probe.ui.get_overflow_count(),
                        }));
                        if name == "6" && (width == 200 || width == 600) {
                            probe.capture(&output.join(format!("{size}-{direction}-{width}.png")));
                        }
                    }
                    let folders = probe.folders().await;
                    profiles[format!("{size}-{direction}-{name}")] =
                        json!({"frames": frames, "folders": folders});
                }
                interactions[format!("{size}-{direction}")] = probe.interactions().await;
                folder_keyboard[format!("{size}-{direction}")] = probe.folder_keyboard().await;
            }
        }
        let report = json!({"platform": std::env::consts::OS, "profiles": profiles,
            "interactions": interactions, "folderKeyboard": folder_keyboard});
        fs::write(
            output.join("native.json"),
            serde_json::to_vec_pretty(&report).unwrap(),
        )
        .unwrap();
        println!("fixture: Breadcrumbs intrinsic overflow, tab order and activation captured.");
        slint::quit_event_loop().unwrap();
    })
    .expect("start external breadcrumbs fixture");
    slint::run_event_loop()?;
    Ok(())
}
