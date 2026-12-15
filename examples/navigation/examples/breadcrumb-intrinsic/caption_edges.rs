// SPDX-License-Identifier: Apache-2.0
use super::{font_lifecycle::register, wait, SHORT};
use i_slint_backend_testing::ElementHandle;
use serde_json::{json, Value};
use slint::{
    platform::{Key, PointerEventButton, WindowEvent},
    ComponentHandle, LogicalPosition, ModelRc, VecModel,
};
use std::{
    cell::RefCell,
    error::Error,
    ffi::OsString,
    fs,
    path::{Path, PathBuf},
    rc::Rc,
};

include!(concat!(env!("OUT_DIR"), "/breadcrumb-caption.rs"));

fn bounds(node: &ElementHandle) -> Value {
    let at = node.absolute_position();
    let size = node.size();
    json!({"x": at.x, "y": at.y, "width": size.width, "height": size.height})
}

fn find(ui: &BreadcrumbCaptionWindow, id: &str) -> ElementHandle {
    ElementHandle::find_by_element_id(ui, id)
        .next()
        .unwrap_or_else(|| panic!("missing visible element {id}"))
}

fn click(ui: &BreadcrumbCaptionWindow, position: LogicalPosition) {
    let button = PointerEventButton::Left;
    ui.window()
        .dispatch_event(WindowEvent::PointerMoved { position });
    ui.window()
        .dispatch_event(WindowEvent::PointerPressed { position, button });
    ui.window()
        .dispatch_event(WindowEvent::PointerReleased { position, button });
}

fn key(ui: &BreadcrumbCaptionWindow, key: Key) {
    ui.window()
        .dispatch_event(WindowEvent::KeyPressed { text: key.into() });
    ui.window()
        .dispatch_event(WindowEvent::KeyReleased { text: key.into() });
}

fn tab_order(ui: &BreadcrumbCaptionWindow, events: &RefCell<Vec<Value>>) -> Vec<String> {
    let mut order = Vec::new();
    ui.invoke_focus_before();
    for _ in 0..6 {
        key(ui, Key::Tab);
        if ui.get_after_focused() {
            order.push("after".into());
            return order;
        }
        if ui.get_adjacent_focused() {
            order.push("neighbor".into());
            continue;
        }
        key(ui, Key::Return);
        if ui.get_folder_open() {
            assert!(events.borrow().is_empty());
            order.push("folder".into());
            key(ui, Key::Escape);
        } else {
            let routed = events.take();
            assert_eq!(routed.len(), 1, "one action per inline ancestor");
            order.push(routed[0]["key"].as_str().unwrap().into());
        }
    }
    panic!("Tab did not reach the after control");
}

fn capture_raster(ui: &BreadcrumbCaptionWindow, path: &Path) {
    let frame = ui.window().take_snapshot().unwrap();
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

async fn capture(
    output: &Path,
    name: &str,
    profile: (&str, f32, &str),
    rtl: bool,
    front: bool,
    frameless: bool,
    keep_frame: bool,
) -> Value {
    let (layout, width, clip) = profile;
    let ui = BreadcrumbCaptionWindow::new().unwrap();
    ui.set_frameless(frameless);
    ui.set_rtl(rtl);
    ui.set_embedded(layout == "embedded");
    ui.set_clip_host(clip == "host");
    ui.set_clip_outer(clip == "outer");
    ui.set_front(front);
    ui.set_host_width(width);
    chrovelleaf::install_navigation_model!(ui.global::<NavigationModel>());
    let mut rows: Vec<_> = SHORT
        .iter()
        .enumerate()
        .map(|(index, label)| {
            let key = format!("k{index}");
            BreadcrumbData {
                key: key.clone().into(),
                accessible_label: key.into(),
                label: if index == 1 {
                    "Documents and the extended filing index"
                } else {
                    label
                }
                .into(),
                target: format!("#k{index}").into(),
                ..Default::default()
            }
        })
        .collect();
    rows.push(BreadcrumbData {
        key: "added".into(),
        accessible_label: "added".into(),
        label: "Final".into(),
        target: "#added".into(),
        ..Default::default()
    });
    ui.set_crumbs(ModelRc::new(VecModel::from(rows)));
    let events = Rc::new(RefCell::new(Vec::<Value>::new()));
    let routes = Rc::clone(&events);
    ui.on_activated(move |key, target| {
        routes
            .borrow_mut()
            .push(json!({"kind": "route", "key": key.as_str(), "value": target.as_str()}));
    });
    let neighbors = Rc::clone(&events);
    ui.on_neighbor_activated(move || {
        neighbors
            .borrow_mut()
            .push(json!({"kind": "neighbor", "value": "adjacent"}))
    });
    ui.show().unwrap();
    wait(20).await;
    ui.window()
        .dispatch_event(WindowEvent::WindowActiveChanged(true));
    let host = find(&ui, "BreadcrumbCaptionWindow::host");
    let outer = find(&ui, "BreadcrumbCaptionWindow::outer");
    let row = find(&ui, "Breadcrumbs::last");
    let label = row
        .query_descendants()
        .match_id("Breadcrumb::label")
        .find_first()
        .unwrap();
    let standalone = find(&ui, "BreadcrumbCaptionWindow::standalone");
    let at = host.absolute_position();
    let probe = if rtl {
        at.x - 2.5
    } else {
        at.x + host.size().width + 2.5
    };
    capture_raster(&ui, &output.join(format!("{name}.png")));
    click(
        &ui,
        LogicalPosition::new(probe, at.y + row.size().height / 2.),
    );
    let over_edge = events.take();
    let neighbor_focused = ui.get_adjacent_focused();
    let tab = tab_order(&ui, &events);
    let report = json!({"host": bounds(&host), "outer": bounds(&outer), "row": bounds(&row),
        "caption": bounds(&label), "standalone": bounds(&standalone),
        "neighborFocusedOnClick": neighbor_focused, "events": over_edge, "tab": tab});
    if keep_frame {
        wait(1250).await;
        ui.window().request_redraw();
        wait(250).await;
    }
    ui.hide().unwrap();
    report
}

pub(super) fn run(
    output: PathBuf,
    options: &[OsString],
    frameless: bool,
) -> Result<(), Box<dyn Error>> {
    for pair in options
        .windows(2)
        .filter(|pair| pair[0] == "--rtl-font-file")
    {
        register(fs::read(&pair[1])?)?;
    }
    slint::spawn_local(async move {
        fs::create_dir_all(&output).unwrap();
        let mut cases = serde_json::Map::new();
        for direction in ["ltr", "rtl"] {
            for (layout, width, clip) in [
                ("tight", 200., "none"),
                ("tight", 200., "host"),
                ("tight", 200., "outer"),
                ("embedded", 200., "none"),
                ("embedded", 200., "host"),
                ("embedded", 200., "outer"),
                ("roomy", 230., "none"),
            ] {
                for layer in ["back", "front"] {
                    let name = format!("{direction}-{layout}-{clip}-{layer}");
                    let case = capture(
                        &output,
                        &name,
                        (layout, width, clip),
                        direction == "rtl",
                        layer == "front",
                        frameless,
                        cases.is_empty(),
                    )
                    .await;
                    cases.insert(name, case);
                }
            }
        }
        fs::write(
            output.join("current-caption-native.json"),
            serde_json::to_vec_pretty(&cases).unwrap(),
        )
        .unwrap();
        println!("fixture: Breadcrumbs current caption and clipping captured.");
        slint::quit_event_loop().unwrap();
    })?;
    Ok(slint::run_event_loop_until_quit()?)
}
