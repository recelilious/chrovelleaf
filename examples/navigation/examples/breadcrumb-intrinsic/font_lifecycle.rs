// SPDX-License-Identifier: Apache-2.0
use super::{wait, BreadcrumbData, BreadcrumbWindow, Probe, LONG, SHORT};
use futures_channel::oneshot;
use i_slint_backend_testing::ElementHandle;
use serde_json::{json, Value};
use slint::{
    fontique_012::{fontique::Blob, shared_collection},
    platform::{Key, WindowEvent},
    ComponentHandle, ModelRc, VecModel,
};
use std::{
    error::Error,
    ffi::OsString,
    fs,
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicUsize, Ordering},
        mpsc, Arc,
    },
};

struct FontLoad {
    start: mpsc::Sender<()>,
    registered: oneshot::Receiver<Result<usize, String>>,
}

impl FontLoad {
    // The evidence driver releases file reads independently to observe a partially complete batch.
    // Only the registration result on the UI thread updates the host readiness binding.
    fn pending(ui: &BreadcrumbWindow, path: PathBuf, remaining: Arc<AtomicUsize>) -> Self {
        let (start, release) = mpsc::channel();
        let (reply, registered) = oneshot::channel();
        let ui = ui.as_weak();
        std::thread::spawn(move || {
            if release.recv().is_err() {
                return;
            }
            let data = fs::read(path).map_err(|err| err.to_string());
            slint::invoke_from_event_loop(move || {
                let result = data.and_then(register);
                if result.is_ok() && remaining.fetch_sub(1, Ordering::Relaxed) == 1 {
                    if let Some(window) = ui.upgrade() {
                        window.set_host_fonts_ready(true);
                    }
                }
                let _ = reply.send(result);
            })
            .unwrap();
        });
        Self { start, registered }
    }

    async fn complete(self) -> usize {
        self.start.send(()).unwrap();
        let faces = self.registered.await.unwrap().unwrap();
        wait(1).await;
        faces
    }
}

pub(super) fn register(data: Vec<u8>) -> Result<usize, String> {
    let families = shared_collection().register_fonts(Blob::new(Arc::new(data)), None);
    if families.is_empty() {
        return Err("the host font file registered no families".into());
    }
    Ok(families.len())
}

fn assign(probe: &Probe, labels: &[&str], replace: bool, append: bool) {
    let mut rows: Vec<_> = labels
        .iter()
        .enumerate()
        .map(|(index, label)| {
            let key = format!("k{index}");
            let label = if replace && index == 1 {
                "Documents and the extended filing index"
            } else {
                label
            };
            BreadcrumbData {
                key: key.clone().into(),
                label: label.into(),
                accessible_label: key.into(),
                target: format!("#k{index}").into(),
                ..Default::default()
            }
        })
        .collect();
    if append {
        rows.push(BreadcrumbData {
            key: "added".into(),
            accessible_label: "added".into(),
            label: "Final".into(),
            target: "#added".into(),
            ..Default::default()
        });
    }
    probe.ui.set_crumbs(ModelRc::new(VecModel::from(rows)));
}

fn rect(node: &ElementHandle) -> [f32; 4] {
    let at = node.absolute_position();
    let size = node.size();
    [at.x, at.y, size.width, size.height]
}

fn frame(probe: &Probe) -> Value {
    let ui = &probe.ui;
    let trail = ElementHandle::find_by_element_id(ui, "BreadcrumbWindow::trail")
        .next()
        .expect("the public trail is present");
    let inline: Vec<_> = ["first", "toggle", "middle", "previous", "last"]
        .into_iter()
        .filter_map(|id| {
            let node =
                ElementHandle::find_by_element_id(ui, &format!("Breadcrumbs::{id}")).next()?;
            let key = if id == "toggle" {
                "folder".into()
            } else {
                node.query_descendants()
                    .find_all()
                    .iter()
                    .find_map(ElementHandle::accessible_label)
                    .expect("the visible crumb has a stable accessible key")
            };
            let by_id = |id| {
                node.query_descendants()
                    .match_id(id)
                    .find_first()
                    .as_ref()
                    .map(rect)
            };
            let by_type = |name| {
                node.query_descendants()
                    .match_inherits(name)
                    .find_first()
                    .as_ref()
                    .map(rect)
            };
            Some(json!({"key": key.as_str(), "rect": rect(&node),
                "caption": by_id("Breadcrumb::label"), "link": by_id("Breadcrumb::action"),
                "icon": by_type("NavigationGlyph"), "separator": by_type("BreadcrumbChevron")}))
        })
        .collect();
    assert_eq!(
        inline.len(),
        (ui.get_visible_count() + i32::from(ui.get_overflow_count() > 0)) as usize,
        "inspect only visible rows"
    );
    let separators: Vec<_> = trail
        .query_descendants()
        .match_inherits("BreadcrumbChevron")
        .find_all()
        .iter()
        .map(rect)
        .collect();
    ui.set_width_sample_scale(32.);
    let advances: Vec<_> = (0..ui.get_visible_count() + ui.get_overflow_count())
        .map(|index| {
            ui.set_width_sample_index(index);
            ui.get_scaled_caption_width()
        })
        .collect();
    json!({"inline": inline, "trail": rect(&trail), "separators": separators,
        "advances": advances, "overflow": ui.get_overflow_count(),
        "font": ui.get_trail_font().as_str(), "ready": ui.get_host_fonts_ready(),
        "events": &*probe.events.borrow()})
}

fn folder(probe: &Probe) -> Value {
    if probe.ui.get_overflow_count() == 0 {
        return Value::Null;
    }
    // Use one input turn so a compositor activation change cannot interrupt the directed sequence.
    probe
        .ui
        .window()
        .dispatch_event(WindowEvent::WindowActiveChanged(true));
    let keys = probe.folder_keys();
    probe.open_folder(Key::DownArrow);
    let first = probe.activate_focused_option();
    probe.open_folder(Key::DownArrow);
    probe.key(Key::End);
    probe.key(Key::Escape);
    assert!(!probe.ui.get_open());
    probe.key(Key::UpArrow);
    assert!(probe.ui.get_open(), "Escape restores the folder trigger");
    let last = probe.activate_focused_option();
    probe.key(Key::DownArrow);
    assert!(
        probe.ui.get_open(),
        "activation restores the folder trigger"
    );
    probe.key(Key::Escape);
    assert!(probe.take_events().is_empty());
    json!({"keys": keys, "first": first, "last": last, "action": [last],
        "escaped": "folder", "restored": "folder"})
}

fn pointer_hits(probe: &Probe) -> Value {
    let ui = &probe.ui;
    ui.window()
        .dispatch_event(WindowEvent::WindowActiveChanged(true));
    let trail = ElementHandle::find_by_element_id(ui, "BreadcrumbWindow::trail")
        .next()
        .unwrap();
    let top = rect(&trail)[1];
    let nominal_height = if ui.get_large() { 40. } else { 32. };
    let mut targets = serde_json::Map::new();
    for (id, key) in [("first", "k0"), ("toggle", "folder")] {
        let Some(node) =
            ElementHandle::find_by_element_id(ui, &format!("Breadcrumbs::{id}")).next()
        else {
            continue;
        };
        let target = if id == "first" {
            node.query_descendants()
                .match_id("Breadcrumb::action")
                .find_first()
                .unwrap()
        } else {
            node.clone()
        };
        let [x, y, width, height] = rect(&target);
        let center = x + width / 2.;
        let mut points = vec![
            ("top", center, top + 0.5),
            ("center", center, y + height / 2.),
            ("bottom", center, top + nominal_height - 0.5),
        ];
        if id == "first" {
            if let Some(separator) = node
                .query_descendants()
                .match_inherits("BreadcrumbChevron")
                .find_first()
            {
                let [x, y, width, height] = rect(&separator);
                points.push(("separator", x + width / 2., y + height / 2.));
            }
        } else {
            let start = if ui.get_rtl() { x } else { x + width };
            let [x, y, width, height] = trail
                .query_descendants()
                .match_inherits("BreadcrumbChevron")
                .find_all()
                .iter()
                .map(rect)
                .find(|[x, _, width, _]| {
                    ((if ui.get_rtl() { x + width } else { *x }) - start).abs() < 0.05
                })
                .expect("the folder separator abuts the trigger");
            points.push(("separator", x + width / 2., y + height / 2.));
        }
        let outcomes = points
            .into_iter()
            .map(|(name, x, y)| {
                probe.click(x, y);
                let events = probe.take_events();
                let hit = if ui.get_open() {
                    assert!(events.is_empty());
                    probe.key(Key::Escape);
                    json!("button")
                } else if events.is_empty() {
                    Value::Null
                } else {
                    assert_eq!(events, ["k0"]);
                    json!("link")
                };
                (name.to_owned(), hit)
            })
            .collect();
        targets.insert(key.to_owned(), Value::Object(outcomes));
    }
    Value::Object(targets)
}

async fn later_batch(probe: &Probe, face: &Path, phases: &mut Value) -> usize {
    probe.ui.set_host_fonts_ready(false);
    let later = FontLoad::pending(&probe.ui, face.to_owned(), Arc::new(AtomicUsize::new(1)));
    wait(1).await;
    phases["secondPending"] = frame(probe);
    let registered = later.complete().await;
    phases["secondComplete"] = frame(probe);
    registered
}

struct Profile {
    size: &'static str,
    direction: &'static str,
    width: u32,
    phase: &'static str,
    count: usize,
}

async fn capture(
    profile: Profile,
    faces: &[PathBuf; 3],
    frameless: bool,
    keep_frame: bool,
) -> (String, Value) {
    let Profile {
        size,
        direction,
        width,
        phase,
        count,
    } = profile;
    let arabic = phase.starts_with("arabic-batch");
    let held = phase != "ready-size";
    let deferred = phase.starts_with("assigned");
    let labels = if count == 9 {
        &LONG[..]
    } else {
        &SHORT[..count]
    };
    let probe = Probe::new(frameless).unwrap();
    probe.ui.set_large(size == "L");
    probe.ui.set_rtl(direction == "rtl");
    probe.ui.set_trail_width(width as f32);
    if arabic {
        probe.ui.set_trail_font("Microsoft YaHei UI".into());
    }

    let mut pending = Vec::new();
    if held {
        let remaining = Arc::new(AtomicUsize::new(if arabic { 2 } else { 1 }));
        pending.push(FontLoad::pending(
            &probe.ui,
            faces[0].clone(),
            remaining.clone(),
        ));
        if arabic {
            pending.push(FontLoad::pending(&probe.ui, faces[1].clone(), remaining));
            if phase == "arabic-batch-1" {
                pending.reverse();
            }
        }
    } else {
        probe.ui.set_host_fonts_ready(true);
        wait(1).await;
    }
    if !deferred {
        assign(&probe, labels, false, false);
    }

    probe.show().unwrap();
    wait(20).await;
    let mut phases = json!({"mounted": frame(&probe)});
    if phase == "assigned-before-size" {
        assign(&probe, labels, false, false);
        wait(1).await;
    }
    phases["beforeCompletion"] = frame(&probe);
    let before = probe.measured_crumbs(if phase == "assigned-after-height" {
        0
    } else {
        count
    });
    let mut initial_registrations = Vec::new();
    while let Some(load) = pending.pop() {
        initial_registrations.push(load.complete().await);
        if !pending.is_empty() {
            phases["partialCompletion"] = frame(&probe);
        }
    }
    phases["afterCompletion"] = frame(&probe);
    let after = probe.measured_crumbs(before.len());
    if phase == "assigned-after-height" {
        assign(&probe, labels, false, false);
        wait(1).await;
    }
    phases["populated"] = frame(&probe);
    let first = folder(&probe);

    let later_before_resize = phase != "present-width";
    let mut later_registered = 0;
    if later_before_resize {
        later_registered = later_batch(&probe, &faces[2], &mut phases).await;
    }

    let mut replacement_width = None;
    if phase.ends_with("height") || arabic {
        probe.ui.set_extra_trail_height(8.);
    } else if phase.ends_with("width") {
        probe.resize(width + 1).await;
    } else {
        assign(&probe, labels, true, false);
        wait(1).await;
        phases["sameCount"] = frame(&probe);
        replacement_width = Some(probe.measured_crumbs(count)[1]);
        assign(&probe, labels, true, true);
    }
    wait(1).await;
    phases["invalidated"] = frame(&probe);
    if !later_before_resize {
        later_registered = later_batch(&probe, &faces[2], &mut phases).await;
    }
    let final_folder = folder(&probe);
    let hits = pointer_hits(&probe);
    if keep_frame {
        wait(1250).await;
        probe.resize(width - 1).await;
        probe.ui.window().request_redraw();
        wait(250).await;
    }
    probe.ui.hide().unwrap();
    let name = format!("{size}/{direction}/{width}/{phase}/{count}");
    let result = json!({"phases": phases, "firstFolder": first, "finalFolder": final_folder,
        "initialRegistrations": initial_registrations, "laterRegistration": later_registered,
        "measuredBefore": before, "measuredAfter": after, "replacementWidth": replacement_width,
        "pointerHits": hits});
    (name, result)
}

pub(super) fn run(
    output: PathBuf,
    options: &[OsString],
    frameless: bool,
) -> Result<(), Box<dyn Error>> {
    let files = |flag: &str| -> Vec<PathBuf> {
        options
            .windows(2)
            .filter(|pair| pair[0] == flag)
            .map(|pair| PathBuf::from(&pair[1]))
            .collect()
    };
    let faces: [PathBuf; 3] = files("--font-face")
        .try_into()
        .map_err(|_| "provide three --font-face paths")?;
    for font in files("--rtl-font-file") {
        register(fs::read(font)?)?;
    }
    slint::spawn_local(async move {
        let mut profiles = Vec::new();
        for size in ["M", "L"] {
            for direction in ["ltr", "rtl"] {
                for width in [200, 600] {
                    for phase in [
                        "present-height",
                        "present-width",
                        "assigned-before-size",
                        "assigned-after-height",
                        "ready-size",
                    ] {
                        profiles.push(Profile {
                            size,
                            direction,
                            width,
                            phase,
                            count: 6,
                        });
                    }
                }
            }
        }
        for (size, direction, width, count) in [
            ("M", "ltr", 600, 2),
            ("M", "ltr", 600, 4),
            ("L", "rtl", 360, 6),
            ("L", "rtl", 600, 9),
        ] {
            profiles.push(Profile {
                size,
                direction,
                width,
                phase: "present-height",
                count,
            });
        }
        for width in [200, 600] {
            for phase in ["arabic-batch-1", "arabic-batch-2"] {
                profiles.push(Profile {
                    size: "M",
                    direction: "rtl",
                    width,
                    phase,
                    count: 6,
                });
            }
        }
        let mut cases = serde_json::Map::new();
        for profile in profiles {
            let (name, case) = capture(profile, &faces, frameless, cases.is_empty()).await;
            cases.insert(name, case);
        }
        write_report(&output, cases);
        slint::quit_event_loop().unwrap();
    })?;
    Ok(slint::run_event_loop_until_quit()?)
}

fn write_report(output: &Path, cases: serde_json::Map<String, Value>) {
    fs::create_dir_all(output).unwrap();
    fs::write(
        output.join("font-lifecycle-native.json"),
        serde_json::to_vec_pretty(&cases).unwrap(),
    )
    .unwrap();
    println!("fixture: Breadcrumbs font lifecycle captured.");
}
