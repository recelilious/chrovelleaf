use super::*;
use chrovelleaf::search_highlights::highlight_description;
use slint::{Color, SharedString, StyledText};

fn format_hits(
    _: SharedString,
    text: SharedString,
    query: SharedString,
    color: Color,
) -> StyledText {
    let hits: Vec<_> = text
        .match_indices(query.as_str())
        .map(|(start, hit)| start..start + hit.len())
        .collect();
    if hits.is_empty() {
        return StyledText::default();
    }
    highlight_description(&text, &hits, color)
}

#[cfg(all(test, feature = "fixture"))]
mod checks;

pub(super) fn setup(window: &CollectionsExample, state: &RefCell<State>) {
    let snippets = [
        ("settings.rs", "let theme = load_theme(&settings);"),
        ("palette.json", r#""theme": "midnight", "contrast": "auto""#),
        ("README.md", "Choose a theme before starting the application."),
        ("notes.txt", "中文 · 切换主题 theme，保留当前文件。"),
        ("locale.txt", "مظهر التطبيق · theme · תצוגה"),
        ("style.slint", "background: theme.canvas;"),
        ("tokens.txt", "Cafe\u{301} · theme · **literal markup**"),
        ("main.rs", "if let Some(theme) = current { save(theme); }"),
        ("history.md", "The first preview shipped with a single palette. The current theme follows your system settings."),
    ];
    let rows = snippets
        .iter()
        .map(|&(key, description)| ListViewRow {
            key: key.into(),
            label: key.into(),
            description: description.into(),
            ..Default::default()
        })
        .collect::<Vec<_>>();
    window.set_search_mode(true);
    window.set_list_width(480.);
    window.set_row_height(56.);
    window.on_mark(format_hits);
    configure(
        window,
        state,
        Rows::indexed(Rc::new(VecModel::from(rows)).into()),
        Mode::Single,
        Style::Highlight,
    );
}
