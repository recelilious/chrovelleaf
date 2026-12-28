mod tree;
mod verify;

use chrovelleaf::collection::{Collection, Model};
use slint::{ComponentHandle, SharedString, VecModel};
use std::{cell::RefCell, error::Error, path::PathBuf, rc::Rc, time::Instant};
use tree::{focused_index, visible_rows, VisibleRows, FOLDER};

slint::include_modules!();

type Result<T> = std::result::Result<T, Box<dyn Error>>;
type SharedState = Rc<RefCell<Editor>>;

const NOTES: &str = "doc-notes";
const THEME: &str = "doc-theme";
const NOTES_TEXT: &str = "Notes for the observatory\n\nCheck the weather at dusk.\nBring a red flashlight and a spare notebook.";
const THEME_TEXT: &str =
    "Colors for the sky map\n\nNight sky: indigo\nGuide stars: warm white\nHorizon: muted lavender";

struct Document {
    key: &'static str,
    name: &'static str,
    text: SharedString,
}

impl Document {
    fn new(key: &'static str, name: &'static str, text: &str) -> Self {
        Self {
            key,
            name,
            text: text.into(),
        }
    }
}

struct Editor {
    docs: [Document; 2],
    active: usize,
    rows: VisibleRows,
    // The tree controller moves focus and activates items. The committed document
    // separately drives the visible tree selection, tab, path and editable buffer.
    nav: Collection,
    user_opens: usize,
    received: Vec<SharedString>,
}

impl Editor {
    fn new() -> Self {
        let docs = [
            Document::new(NOTES, "notes.txt", NOTES_TEXT),
            Document::new(THEME, "theme.txt", THEME_TEXT),
        ];
        let rows = visible_rows(&docs, true);
        let mut nav = Collection::default();
        nav.focus_key(&rows, NOTES);
        Self {
            docs,
            active: 0,
            rows,
            nav,
            user_opens: 0,
            received: Vec::new(),
        }
    }

    fn open(&mut self, ui: &TwoFiles, key: &str, user: bool) {
        if let Some(index) = self.docs.iter().position(|doc| doc.key == key) {
            self.user_opens += usize::from(user);
            if index != self.active {
                self.active = index;
                self.publish_document(ui);
                ui.set_host_switch(!user);
            }
        } else {
            ui.set_tab_key(self.docs[self.active].key.into());
        }
    }

    fn publish_document(&self, ui: &TwoFiles) {
        let doc = &self.docs[self.active];
        // Publish in one event turn. Assigning presentation properties can't invoke
        // the tab's selection-changed callback or TextInput's edited callback.
        ui.set_document(OpenDocument {
            key: doc.key.into(),
            name: doc.name.into(),
        });
        ui.set_tab_key(doc.key.into());
        ui.set_draft(doc.text.clone());
    }

    fn publish_tree(&self, ui: &TwoFiles) {
        ui.set_tree_rows(Rc::new(VecModel::from(self.rows.0.clone())).into());
        ui.set_tree_index(focused_index(&self.nav));
    }

    fn send_sample(&mut self, ui: &TwoFiles, permission: SharedString) {
        // In a real application, the recipient of this event would enforce policy.
        let label = match permission.as_str() {
            "chat" => "Chat",
            "read" => "Read",
            "edit" => "Edit",
            _ => return,
        };
        self.received.push(permission);
        ui.set_receipt(format!("Sample handler received {label}").into());
    }
}

fn connect(ui: &TwoFiles) -> SharedState {
    let state = Rc::new(RefCell::new(Editor::new()));
    {
        let state = state.borrow();
        ui.set_tabs_model(
            Rc::new(VecModel::from(
                state
                    .docs
                    .iter()
                    .map(|doc| TabEntry {
                        key: doc.key.into(),
                        label: doc.name.into(),
                        ..Default::default()
                    })
                    .collect::<Vec<_>>(),
            ))
            .into(),
        );
        state.publish_tree(ui);
        state.publish_document(ui);
    }
    ui.set_permission("chat".into());

    let shared = state.clone();
    ui.on_tree_index_of(move |key| shared.borrow().rows.index_of(&key).map_or(-1, |i| i as i32));

    let (shared, weak) = (state.clone(), ui.as_weak());
    ui.on_tree_focus(move |key| {
        let mut state = shared.borrow_mut();
        let Editor { nav, rows, .. } = &mut *state;
        nav.focus_key(rows, &key);
        weak.unwrap().set_tree_index(focused_index(nav));
    });

    let (shared, weak) = (state.clone(), ui.as_weak());
    ui.on_tree_expand(move |key, expanded| {
        if key == FOLDER {
            let mut state = shared.borrow_mut();
            state.rows = visible_rows(&state.docs, expanded);
            let Editor { rows, nav, .. } = &mut *state;
            nav.focus_key(rows, FOLDER);
            state.publish_tree(&weak.unwrap());
        }
    });

    let (shared, weak) = (state.clone(), ui.as_weak());
    ui.on_tree_event(move |event| {
        let ui = weak.unwrap();
        let mut state = shared.borrow_mut();
        let Editor { nav, rows, .. } = &mut *state;
        let change = nav.apply(rows, tree::input(&event), Instant::now());
        ui.set_tree_index(focused_index(nav));
        if let Some(key) = change.action {
            state.open(&ui, &key, true);
        }
        change.handled
    });

    let (shared, weak) = (state.clone(), ui.as_weak());
    ui.on_tab_requested(move |key| shared.borrow_mut().open(&weak.unwrap(), &key, true));

    let shared = state.clone();
    ui.on_edit(move |text| {
        let mut state = shared.borrow_mut();
        let active = state.active;
        state.docs[active].text = text;
    });

    let (shared, weak) = (state.clone(), ui.as_weak());
    ui.on_background_requested(move || {
        let mut state = shared.borrow_mut();
        let other = state.docs[1 - state.active].key;
        state.open(&weak.unwrap(), other, false);
    });

    let (shared, weak) = (state.clone(), ui.as_weak());
    ui.on_request_sent(move |permission| {
        shared.borrow_mut().send_sample(&weak.unwrap(), permission)
    });
    state
}

fn main() -> Result<()> {
    let args: Vec<_> = std::env::args_os().skip(1).collect();
    let destination = match args.as_slice() {
        [] => None,
        [flag, path] if flag == "--verify" => Some(PathBuf::from(path)),
        _ => return Err("usage: chrovelleaf-two-files [--verify OUTPUT_DIRECTORY]".into()),
    };
    if destination.is_some() {
        std::env::set_var("SLINT_SCALE_FACTOR", "1");
    }
    slint::BackendSelector::new()
        .backend_name("winit".into())
        .renderer_name("software".into())
        .select()?;
    let ui = TwoFiles::new()?;
    let state = connect(&ui);
    if let Some(destination) = destination {
        // Capture the settled focus and selection on every run.
        ui.global::<ChrovelleafTheme>().set_reduced_motion(true);
        verify::run(&ui, state, &destination)
    } else {
        ui.show()?;
        ui.invoke_focus_editor();
        slint::run_event_loop()?;
        ui.hide()?;
        Ok(())
    }
}
