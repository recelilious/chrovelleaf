use crate::{ColorSpace, ColorValue, SwatchNameCase, SwatchNamesWindow};
use serde_json::Value;
use slint::{ComponentHandle, ModelRc, Timer, TimerMode, VecModel};
use std::{fs, path::Path, time::Duration};

pub fn run(plan: &Path, request: &Path, frameless: bool) -> Result<(), slint::PlatformError> {
    let plan: Value =
        serde_json::from_slice(&fs::read(plan).expect("read swatch name plan")).unwrap();
    let cases = plan["cases"].as_array().expect("swatch name cases");
    let window = SwatchNamesWindow::new()?;
    window.set_frameless(frameless);
    window.set_cases(ModelRc::new(VecModel::from(
        cases.iter().map(read_case).collect::<Vec<_>>(),
    )));
    let handle = window.as_weak();
    let request = request.to_path_buf();
    let timer = Timer::default();
    timer.start(TimerMode::Repeated, Duration::from_millis(40), move || {
        let Some(window) = handle.upgrade() else {
            return;
        };
        let Some(next) = fs::read(&request)
            .ok()
            .and_then(|bytes| serde_json::from_slice::<Value>(&bytes).ok())
        else {
            return;
        };
        let id = next["id"].as_str().expect("stage identifier");
        if window.get_stage() == id {
            return;
        }
        let locale = next["locale"].as_str().expect("stage locale");
        window.set_locale(locale.into());
        window.set_rtl(
            ["ar-", "fa-", "he-", "ps-"]
                .iter()
                .any(|&prefix| locale.starts_with(prefix)),
        );
        window.set_renamed(next["renamed"].as_bool().unwrap_or(false));
        window.set_stage(id.into());
    });
    window.run()
}

fn read_case(input: &Value) -> SwatchNameCase {
    let amount = |index: usize| input["channels"][index].as_f64().expect("color channel") as f32;
    let space = match input["space"].as_str().expect("color space") {
        "rgb" => ColorSpace::Rgb,
        "hsl" => ColorSpace::Hsl,
        "hsb" => ColorSpace::Hsb,
        other => panic!("unknown color space {other}"),
    };
    SwatchNameCase {
        probe_key: input["id"].as_str().expect("case identifier").into(),
        label: input["label"].as_str().unwrap_or_default().into(),
        value: ColorValue {
            space,
            first: amount(0),
            second: amount(1),
            third: amount(2),
            alpha: input["alpha"].as_f64().expect("alpha channel") as f32,
        },
    }
}
