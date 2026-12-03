// SPDX-License-Identifier: Apache-2.0
use slint::{
    platform::{
        software_renderer::{MinimalSoftwareWindow, RepaintBufferType},
        Platform, WindowAdapter,
    },
    ComponentHandle, Model, ModelRc, VecModel,
};
use std::rc::Rc;

slint::include_modules!();

struct Offscreen;

impl Platform for Offscreen {
    fn create_window_adapter(&self) -> Result<Rc<dyn WindowAdapter>, slint::PlatformError> {
        Ok(MinimalSoftwareWindow::new(RepaintBufferType::NewBuffer))
    }
}

#[cfg(not(feature = "adapter"))]
fn install_host_fallback(logic: &MenuLogic<'_>) {
    logic.on_visible_rows(|rows, parent, query| {
        let query = query.to_lowercase();
        ModelRc::new(VecModel::from(
            rows.iter()
                .filter(|row| row.parent_key == parent && row.label.to_lowercase().contains(&query))
                .collect::<Vec<_>>(),
        ))
    });
}

fn main() -> Result<(), slint::PlatformError> {
    slint::platform::set_platform(Box::new(Offscreen)).expect("install the offscreen platform");
    let window = AppWindow::new()?;
    let logic = window.global::<MenuLogic>();
    #[cfg(feature = "adapter")]
    chrovelleaf::install_menu_logic!(
        window.global::<MenuLogic>(),
        MaterialRow,
        MaterialKind,
        MaterialMovement
    );
    #[cfg(not(feature = "adapter"))]
    install_host_fallback(&logic);

    let localized = cfg!(feature = "localized");
    let cases = [
        ("nfc", "en-US", "Cafe\u{301}", "café", true, false),
        ("accent", "en-US", "Café", "cafe", true, false),
        ("supplementary", "en-US", "🍎Café", "🍎cafe", true, false),
        ("english-i", "en-US", "ISPARTA", "is", true, true),
        ("turkish-i", "tr-TR", "ISPARTA", "is", false, true),
        ("turkish-dotless", "tr-TR", "ISPARTA", "ıs", true, false),
        ("english-ring", "en-US", "Åre", "are", true, false),
        ("swedish-ring", "sv-SE", "Åre", "are", false, false),
        ("fixed-length", "de-DE", "Straße", "strasse", false, false),
        ("punctuation", "en-US", "A-B", "ab", false, false),
        ("split-surrogate", "en-US", "🍎", "\u{fffd}", false, false),
        ("replacement", "en-US", "🍎\u{fffd}", "\u{fffd}", true, true),
    ];
    let mode = if localized {
        "localized"
    } else if cfg!(feature = "adapter") {
        "rust-fallback"
    } else {
        "build-only"
    };
    println!("mode={mode}");
    for (id, locale, label, query, icu, lowercase) in cases {
        let row = MaterialRow {
            key: "candidate".into(),
            label: label.into(),
            enabled: true,
            ..Default::default()
        };
        logic.set_locale(locale.into());
        let rows = logic.invoke_visible_rows(
            ModelRc::new(VecModel::from(vec![row])),
            "".into(),
            query.into(),
        );
        let key = rows.row_data(0).map(|row| row.key);
        let expected = if localized { icu } else { lowercase };
        assert_eq!(rows.row_count(), usize::from(expected), "{id}");
        assert_eq!(key.as_deref(), expected.then_some("candidate"), "{id}");
        println!("{id}={expected}");
    }
    Ok(())
}
