// SPDX-License-Identifier: Apache-2.0
use crate::{
    install_menu_logic,
    trigger_modes::{key, wait},
    LocaleFilterWindow, MenuLogic, MenuRow, MenuRowKind,
};
use serde_json::{json, Value};
use slint::{platform::Key, ComponentHandle, ModelRc, PlatformError, VecModel};
use std::{fs, path::PathBuf};

const CANDIDATE: &str = "candidate";
type Case = (String, String, String, String, bool, bool);

fn install_override(logic: MenuLogic<'_>) {
    logic.on_visible_rows(|rows, _, query| {
        if query.is_empty() || query == "match" {
            rows
        } else {
            ModelRc::default()
        }
    });
}

async fn type_query(ui: &LocaleFilterWindow, locale: &str, label: &str, query: &str) {
    ui.invoke_reset();
    ui.global::<MenuLogic>().set_locale(locale.into());
    ui.set_rows(ModelRc::new(VecModel::from(vec![MenuRow {
        key: CANDIDATE.into(),
        label: label.into(),
        kind: MenuRowKind::Item,
        enabled: true,
        ..Default::default()
    }])));
    wait(35).await;
    ui.invoke_focus_input();
    key(ui.window(), query, None);
    wait(40).await;
    let typed = ui.get_query();
    // The native input path can compose an incoming key sequence before the matcher receives it.
    assert!(
        typed == query || (query == "Cafe\u{0301}" && typed == "Café"),
        "typed {typed:?}, expected {query:?}"
    );
    assert!(ui.get_input_focused());
}

async fn probe(ui: &LocaleFilterWindow, case: &Case) -> Value {
    let (id, locale, label, query, expected, _) = case;
    type_query(ui, locale, label, query).await;
    key(ui.window(), Key::DownArrow, None);
    wait(35).await;
    let visible = ui.get_focused_key() == CANDIDATE;
    assert_eq!(visible, *expected, "{id} keyboard-visible candidate");
    assert!(ui.get_input_focused(), "{id} editor receives virtual focus");
    let actions = ui.get_actions();
    key(ui.window(), Key::Return, None);
    wait(40).await;
    assert_eq!(ui.get_actions(), actions + i32::from(visible), "{id}");
    let committed = ui.get_committed();
    assert_eq!(committed, if visible { CANDIDATE } else { "" }, "{id}");
    if !ui.get_inline_mode() {
        assert_eq!(ui.get_choice(), committed, "{id} selected key");
    }
    json!({"locale": locale, "visible": visible, "inputFocused": true,
        "committed": visible.then_some(committed.as_str())})
}

async fn locale_change(ui: &LocaleFilterWindow) {
    type_query(ui, "tr-TR", "ISPARTA", "is").await;
    key(ui.window(), Key::DownArrow, None);
    assert!(ui.get_focused_key().is_empty());
    ui.global::<MenuLogic>().set_locale("en-US".into());
    wait(45).await;
    key(ui.window(), Key::DownArrow, None);
    assert_eq!(ui.get_focused_key(), CANDIDATE);
    ui.global::<MenuLogic>().set_locale("tr-TR".into());
    wait(45).await;
    assert!(ui.get_focused_key().is_empty());
    assert_eq!(ui.get_query(), "is");
    assert!(ui.get_input_focused());
}

pub fn run(directory: PathBuf, frameless: bool) -> Result<(), PlatformError> {
    let ui = LocaleFilterWindow::new()?;
    ui.set_frameless(frameless);
    assert_eq!(ui.global::<MenuLogic>().get_locale(), "en-US");
    install_menu_logic(ui.global::<MenuLogic>());
    let weak = ui.as_weak();
    slint::spawn_local(async move {
        let ui = weak.upgrade().expect("fixture is alive");
        let cases: Vec<Case> =
            serde_json::from_str(include_str!("locale-filter-cases.json")).unwrap();
        let mut results = json!({"platform": std::env::consts::OS, "backend": "winit/software",
            "localizedOptions": {"combo": {}, "autocomplete": {}}});
        for (kind, inline) in [("combo", false), ("autocomplete", true)] {
            ui.set_inline_mode(inline);
            for case in cases.iter().filter(|case| !case.5) {
                results["localizedOptions"][kind][&case.0] = probe(&ui, case).await;
            }
            locale_change(&ui).await;
        }
        results["localeChangedInPlace"] = json!(["combo", "autocomplete"]);
        for (kind, inline) in [("combo", false), ("autocomplete", true)] {
            ui.set_inline_mode(inline);
            install_override(ui.global::<MenuLogic>());
            if !inline {
                install_menu_logic(ui.global::<MenuLogic>());
            }
            for case in cases.iter().filter(|case| case.5) {
                results["localizedOptions"][kind][&case.0] = probe(&ui, case).await;
            }
            println!("{kind}: localized matching and custom matcher passed");
        }
        fs::create_dir_all(&directory).unwrap();
        fs::write(
            directory.join("observed.json"),
            serde_json::to_vec_pretty(&results).unwrap(),
        )
        .unwrap();
        slint::quit_event_loop().unwrap();
    })
    .expect("schedule the localized option trace");
    ui.run()
}
