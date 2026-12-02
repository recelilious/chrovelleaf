use chrovelleaf::menus::{self, Kind, Movement, Row};
use slint::{ComponentHandle, Model, ModelRc, SharedString, VecModel};

mod accessibility;
#[cfg(feature = "ime-probe")]
mod ime_probe;
mod trigger_modes;
mod verify;

slint::include_modules!();

fn model_row(row: &MenuRow) -> Row<'_> {
    Row {
        key: row.key.as_str(),
        parent_key: row.parent_key.as_str(),
        label: row.label.as_str(),
        search_text: row.search_text.as_str(),
        enabled: row.enabled,
        kind: match row.kind {
            MenuRowKind::Item => Kind::Item,
            MenuRowKind::Section => Kind::Section,
            MenuRowKind::Submenu => Kind::Submenu,
            MenuRowKind::Unavailable => Kind::Unavailable,
        },
    }
}

fn install_menu_logic(logic: MenuLogic<'_>) {
    logic.on_visible_rows(|model, parent, query| {
        let rows: Vec<_> = model.iter().collect();
        let keys: Vec<_> = rows.iter().map(model_row).collect();
        let visible = menus::visible_rows(&keys, parent.as_str(), query.as_str());
        ModelRc::new(VecModel::from(
            visible
                .into_iter()
                .map(|index| rows[index].clone())
                .collect::<Vec<_>>(),
        ))
    });
    logic.on_index_of(|rows, key| {
        rows.iter()
            .position(|row| row.key == key)
            .map_or(-1, |i| i as i32)
    });
    logic.on_navigate(|model, key, movement, query, wrap| {
        let rows: Vec<_> = model.iter().collect();
        let keys: Vec<_> = rows.iter().map(model_row).collect();
        let movement = match movement {
            MenuMovement::First => Movement::First,
            MenuMovement::Last => Movement::Last,
            MenuMovement::Next => Movement::Next,
            MenuMovement::Previous => Movement::Previous,
            MenuMovement::Keep => Movement::Keep,
            MenuMovement::Search => Movement::Search(query.as_str()),
        };
        SharedString::from(menus::navigate(&keys, key.as_str(), movement, wrap).unwrap_or_default())
    });
    logic.on_contains_key(|keys, key| keys.iter().any(|candidate| candidate == key));
    logic.on_toggle_key(|keys, key| {
        let mut keys: Vec<_> = keys.iter().collect();
        if let Some(index) = keys.iter().position(|candidate| *candidate == key) {
            keys.remove(index);
        } else {
            keys.push(key);
        }
        ModelRc::new(VecModel::from(keys))
    });
}

fn main() -> Result<(), slint::PlatformError> {
    let mut options = std::env::args_os().skip(1);
    let directory = options.next();
    #[cfg(feature = "ime-probe")]
    if directory.as_deref() == Some(std::ffi::OsStr::new("--ime-observe")) {
        let state = options.next().expect("IME probe state file");
        return ime_probe::run(state.into(), options.any(|option| option == "--frameless"));
    }
    let flags: Vec<_> = options.collect();
    if directory.as_deref() == Some(std::ffi::OsStr::new("--accessibility")) {
        let path = flags
            .first()
            .expect("command file for the accessibility fixture");
        return accessibility::run(path.into());
    }
    if flags.iter().any(|argument| argument == "--offscreen") {
        return verify::run_offscreen(directory.expect("artifact directory").into());
    }
    slint::BackendSelector::new()
        .backend_name("winit".into())
        .renderer_name("software".into())
        .select()?;
    if flags.iter().any(|argument| argument == "--trigger-modes") {
        return trigger_modes::run(
            directory.expect("artifact directory").into(),
            flags.iter().any(|argument| argument == "--frameless"),
        );
    }
    let window = MenuWindow::new()?;
    install_menu_logic(window.global::<MenuLogic>());
    if let Some(directory) = directory {
        window.set_frameless(flags.iter().any(|argument| argument == "--frameless"));
        verify::run(&window, directory.into());
    }
    window.run()
}
