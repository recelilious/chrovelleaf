// SPDX-License-Identifier: Apache-2.0

use super::{model, node, publish_table, publish_tree, update_first_column, State, TablesDemo};
use slint::{
    platform::{Key, WindowEvent},
    ComponentHandle, Model as _, SharedString, Timer, TimerMode,
};
use std::{cell::RefCell, fs, path::PathBuf, rc::Rc, time::Duration};

pub fn run(
    app: &TablesDemo,
    state: &Rc<RefCell<State>>,
    command_file: PathBuf,
) -> Result<(), slint::PlatformError> {
    app.set_fixture(true);
    app.set_drag_enabled(false);
    app.set_fixture_font("Liberation Sans".into());
    {
        let mut state = state.borrow_mut();
        state
            .tree_nodes
            .push(node("hidden", "archive", "Archived notes", false, false));
        state
            .tree_nodes
            .iter_mut()
            .find(|item| item.key == "archive")
            .unwrap()
            .has_children = true;
    }
    publish_tree(app, state, None);

    let weak = app.as_weak();
    let state = state.clone();
    let input = Timer::default();
    input.start(TimerMode::Repeated, Duration::from_millis(20), move || {
        let Ok(command) = fs::read_to_string(&command_file) else {
            return;
        };
        if let Some(app) = weak.upgrade() {
            send_input(&app, &state, command.trim());
        }
        fs::remove_file(&command_file).expect("acknowledge dispatched fixture input");
    });
    app.run()
}

fn send_input(app: &TablesDemo, state: &Rc<RefCell<State>>, command: &str) {
    let key = |text: SharedString| {
        app.window()
            .dispatch_event(WindowEvent::KeyPressed { text: text.clone() });
        app.window()
            .dispatch_event(WindowEvent::KeyReleased { text });
    };
    match command {
        "focus-table" => app.invoke_focus_table(),
        "focus-tree" => app.invoke_focus_tree(),
        "down" => key(Key::DownArrow.into()),
        "left" => key(Key::LeftArrow.into()),
        "right" => key(Key::RightArrow.into()),
        "up" => key(Key::UpArrow.into()),
        "home" => key(Key::Home.into()),
        "f2" => key(Key::F2.into()),
        "enter" => key(Key::Return.into()),
        "tab" => key(Key::Tab.into()),
        "backtab" => key(Key::Backtab.into()),
        "rtl" => app.set_rtl(true),
        "ltr" => app.set_rtl(false),
        "escape" => key(Key::Escape.into()),
        "end" => key(Key::End.into()),
        "remove-sort-options" => update_first_column(app, state, |column| column.sortable = false),
        "restore-sort-options" => update_first_column(app, state, |column| column.sortable = true),
        "tighten-column-bounds" => update_first_column(app, state, |column| {
            column.min_width = 146.0;
            column.max_width = 150.0;
        }),
        "widen-column-bounds" => update_first_column(app, state, |column| {
            column.min_width = 96.0;
            column.max_width = 220.0;
        }),
        "space" => key(Key::Space.into()),
        "move-first-row" => {
            let mut model = state.borrow_mut();
            let first = model.records.remove(0);
            model.records.insert(6, first);
            drop(model);
            publish_table(app, state);
        }
        "restore-first-row" => {
            let mut model = state.borrow_mut();
            let first = model.records.remove(6);
            model.records.insert(0, first);
            drop(model);
            publish_table(app, state);
        }
        "swap-first-columns" => {
            let columns = {
                let mut state = state.borrow_mut();
                state.columns.swap(0, 1);
                state.columns[0].offset = 0.0;
                state.columns[1].offset = state.columns[0].width;
                for row in &mut state.records {
                    let mut cells: Vec<_> = row.cells.iter().collect();
                    cells.swap(0, 1);
                    row.cells = model(cells);
                }
                state.columns.clone()
            };
            app.set_columns(model(columns));
            publish_table(app, state);
        }
        "table-tail" => app.invoke_table_jump(8, 3),
        other => panic!("unknown fixture input {other}"),
    }
}
