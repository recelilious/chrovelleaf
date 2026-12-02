use crate::{ContentFlowWindow, FlowBounds};
use serde_json::json;
use slint::{ComponentHandle, Model};
use std::{fs, path::PathBuf, time::Duration};

pub fn run(path: PathBuf, font: slint::SharedString) -> Result<(), slint::PlatformError> {
    let window = ContentFlowWindow::new()?;
    window.set_test_font(font);
    window.show()?;
    capture_profile(window.as_weak(), path, Vec::new(), 14.0);
    slint::run_event_loop()
}

fn capture_profile(
    weak: slint::Weak<ContentFlowWindow>,
    path: PathBuf,
    mut profiles: Vec<serde_json::Value>,
    size: f32,
) {
    let window = weak.upgrade().expect("flow window");
    window.set_test_size(size);
    slint::Timer::single_shot(Duration::from_millis(100), move || {
        let window = weak.upgrade().expect("flow window");
        let to_json = |bounds: &FlowBounds, x: f32, y: f32| json!({ "x": bounds.x - x, "y": bounds.y - y, "width": bounds.width, "height": bounds.height });
        let cases: Vec<_> = window
            .get_samples()
            .iter()
            .map(|sample| {
                json!({
                    "name": sample.name.as_str(),
                    "box": to_json(&sample.r#box, sample.r#box.x, sample.r#box.y),
                    "children": sample.children.iter().map(|child|
                        to_json(&child, sample.r#box.x, sample.r#box.y)).collect::<Vec<_>>(),
                })
            })
            .collect();
        profiles
            .push(json!({ "size": size, "font": window.get_test_font().as_str(), "scale": window.window().scale_factor(), "cases": cases }));
        if size == 14.0 {
            capture_profile(weak, path, profiles, 17.0);
        } else {
            fs::write(path, serde_json::to_vec_pretty(&profiles).unwrap())
                .expect("write native flow capture");
            // Keep a drawable window long enough for the WSLg protocol probe.
            slint::Timer::single_shot(Duration::from_secs(2), || slint::quit_event_loop().unwrap());
        }
    });
}
