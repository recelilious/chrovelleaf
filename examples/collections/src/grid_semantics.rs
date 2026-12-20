use super::*;
use slint::platform::{Key, WindowEvent};
use slint::{ComponentHandle, Timer, TimerMode};
use std::{fs, path::Path, time::Duration};

struct GridState {
    model: Rows,
    items: Rc<VecModel<ListViewRow>>,
    lazy: Option<Rc<LazyRows>>,
    controller: Controller,
    user_changes: usize,
    actions: Vec<String>,
    row_focus: RowFocus,
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum RowFocus {
    Managed,
    Legacy,
    Reject,
    Unpublished,
}

fn item(key: &str, label: &str, disabled: bool) -> ListViewRow {
    ListViewRow {
        key: key.into(),
        label: label.into(),
        disabled,
        has_action: key == "a",
        ..Default::default()
    }
}

fn primary_rows() -> [ListViewRow; 3] {
    [
        item("a", "First", false),
        item("b", "Second", false),
        item("c", "Third", false),
    ]
}

impl GridState {
    fn replace(&mut self, rows: Vec<ListViewRow>) {
        self.items.set_vec(rows);
        self.model.refresh_index();
        self.controller.reconcile(&self.model);
    }

    fn select(&mut self, keys: &[&str]) {
        self.controller.set_selection(
            &self.model,
            Selection::Keys(keys.iter().map(|key| (*key).to_owned()).collect()),
        );
    }

    fn publish(&self, view: &GridSemanticsWindow) {
        view.set_focused_index(self.controller.focused_index().map_or(-1, |i| i as i32));
        view.set_selection_revision(view.get_selection_revision().wrapping_add(1));
    }

    fn report(&self, view: &GridSemanticsWindow, operation: &str) -> String {
        let keys = self
            .items
            .iter()
            .filter(|row| self.controller.selection().contains(&row.key))
            .map(|row| row.key.to_string())
            .collect::<Vec<_>>();
        let stats = if operation == "sample-outline" {
            unmanaged_focus_outline(view)
        } else {
            format!(
                "{},{}",
                view.get_realized_count(),
                self.lazy.as_ref().map_or(0, |model| model.reads.get()),
            )
        };
        format!(
            "{}\t{}\t{}\t{}\t{}\n",
            keys.join(","),
            self.user_changes,
            self.controller.focused_key().unwrap_or(""),
            self.actions.join(","),
            stats,
        )
    }
}

fn unmanaged_focus_outline(view: &GridSemanticsWindow) -> String {
    let image = view
        .window()
        .take_snapshot()
        .expect("capture unmanaged ListView");
    let has_outline = |scan: std::ops::Range<usize>| {
        scan.into_iter().any(|y| {
            let pixel = image.as_slice()[y * image.width() as usize + 400];
            [pixel.r, pixel.g, pixel.b] == [0x4b, 0x75, 0xff]
        })
    };
    // At scale 1 the fixture starts at (336, 108), and the third 40px row starts near y=188.
    format!("{},{}", has_outline(108..111), has_outline(186..191))
}

fn press(view: &GridSemanticsWindow, key: Key) {
    let key: slint::SharedString = key.into();
    view.window()
        .dispatch_event(WindowEvent::KeyPressed { text: key.clone() });
    view.window()
        .dispatch_event(WindowEvent::KeyReleased { text: key });
}

fn command(view: &GridSemanticsWindow, state: &RefCell<GridState>, command: &str) -> bool {
    match command {
        "copy" => view.invoke_focus_copy(),
        "focus" => view.invoke_focus_items(),
        "space" => press(view, Key::Space),
        "up" => press(view, Key::UpArrow),
        "down" => press(view, Key::DownArrow),
        "tab" => press(view, Key::Tab),
        "home" => press(view, Key::Home),
        "end" => {
            if let Some(lazy) = &state.borrow().lazy {
                lazy.reads.set(0);
            }
            press(view, Key::End);
        }
        "enter" => press(view, Key::Return),
        "escape" => press(view, Key::Escape),
        "focus-none" | "focus-single" | "focus-multiple" => {
            let mut state = state.borrow_mut();
            state.replace(vec![
                item("a", "Alpha", false),
                item("b", "Bravo", true),
                item("c", "Charlie", false),
            ]);
            let (mode, selection_mode, selected): (_, _, &[_]) = match command {
                "focus-none" => (Mode::None, CollectionSelectionMode::None, &[]),
                "focus-single" => (Mode::Single, CollectionSelectionMode::Single, &["a"]),
                _ => (
                    Mode::Multiple,
                    CollectionSelectionMode::Multiple,
                    &["a", "c"],
                ),
            };
            let GridState {
                controller,
                model,
                row_focus,
                ..
            } = &mut *state;
            *row_focus = RowFocus::Managed;
            controller.set_options(
                model,
                Options {
                    mode,
                    ..Options::default()
                },
            );
            state.select(selected);
            state.user_changes = 0;
            state.actions.clear();
            view.set_selection_mode(selection_mode);
            view.set_selection_style(CollectionSelectionStyle::Checkbox);
            view.set_handles_native_row_focus(true);
            view.set_show_unmanaged(false);
            state.publish(view);
        }
        "focus-managed-highlight"
        | "focus-legacy-highlight"
        | "focus-reject-highlight"
        | "focus-unpublished-highlight"
        | "focus-unmanaged" => {
            let row_focus = match command {
                "focus-managed-highlight" => RowFocus::Managed,
                "focus-reject-highlight" => RowFocus::Reject,
                "focus-unpublished-highlight" => RowFocus::Unpublished,
                _ => RowFocus::Legacy,
            };
            let mut state = state.borrow_mut();
            state.row_focus = row_focus;
            state.controller = Controller::new(Options {
                mode: Mode::Multiple,
                style: Style::Highlight,
                ..Options::default()
            });
            state.user_changes = 0;
            state.actions.clear();
            state.replace(vec![
                item("a", "Alpha", false),
                item("b", "Bravo", true),
                item("c", "Charlie", false),
            ]);
            view.set_show_inventory(false);
            view.set_show_unmanaged(command == "focus-unmanaged");
            view.set_selection_mode(CollectionSelectionMode::Multiple);
            view.set_selection_style(CollectionSelectionStyle::Highlight);
            view.set_handles_native_row_focus(row_focus != RowFocus::Legacy);
            state.publish(view);
        }
        "table-end" => view.invoke_scroll_items_to((state.borrow().model.len() - 1) as i32),
        "table-home" => view.invoke_scroll_items_to(0),
        "table-model" | "table-reorder" | "table-remove" | "table-empty" => {
            let mut state = state.borrow_mut();
            let rows = match command {
                "table-model" => primary_rows()
                    .into_iter()
                    .chain((3..60).map(|index| {
                        item(&format!("row-{index}"), &format!("Item {index}"), false)
                    }))
                    .collect(),
                "table-reorder" => {
                    let mut rows: Vec<_> = state.items.iter().collect();
                    rows.swap(0, 1);
                    rows
                }
                "table-remove" => state.items.iter().filter(|row| row.key != "a").collect(),
                _ => Vec::new(),
            };
            state.replace(rows);
            state.publish(view);
            view.set_show_inventory(true);
        }
        "one" | "two" | "clear" | "reorder" | "insert" | "remove-disabled" => {
            let mut state = state.borrow_mut();
            match command {
                "one" => state.select(&["a"]),
                "two" => state.select(&["a", "c"]),
                "clear" => state.select(&[]),
                "reorder" => state.replace(vec![
                    item("c", "Third", false),
                    item("a", "First", false),
                    item("b", "Second", false),
                ]),
                "insert" => state.replace(vec![
                    item("c", "Third", false),
                    item("d", "Fourth", true),
                    item("a", "First", false),
                    item("b", "Second", false),
                ]),
                _ => state.replace(vec![
                    item("c", "Third", false),
                    item("a", "First", false),
                    item("b", "Second", false),
                ]),
            }
            state.publish(view);
        }
        "million" => {
            let items = Rc::new(LazyRows::new(1_000_000, false));
            let mut state = state.borrow_mut();
            state.model = Rows::lazy(items.clone());
            state.lazy = Some(items);
            state.select(&[]);
            view.set_collection(Collection {
                rows: state.model.items.clone(),
            });
            state.publish(view);
        }
        "reorder-focus" => {
            let mut state = state.borrow_mut();
            state.replace(vec![
                item("c", "Charlie", false),
                item("b", "Bravo", true),
                item("a", "Alpha", false),
            ]);
            state.publish(view);
        }
        "remove-focus" => {
            let mut state = state.borrow_mut();
            state.replace(vec![item("b", "Bravo", true), item("a", "Alpha", false)]);
            state.publish(view);
        }
        "sample" | "sample-outline" => {}
        _ => return false,
    }
    true
}

pub fn run(directory: &Path) -> Result<(), Box<dyn Error>> {
    fs::create_dir_all(directory)?;
    let view = GridSemanticsWindow::new()?;
    chrovelleaf::install_menu_logic!(view.global::<MenuLogic>());
    let items = Rc::new(VecModel::from(Vec::from(primary_rows())));
    let model = Rows::indexed(ModelRc::from(items.clone()));
    view.set_collection(Collection {
        rows: model.items.clone(),
    });
    let state = Rc::new(RefCell::new(GridState {
        items,
        model,
        lazy: None,
        controller: Controller::new(Options {
            mode: Mode::Multiple,
            style: Style::Checkbox,
            disallow_empty: false,
        }),
        user_changes: 0,
        actions: Vec::new(),
        row_focus: RowFocus::Managed,
    }));
    let selected = state.clone();
    view.on_is_selected(move |key, _| selected.borrow().controller.selection().contains(&key));
    let events = state.clone();
    let weak = view.as_weak();
    view.on_dispatch(move |event| {
        let Some(view) = weak.upgrade() else {
            return false;
        };
        let mut state = events.borrow_mut();
        let GridState {
            model,
            controller,
            row_focus,
            ..
        } = &mut *state;
        let keyed_entry = event.intent == CollectionIntent::EnterView && !event.key.is_empty();
        if keyed_entry {
            match row_focus {
                RowFocus::Reject => return false,
                RowFocus::Unpublished => return true,
                _ => {}
            }
        }
        let change = if *row_focus == RowFocus::Legacy {
            controller.apply(model, input(&event), Instant::now())
        } else {
            apply_event(controller, model, &event)
        };
        if let Some(action) = change.action {
            state.actions.push(action);
        }
        if change.selection_changed {
            state.user_changes += 1;
        }
        state.publish(&view);
        change.handled
    });
    let request = directory.join("command");
    let receipt = directory.join("receipt");
    let mut last = String::new();
    let timer = Timer::default();
    let weak = view.as_weak();
    timer.start(TimerMode::Repeated, Duration::from_millis(20), move || {
        let Ok(next) = fs::read_to_string(&request) else {
            return;
        };
        let Some((serial, operation)) = next.trim().split_once('\t') else {
            return;
        };
        if next == last {
            return;
        }
        let Some(view) = weak.upgrade() else { return };
        if operation == "quit" {
            slint::quit_event_loop().unwrap();
            return;
        }
        if command(&view, &state, operation) {
            last = next.clone();
            record(&receipt, serial, &state.borrow().report(&view, operation))
                .expect("write grid fixture receipt");
        }
    });
    view.show()?;
    view.invoke_focus_copy();
    record(&directory.join("receipt"), "ready", "\t0\t\t\t0,0\n")?;
    slint::run_event_loop()?;
    Ok(())
}

fn record(path: &Path, serial: &str, state: &str) -> std::io::Result<()> {
    fs::write(path, format!("{serial}\t{state}"))
}
