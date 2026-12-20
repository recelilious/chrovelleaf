// SPDX-License-Identifier: Apache-2.0
use super::*;

impl Trace {
    pub(super) fn tab(&self, reverse: bool) {
        if reverse {
            self.modified(Key::Shift, Key::Tab);
        } else {
            self.key(Key::Tab);
        }
    }

    fn tab_state(&self, revision: i32) -> String {
        let state = self.state.borrow();
        let focus = if self.window.get_before_focused() {
            "before"
        } else if self.window.get_after_focused() {
            "after"
        } else if self.window.get_list_focused() {
            if let Some(index) = state.controller.focused_index() {
                let top = index as f32 * 40.0 - self.window.get_scroll_offset();
                if !(0.0..=118.0).contains(&top) {
                    return format!("clipped row {index} at {top}");
                }
            }
            state.controller.focused_key().unwrap_or("grid")
        } else {
            "other"
        };
        let Selection::Keys(keys) = state.controller.selection() else {
            return "unexpected complement".into();
        };
        let mut selected = keys.iter().map(String::as_str).collect::<Vec<_>>();
        selected.sort_unstable();
        let changes = self.window.get_selection_revision() - revision;
        format!("{focus}/{}/{changes}", selected.join(","))
    }

    pub(super) fn compare_tab_entry(&self) -> Result<(), Box<dyn Error>> {
        let cases = fs::read_to_string(self.output.join("listview-tab-entry.tsv"))?;
        let mut failures = Vec::new();
        let mut count = 0;
        for line in cases.lines() {
            let fields = line.split('\t').collect::<Vec<_>>();
            let [name, mode, style, size, disabled, selected, from, expected @ ..] = &fields[..]
            else {
                return Err("incomplete ListView traversal".into());
            };
            let mode = match *mode {
                "none" => Mode::None,
                "single" => Mode::Single,
                "multiple" => Mode::Multiple,
                _ => return Err("invalid mode".into()),
            };
            let style = match *style {
                "checkbox" => Style::Checkbox,
                "highlight" => Style::Highlight,
                _ => return Err("invalid style".into()),
            };
            let size = size.parse()?;
            if size > 6 {
                self.reset(size, false, mode, style);
            } else {
                self.window.invoke_focus_before();
                let items = (0..size)
                    .map(|i| {
                        let mut item = row(i, false);
                        item.disabled = disabled.split(',').any(|id| id == item.key.as_str());
                        item
                    })
                    .collect::<Vec<_>>();
                configure(
                    &self.window,
                    &self.state,
                    Rows::indexed(ModelRc::from(Rc::new(VecModel::from(items)))),
                    mode,
                    style,
                );
                self.window.invoke_scroll_to_row(0);
            }
            if !selected.is_empty() {
                let mut state = self.state.borrow_mut();
                let State {
                    model, controller, ..
                } = &mut *state;
                controller.set_selection(
                    model.as_ref().unwrap(),
                    Selection::Keys(selected.split(',').map(String::from).collect()),
                );
                drop(state);
                self.window
                    .set_selection_revision(self.window.get_selection_revision() + 1);
            }
            let reverse = *from == "after";
            if reverse {
                self.window.invoke_focus_after();
            }
            let revision = self.window.get_selection_revision();
            self.state.borrow_mut().focus_trace = Some(Vec::new());
            // No frame or delay between inputs. The first arrow must already belong to the list.
            let mut states = Vec::new();
            self.tab(reverse);
            states.push(self.tab_state(revision));
            self.key(if reverse {
                Key::UpArrow
            } else {
                Key::DownArrow
            });
            states.push(self.tab_state(revision));
            for direction in [reverse, !reverse, !reverse] {
                self.tab(direction);
                states.push(self.tab_state(revision));
            }
            let log = self.state.borrow_mut().focus_trace.take().unwrap();
            let events = if reverse {
                ["reverse", "leave", "forward", "leave"]
            } else {
                ["forward", "leave", "reverse", "leave"]
            };
            if states != expected || log != events {
                failures.push(format!(
                    "{name} {from}: {states:?} expected {expected:?}, events {log:?}"
                ));
            }
            count += 1;
        }
        if count != 20 || !failures.is_empty() {
            return Err(format!(
                "{count} traversals, {} failures\n{}",
                failures.len(),
                failures.join("\n")
            )
            .into());
        }
        self.check_tab_paths();
        println!("Matched {count} ListView traversals ({} states)", count * 5);
        Ok(())
    }

    fn check_tab_paths(&self) {
        // Moving focus programmatically must not suppress an immediate Backtab.
        self.reset(6, false, Mode::Multiple, Style::Checkbox);
        self.window.invoke_focus_list();
        self.window.invoke_focus_after();
        self.state.borrow_mut().focus_trace = Some(Vec::new());
        self.key(Key::Backtab);
        assert_eq!(
            self.state.borrow_mut().focus_trace.take().unwrap(),
            ["reverse"]
        );
        assert_eq!(self.window.get_focused_index(), 0);
        self.key(Key::Backtab);
        assert!(self.window.get_before_focused());
        self.reset(6, false, Mode::Multiple, Style::Checkbox);
        self.window.invoke_focus_after();
        self.key(Key::Backtab);
        assert_eq!(self.window.get_focused_index(), 5);
        self.key(Key::Backtab);
        assert!(self.window.get_before_focused());
        self.reset(6, true, Mode::Multiple, Style::Checkbox);
        self.window.invoke_focus_after();
        self.tab(true);
        self.key(Key::Home);
        self.key(Key::Return);
        assert_eq!(self.state.borrow().actions, ["a"]);
        self.tab(false);
        assert!(self.window.get_after_focused());
        self.reset(6, true, Mode::Multiple, Style::Checkbox);
        self.window.invoke_focus_list();
        assert_eq!(self.window.get_focused_index(), 0);
        self.tab(false);
        assert!(self.window.get_after_focused());
        self.click(130.0, 133.0);
        assert_eq!(self.window.get_focused_index(), 2);
        self.tab(false);
        assert!(self.window.get_after_focused());
        self.tab(true);
        assert_eq!(self.window.get_focused_index(), 2);
        self.window.set_list_visible(false);
        self.window.invoke_focus_after();
        self.tab(true);
        assert!(self.window.get_before_focused());
        self.window.set_list_visible(true);
        self.window.set_list_enabled(false);
        self.tab(false);
        assert!(self.window.get_after_focused());
        self.tab(true);
        assert!(self.window.get_before_focused());
    }
}
