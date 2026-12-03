// SPDX-License-Identifier: Apache-2.0
use serde_json::{json, Value};
use slint::{
    platform::{Key, PointerEventButton, WindowEvent},
    ComponentHandle, LogicalPosition, ModelRc, Rgba8Pixel, SharedPixelBuffer, Timer, VecModel,
};
use std::{
    cell::Cell,
    error::Error,
    fs,
    future::poll_fn,
    path::{Path, PathBuf},
    rc::Rc,
    task::Poll,
    time::{Duration, Instant},
};

include!(concat!(env!("OUT_DIR"), "/panel-motion.rs"));

fn rows() -> ModelRc<SideNavData> {
    let mut buffer = SharedPixelBuffer::<Rgba8Pixel>::new(14, 14);
    let pixels = buffer.make_mut_slice();
    for y in 3..11 {
        for x in 3..11 {
            if x == 3 || x == 10 || y == 3 || y == 10 {
                pixels[y * 14 + x] = Rgba8Pixel::new(0, 0, 0, 255);
            }
        }
    }
    let icon = slint::Image::from_rgba8(buffer);
    ModelRc::new(VecModel::from(
        [
            ("workspace", "", "Workspace", "", true, false, false),
            ("home", "", "Home", "#home", false, false, false),
            ("reports", "", "Reports", "", false, true, false),
            ("usage", "reports", "Usage", "#usage", false, false, false),
            ("admin", "", "Administration", "", true, false, false),
            ("blocked", "", "Blocked", "#blocked", false, false, true),
            ("settings", "", "Settings", "#settings", false, false, false),
        ]
        .map(
            |(key, parent, label, target, header, has_children, disabled)| SideNavData {
                key: key.into(),
                parent_key: parent.into(),
                label: label.into(),
                target: target.into(),
                header,
                has_children,
                disabled,
                icon: icon.clone(),
                ..Default::default()
            },
        )
        .to_vec(),
    ))
}

fn key(ui: &PanelMotionWindow, key: Key) {
    ui.window()
        .dispatch_event(WindowEvent::KeyPressed { text: key.into() });
    ui.window()
        .dispatch_event(WindowEvent::KeyReleased { text: key.into() });
}

fn click(ui: &PanelMotionWindow, x: f32, y: f32) {
    let position = LogicalPosition::new(x, y);
    let button = PointerEventButton::Left;
    ui.window()
        .dispatch_event(WindowEvent::PointerMoved { position });
    ui.window()
        .dispatch_event(WindowEvent::PointerPressed { position, button });
    ui.window()
        .dispatch_event(WindowEvent::PointerReleased { position, button });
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

fn millis(start: Instant) -> f64 {
    start.elapsed().as_secs_f64() * 1000.0
}

fn measure_ink(frame: &SharedPixelBuffer<Rgba8Pixel>) -> (Vec<f32>, u32) {
    let pixels = frame.as_slice();
    let width = frame.width() as usize;
    let background = pixels[0].r;
    let contrast = |x: usize, y: usize| u32::from(pixels[y * width + x].r.abs_diff(background));
    let mut icons = Vec::new();
    let mut first = None;
    for y in 16..285 {
        let marked = (31..45).any(|x| contrast(x, y) >= 22);
        if marked {
            first.get_or_insert(y);
        } else if let Some(top) = first.take() {
            if y - top >= 6 {
                icons.push((top + y - 1) as f32 / 2.0);
            }
        }
    }
    let header = (19..28)
        .flat_map(|y| (28..100).map(move |x| contrast(x, y)))
        .sum();
    (icons, header)
}

fn save_frame(directory: &Path, name: &str, frame: &SharedPixelBuffer<Rgba8Pixel>) {
    let file = fs::File::create(directory.join(format!("{name}.png"))).unwrap();
    let mut encoder = png::Encoder::new(file, frame.width(), frame.height());
    encoder.set_color(png::ColorType::Rgba);
    encoder.set_depth(png::BitDepth::Eight);
    encoder
        .write_header()
        .unwrap()
        .write_image_data(frame.as_bytes())
        .unwrap();
}

async fn trace(
    ui: &PanelMotionWindow,
    start_collapsed: bool,
    reverse_at: Option<f64>,
    check_blocked_pointer: bool,
    output: &Path,
    name: &str,
) -> Value {
    ui.set_route("#usage".into());
    ui.set_collapsed(start_collapsed);
    wait(450).await;
    assert_eq!(
        ui.get_panel_width(),
        if start_collapsed { 42. } else { 232. }
    );
    ui.invoke_focus_nav();
    key(ui, Key::Tab);
    let mut samples = Vec::new();
    let before = ui.window().take_snapshot().unwrap();
    let (icons, heading) = measure_ink(&before);
    samples.push(
        json!({"time": 0, "width": ui.get_panel_width(), "rail": ui.get_rail(),
                        "icons": icons, "headingInk": heading, "rows": ui.get_row_count()}),
    );
    let panel_count = ui.get_panel_activations();
    let route_count = ui.get_route_activations();
    // Let the event loop refresh its animation clock after the baseline readback.
    wait(1).await;
    let start = Instant::now();
    key(ui, Key::Return);
    let reversal = Rc::new(Cell::new(None));
    if let Some(deadline) = reverse_at {
        let reversal = Rc::clone(&reversal);
        let weak = ui.as_weak();
        Timer::single_shot(Duration::from_secs_f64(deadline / 1000.0), move || {
            let ui = weak.unwrap();
            if !ui.get_reduced_motion() && deadline > 200.0 {
                assert!(!ui.get_rail(), "reverse during the reveal");
            }
            let input_time = millis(start);
            let width_before = ui.get_panel_width();
            key(&ui, Key::Return);
            reversal.set(Some((input_time, width_before, ui.get_panel_width())));
        });
    }
    let mut tested_pointer = false;
    let mut image = None;
    while millis(start) < 610.0 {
        wait(16).await;
        let time = millis(start);
        if check_blocked_pointer && !ui.get_rail() && time < 335.0 && !tested_pointer {
            click(ui, 72., 56.);
            assert_eq!(
                ui.get_route_activations(),
                route_count,
                "{name} reveal pointer"
            );
            tested_pointer = true;
        }
        let snapshot = ui.window().take_snapshot().unwrap();
        let (icons, heading) = measure_ink(&snapshot);
        samples.push(json!({"time": time, "snapshotEnd": millis(start), "width": ui.get_panel_width(),
            "rail": ui.get_rail(), "icons": icons, "headingInk": heading, "rows": ui.get_row_count()}));
        if image.is_none() && time >= 300.0 {
            image = Some(snapshot);
        }
    }
    let reversed = reversal.get();
    assert_eq!(
        reversed.is_some(),
        reverse_at.is_some(),
        "{name} reversal input"
    );
    let expected_rail = !start_collapsed || reversed.is_some();
    assert_eq!(
        ui.get_panel_width(),
        if expected_rail { 42. } else { 232. },
        "{name}"
    );
    assert_eq!(ui.get_rail(), expected_rail, "{name}");
    assert_eq!(
        ui.get_row_count(),
        if expected_rail { 4 } else { 7 },
        "{name}"
    );
    assert_eq!(
        ui.get_panel_activations(),
        panel_count + 1 + i32::from(reversed.is_some()),
        "{name} keyboard actions retain footer focus"
    );
    assert_eq!(ui.get_route(), "#usage");
    assert_eq!(ui.get_route_activations(), route_count);
    assert_eq!(tested_pointer, check_blocked_pointer);
    save_frame(output, &format!("{name}-300ms"), &image.unwrap());
    json!({
        "reverseTime": reversed.map(|(time, _, _)| time),
        "reverseWidth": reversed.map(|(_, width, _)| width),
        "reverseWidthAfterInput": reversed.map(|(_, _, width)| width),
        "samples": samples, "ignoredRevealPointer": tested_pointer,
    })
}

fn main() -> Result<(), Box<dyn Error>> {
    let mut args = std::env::args_os().skip(1);
    let output = PathBuf::from(
        args.next()
            .expect("provide a directory for the private motion report"),
    );
    let frameless = args.any(|arg| arg == "--frameless");
    let backend = slint::BackendSelector::new()
        .backend_name("winit".into())
        .renderer_name("software".into());
    #[cfg(windows)]
    let backend =
        backend.with_winit_window_attributes_hook(|attributes| attributes.with_active(false));
    backend.select()?;
    let ui = PanelMotionWindow::new()?;
    ui.set_frameless(frameless);
    chrovelleaf::install_navigation_model!(ui.global::<NavigationModel>());
    ui.set_rows(rows());
    ui.show()?;
    ui.window()
        .dispatch_event(WindowEvent::WindowActiveChanged(true));
    let weak = ui.as_weak();
    slint::spawn_local(async move {
        let ui = weak.unwrap();
        fs::create_dir_all(&output).unwrap();
        let mut profiles = json!({});
        for (theme, dark) in [("light", false), ("dark", true)] {
            for (mode, reduced) in [("no-preference", false), ("reduce", true)] {
                ui.set_dark(dark);
                ui.set_reduced_motion(reduced);
                let profile = format!("{theme}-{mode}");
                let mut cases = json!({});
                for (name, collapsed, reverse) in [
                    ("collapse", false, None), ("expand", true, None),
                    ("reverse-width", true, Some(80.)), ("reverse-content", true, Some(295.)),
                ] {
                    cases[name] = trace(&ui, collapsed, reverse, name == "expand" && !reduced,
                        &output, &format!("{profile}-{name}")).await;
                }
                ui.set_collapsed(false);
                wait(460).await;
                let route_count = ui.get_route_activations();
                click(&ui, 72., 250.);
                assert_eq!(ui.get_route(), "#settings");
                assert_eq!(ui.get_route_activations(), route_count + 1);
                profiles[profile] = json!({"cases": cases, "selected": ui.get_route().to_string()});
            }
        }
        fs::write(output.join("native.json"), serde_json::to_vec_pretty(&json!({
            "platform": std::env::consts::OS, "backend": "winit/software",
            "sampling": "software window snapshots, not presentation timestamps", "profiles": profiles,
        })).unwrap()).unwrap();
        println!("fixture: SideNavPanel motion, focus and hit checks passed.");
        slint::quit_event_loop().unwrap();
    }).expect("schedule the SideNav motion trace");
    slint::run_event_loop()?;
    Ok(())
}
