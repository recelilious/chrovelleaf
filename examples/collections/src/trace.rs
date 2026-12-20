use super::*;
use slint::platform::{Key, PointerEventButton, WindowEvent};
use slint::{ComponentHandle, LogicalPosition, SharedString};
use std::{fs, future::poll_fn, path::PathBuf, task::Poll, time::Duration};

mod checkbox_entry;
mod loading;
mod presentation;
mod tab_entry;
pub use presentation::run_presentation;

struct Trace {
    window: CollectionsExample,
    state: Rc<RefCell<State>>,
    output: PathBuf,
    theme: &'static str,
    lines: String,
}

impl Trace {
    fn reset(&self, count: usize, action: bool, mode: Mode, style: Style) -> Rc<LazyRows> {
        self.window.invoke_focus_before();
        self.move_to(400.0, 230.0);
        self.window.set_loading(false);
        self.window.set_loading_more(false);
        self.window.set_has_more(false);
        let items = Rc::new(LazyRows::new(count, action));
        configure(
            &self.window,
            &self.state,
            Rows::lazy(items.clone()),
            mode,
            style,
        );
        self.window.invoke_scroll_to_row(0);
        items
    }

    fn send(&self, event: WindowEvent) {
        self.window.window().dispatch_event(event);
    }

    fn press(&self, text: impl Into<SharedString>) {
        self.send(WindowEvent::KeyPressed { text: text.into() });
    }

    fn release(&self, text: impl Into<SharedString>) {
        self.send(WindowEvent::KeyReleased { text: text.into() });
    }

    fn key(&self, text: impl Into<SharedString>) {
        let text = text.into();
        self.press(text.clone());
        self.release(text);
    }

    fn modified(&self, modifier: Key, key: impl Into<SharedString>) {
        self.press(modifier);
        self.key(key);
        self.release(modifier);
    }

    fn move_to(&self, x: f32, y: f32) {
        self.send(WindowEvent::PointerMoved {
            position: LogicalPosition::new(x, y),
        });
    }

    fn down(&self, x: f32, y: f32) {
        self.move_to(x, y);
        self.send(WindowEvent::PointerPressed {
            position: LogicalPosition::new(x, y),
            button: PointerEventButton::Left,
        });
    }

    fn up(&self, x: f32, y: f32) {
        self.send(WindowEvent::PointerReleased {
            position: LogicalPosition::new(x, y),
            button: PointerEventButton::Left,
        });
    }

    fn click(&self, x: f32, y: f32) {
        self.down(x, y);
        self.up(x, y);
    }

    fn record(&mut self, group: &str, step: &str) {
        let state = self.state.borrow();
        let focus = if self.window.get_list_focused() {
            state.controller.focused_key().unwrap_or("")
        } else {
            ""
        };
        let model = state.model.as_ref().unwrap();
        let mut selected = Vec::new();
        let mut ordered = Vec::new();
        if model.len() <= 6 {
            for index in 0..model.len() {
                let row = model.row(index).unwrap();
                if group == "mutations" {
                    ordered.push(row.key.clone());
                }
                if !row.disabled && state.controller.selection().contains(&row.key) {
                    selected.push(row.key)
                }
            }
            selected.sort();
        }
        self.lines.push_str(&format!(
            "{}\t{}\t{}\t{}\t{}\t{}\t{}\t{}\t{}\n",
            self.theme,
            group,
            step,
            focus,
            selected.join(","),
            state.actions.join(","),
            self.window.get_scroll_offset(),
            self.window.get_realized_count(),
            ordered.join(",")
        ));
    }

    fn snapshot(&self, name: &str) -> Result<u128, Box<dyn Error>> {
        let start = Instant::now();
        let image = self.window.window().take_snapshot()?;
        let time_us = start.elapsed().as_micros();
        if (image.width(), image.height()) != (420, 240) {
            return Err(format!(
                "set SLINT_SCALE_FACTOR=1, got {}×{}",
                image.width(),
                image.height()
            )
            .into());
        }
        fs::write(
            self.output.join(format!("{}-{name}.rgba", self.theme)),
            image.as_bytes(),
        )?;
        Ok(time_us)
    }

    fn capture(&mut self, group: &str, step: &str) -> Result<(), Box<dyn Error>> {
        self.record(group, step);
        self.snapshot(&format!("{group}-{step}"))?;
        Ok(())
    }

    async fn scenario(&mut self) -> Result<(), Box<dyn Error>> {
        let group = "checkbox";
        self.reset(6, true, Mode::Multiple, Style::Checkbox);
        self.capture(group, "idle")?;
        self.move_to(130.0, 53.0);
        self.capture(group, "hover")?;
        self.down(130.0, 53.0);
        wait(160).await;
        self.capture(group, "pressed")?;
        self.move_to(400.0, 230.0);
        self.up(400.0, 230.0);
        self.record(group, "cancelled");
        self.click(130.0, 53.0);
        self.record(group, "primary-action");
        self.down(20.0, 53.0);
        wait(160).await;
        self.move_to(130.0, 53.0);
        self.up(130.0, 53.0);
        self.record(group, "checkbox-cancelled");
        self.click(20.0, 53.0);
        self.move_to(400.0, 230.0);
        self.capture(group, "checked")?;
        self.press(Key::Shift);
        self.click(130.0, 133.0);
        self.release(Key::Shift);
        self.record(group, "pointer-range");
        self.key(Key::Home);
        self.capture(group, "keyboard-focus")?;
        self.key(Key::Return);
        self.record(group, "enter-with-selection");
        self.key(Key::Escape);
        self.click(130.0, 93.0);
        self.record(group, "disabled");
        self.window.invoke_focus_before();
        self.key(Key::Tab);
        self.key(Key::DownArrow);
        self.record(group, "skip-disabled");
        self.key(Key::Space);
        self.record(group, "space");
        self.modified(Key::Shift, Key::DownArrow);
        self.record(group, "keyboard-range");
        self.modified(Key::Control, "a");
        self.record(group, "select-all");
        self.key(Key::Escape);
        self.key("e");
        self.record(group, "typeahead");
        self.key(Key::End);
        assert!(self.window.get_scroll_offset() > 0.0);
        self.record(group, "end");
        self.key(Key::Tab);
        self.record(group, "tab-out");

        let group = "highlight";
        self.reset(6, true, Mode::Multiple, Style::Highlight);
        self.key(Key::Tab);
        self.record(group, "enter");
        self.key(Key::DownArrow);
        self.capture(group, "arrow-selection")?;
        self.click(130.0, 53.0);
        self.click(130.0, 53.0);
        self.move_to(400.0, 230.0);
        self.capture(group, "double-action")?;
        self.press(Key::Control);
        self.click(130.0, 133.0);
        self.release(Key::Control);
        self.record(group, "modifier-selection");

        let group = "single";
        self.reset(6, false, Mode::Single, Style::Checkbox);
        self.click(130.0, 53.0);
        self.record(group, "single-selected");
        self.click(130.0, 133.0);
        self.record(group, "single-replaced");
        self.click(130.0, 133.0);
        self.record(group, "single-cleared");
        self.reset(6, true, Mode::None, Style::Checkbox);
        self.click(130.0, 53.0);
        self.record("none", "action-only");

        for (group, count) in [("large", 10_000), ("million", 1_000_000)] {
            let rows = self.reset(count, false, Mode::Multiple, Style::Checkbox);
            self.key(Key::Tab);
            self.record(group, "first");
            let before_select_all = rows.reads.get();
            self.modified(Key::Control, "a");
            let rev = self.window.get_selection_revision();
            let first = rows.reads.get() - before_select_all;
            let before_repeat = rows.reads.get();
            self.modified(Key::Control, "a");
            let repeat = rows.reads.get() - before_repeat;
            assert_eq!(self.window.get_selection_revision(), rev);
            assert!(
                matches!(self.state.borrow().controller.selection(), Selection::AllExcept(keys) if keys.is_empty())
            );
            let realized = self.window.get_realized_count();
            assert!(
                realized > 0 && first <= 4 * realized as usize && repeat == 0,
                "select-all read {first} rows for {realized} delegates, repeat read {repeat}"
            );
            self.lines.push_str(&format!(
                "select-all\t{}\t{count}\t{first}\t{repeat}\t{realized}\n",
                self.theme
            ));
            self.key(Key::Escape);
            self.key(Key::Space);
            let before = rows.reads.get();
            self.key(Key::End);
            assert_eq!(self.window.get_focused_index(), (count - 1) as i32);
            assert!(self.window.get_first_realized() >= count as i32 - 7);
            assert!(self.window.get_realized_count() <= 6);
            let capture_us = self.snapshot(&format!("{group}-last"))?;
            let reads = rows.reads.get() - before;
            assert!(reads < 100, "{reads} model reads for End");
            self.lines.push_str(&format!(
                "metric\t{}\t{count}\t{reads}\t{capture_us}\n",
                self.theme
            ));
            self.record(group, "last");
            self.key(Key::Home);
            assert!(self.state.borrow().controller.selection().contains("a"));
            assert!(self.window.get_first_realized() <= 1);
        }
        self.reset(0, false, Mode::Multiple, Style::Checkbox);
        self.snapshot("empty")?;
        self.window.set_loading(true);
        self.snapshot("loading")?;
        Ok(())
    }

    async fn check_loading(&self) {
        self.reset(3, false, Mode::Multiple, Style::Checkbox);
        self.window.set_has_more(true);
        wait(30).await;
        assert_eq!(self.state.borrow().load_requests, 1);
        self.window.set_loading_more(true);
        self.window.set_load_generation(1);
        wait(30).await;
        assert_eq!(self.state.borrow().load_requests, 1);
        self.window.set_loading_more(false);
        wait(30).await;
        assert_eq!(self.state.borrow().load_requests, 2);
        wait(30).await;
        assert_eq!(self.state.borrow().load_requests, 2);
    }

    fn check_scrolling_and_repeat(&self) {
        self.reset(30, false, Mode::Multiple, Style::Checkbox);
        self.key(Key::Tab);
        self.press(Key::DownArrow);
        self.send(WindowEvent::KeyPressRepeated {
            text: Key::DownArrow.into(),
        });
        self.release(Key::DownArrow);
        assert_eq!(self.window.get_focused_index(), 3);
        self.press(Key::Space);
        self.send(WindowEvent::KeyPressRepeated {
            text: Key::Space.into(),
        });
        self.release(Key::Space);
        assert!(self.state.borrow().controller.selection().contains("d"));
        self.send(WindowEvent::PointerScrolled {
            position: LogicalPosition::new(130.0, 53.0),
            delta_x: 0.0,
            delta_y: -140.0,
        });
        assert!(self.window.get_scroll_offset() >= 100.0);
        assert!(self.window.get_first_realized() > 0);
        self.window.invoke_scroll_to_row(0);
        assert!(self.state.borrow().controller.selection().contains("d"));
    }

    fn check_model_mutations(&mut self) {
        let group = "mutations";
        self.reset(0, false, Mode::Multiple, Style::Checkbox);
        let rows = Rc::new(VecModel::from(
            (0..6).map(|i| row(i, false)).collect::<Vec<_>>(),
        ));
        configure(
            &self.window,
            &self.state,
            Rows::indexed(ModelRc::from(rows.clone())),
            Mode::Multiple,
            Style::Checkbox,
        );
        self.window.invoke_scroll_to_row(0);
        self.click(20.0, 53.0);
        self.click(20.0, 133.0);
        assert_eq!(self.window.get_focused_index(), 2);
        self.record(group, "before");
        self.update_rows(&rows, &[2, 0, 1, 3, 4, 5], &[]);
        assert_eq!(self.window.get_focused_index(), 0);
        assert!(self.state.borrow().controller.selection().contains("c"));
        assert!(self.state.borrow().controller.selection().contains("a"));
        self.record(group, "reordered");
        self.update_rows(&rows, &[0, 1, 3, 4, 5], &[]);
        assert!(self.state.borrow().controller.selection().contains("c"));
        self.update_rows(&rows, &[2, 0, 1, 3, 4, 5], &[]);
        assert!(self.state.borrow().controller.selection().contains("c"));
        self.key(Key::Home);
        self.update_rows(&rows, &[0, 1, 3, 4, 5], &["c"]);
        assert_eq!(self.window.get_focused_index(), 0);
        assert_eq!(self.state.borrow().controller.focused_key(), Some("a"));
        assert!(!self.state.borrow().controller.selection().contains("c"));
        assert!(self.state.borrow().controller.selection().contains("a"));
        self.record(group, "removed");
    }

    fn update_rows(&self, rows: &VecModel<ListViewRow>, order: &[usize], deleted: &[&str]) {
        rows.set_vec(order.iter().map(|&i| row(i, false)).collect::<Vec<_>>());
        let focused = {
            let mut state = self.state.borrow_mut();
            let State {
                model, controller, ..
            } = &mut *state;
            let model = model.as_mut().unwrap();
            model.refresh_index();
            if deleted.is_empty() {
                controller.reconcile(model);
            } else {
                controller.remove_keys(model, deleted.iter().copied());
            }
            controller.focused_index().map_or(-1, |index| index as i32)
        };
        self.window.set_focused_index(focused);
        self.window
            .set_selection_revision(self.window.get_selection_revision().wrapping_add(1));
    }

    fn replace_measured(&self, rows: Vec<ListViewRow>) {
        let model = Rows::indexed(ModelRc::from(Rc::new(VecModel::from(rows))));
        let items = model.items.clone();
        let index = {
            let mut state = self.state.borrow_mut();
            state.controller.reconcile(&model);
            state.model = Some(model);
            state
                .controller
                .focused_index()
                .map_or(-1, |index| index as i32)
        };
        self.window.set_collection(Collection { rows: items });
        self.window.set_focused_index(index);
        measure_rows(&self.window, &self.state);
    }

    fn record_height(&mut self, case: &str, step: &str) {
        let state = self.state.borrow();
        let offsets = state.row_offsets.as_ref();
        let count = state.model.as_ref().unwrap().len();
        let extent = offsets
            .and_then(|offsets| offsets.offset(count))
            .unwrap_or(count as f32 * self.window.get_row_height());
        let desc = state
            .model
            .as_ref()
            .unwrap()
            .index_of("e")
            .and_then(|index| {
                offsets.map(|offsets| {
                    offsets.offset(index + 1).unwrap() - offsets.offset(index).unwrap()
                })
            })
            .unwrap_or(0.0);
        self.lines.push_str(&format!(
            "{case}\t{step}\t{}\t{}\t{extent}\t{desc}\t{}\t{}\n",
            state.controller.focused_key().unwrap_or(""),
            self.window.get_scroll_offset(),
            self.window.get_first_realized(),
            self.window.get_realized_count(),
        ));
    }

    async fn compare_row_heights(&mut self) -> Result<(), Box<dyn Error>> {
        self.reset(6, false, Mode::Multiple, Style::Checkbox);
        self.key(Key::Tab);
        self.key(Key::End);
        assert_eq!(self.window.get_scroll_offset(), 82.0);
        assert_eq!(self.state.borrow().geometry_reads.get(), 0);
        self.record_height("fixed", "end");
        self.snapshot("fixed-end")?;
        for (width, wrap, row_height, end) in [
            (320.0, false, 52.0, 94.0),
            (320.0, true, 68.0, 110.0),
            (220.0, true, 84.0, 126.0),
        ] {
            let rows = |order: &[usize]| {
                order.iter().map(|&index| {
                let mut row = row(index, false);
                if wrap && index == 4 {
                    row.description = "A secondary description with additional details for this document.".into();
                }
                row
            }).collect::<Vec<_>>()
            };
            let order = [0, 1, 2, 3, 4, 5];
            let kind = format!("{width}-{}", if wrap { "wrap" } else { "truncate" });
            self.reset(0, false, Mode::Multiple, Style::Checkbox);
            self.window.set_list_width(width);
            self.window.set_overflow_mode(if wrap {
                ListViewOverflow::Wrap
            } else {
                ListViewOverflow::Truncate
            });
            self.replace_measured(rows(&order));
            self.key(Key::Tab);
            self.record_height(&kind, "first");
            self.snapshot(&format!("{kind}-first"))?;
            self.key(Key::End);
            self.record_height(&kind, "end");
            self.snapshot(&format!("{kind}-end"))?;
            assert_eq!(self.state.borrow().controller.focused_key(), Some("f"));
            assert_eq!(self.window.get_scroll_offset(), end, "{kind} End");
            let state = self.state.borrow();
            let offsets = state.row_offsets.as_ref().unwrap();
            assert_eq!(
                offsets.offset(5).unwrap() - offsets.offset(4).unwrap(),
                row_height
            );
            drop(state);
            assert!(self.window.get_realized_count() <= 6);
            if width == 220.0 {
                self.click(100.0, 89.0);
                assert_eq!(self.state.borrow().controller.focused_key(), Some("e"));
                assert!(self.state.borrow().controller.selection().contains("e"));
                self.key(Key::Escape);
                self.key(Key::End);
            }
            self.key(Key::PageUp);
            self.record_height(&kind, "page-up");
            assert_eq!(
                self.state.borrow().controller.focused_key(),
                Some(if width == 220.0 { "d" } else { "c" })
            );
            self.key(Key::End);

            self.replace_measured(rows(&[4, 0, 1, 2, 3, 5]));
            wait(20).await;
            self.record_height(&kind, "reordered");
            assert_eq!(self.state.borrow().controller.focused_key(), Some("f"));
            assert_eq!(self.window.get_scroll_offset(), end);
            self.key(Key::Home);
            assert_eq!(self.state.borrow().controller.focused_key(), Some("e"));
            assert_eq!(self.window.get_scroll_offset(), 0.0);
            self.snapshot(&format!("{kind}-reordered-home"))?;
            self.key(Key::End);

            self.replace_measured(rows(&[0, 1, 2, 3, 5]));
            wait(20).await;
            self.record_height(&kind, "filtered");
            assert_eq!(self.state.borrow().controller.focused_key(), Some("f"));
            assert_eq!(self.window.get_scroll_offset(), 42.0);
            self.replace_measured(rows(&order));
            wait(20).await;
            self.record_height(&kind, "replaced");
            assert_eq!(self.state.borrow().controller.focused_key(), Some("f"));
            assert_eq!(self.window.get_scroll_offset(), end);

            self.replace_measured(rows(&[5, 1, 2, 3, 4, 0]));
            wait(20).await;
            assert_eq!(self.state.borrow().controller.focused_key(), Some("f"));
            assert_eq!(self.window.get_focused_index(), 0);
            assert_eq!(self.window.get_scroll_offset(), 0.0);
            self.replace_measured(rows(&[0, 1, 2, 3, 4]));
            wait(20).await;
            assert_eq!(self.state.borrow().controller.focused_key(), Some("a"));
        }

        self.check_measured_paging().await;
        self.check_single_line_measurement()?;
        self.check_bounded_geometry()?;
        fs::write(
            self.output.join("collections-row-heights-native.tsv"),
            &self.lines,
        )?;
        Ok(())
    }

    async fn check_measured_paging(&self) {
        self.window.invoke_focus_before();
        let mut rows = (0..6).map(|index| row(index, false)).collect::<Vec<_>>();
        rows[0].label = "A wrapping row title for the document and page-size checks. "
            .repeat(14)
            .into();
        self.replace_measured(rows);
        self.key(Key::Tab);
        assert_eq!(self.window.get_scroll_offset(), 0.0);
        let height = self
            .state
            .borrow()
            .row_offsets
            .as_ref()
            .unwrap()
            .offset(1)
            .unwrap();
        assert!(height > 158.0, "oversized label should wrap");
        self.key(Key::PageDown);
        assert_eq!(self.state.borrow().controller.focused_key(), Some("a"));
        self.key(Key::DownArrow);
        assert_eq!(self.state.borrow().controller.focused_key(), Some("c")); // Bravo is disabled.
        assert_eq!(self.window.get_scroll_offset(), height + 80.0 - 158.0);
        self.key(Key::PageUp);
        assert_eq!(self.state.borrow().controller.focused_key(), Some("a"));
        assert_eq!(self.window.get_scroll_offset(), 0.0);
        wait(20).await;
    }

    fn check_single_line_measurement(&self) -> Result<(), Box<dyn Error>> {
        let old_width = self.window.get_list_width();
        let old_font = self.window.get_font_family();
        let old_overflow = self.window.get_overflow_mode();
        let fonts: &[&str] = if cfg!(target_os = "windows") {
            &["Gabriola", "Segoe UI"]
        } else {
            &["Arial"]
        };
        let short = row(4, false);
        let long = ListViewRow {
            label: "A title with enough content to wrap in the list. "
                .repeat(4)
                .into(),
            description: "A long secondary description for the document. "
                .repeat(4)
                .into(),
            ..short.clone()
        };
        self.window.set_list_width(320.0);
        for &font in fonts {
            self.window.set_font_family(font.into());
            self.window.set_overflow_mode(ListViewOverflow::Wrap);
            let natural = self.window.invoke_measure_row(short.clone(), true);
            let wrapped = self.window.invoke_measure_row(long.clone(), true);
            self.window.set_overflow_mode(ListViewOverflow::Truncate);
            let truncated = self.window.invoke_measure_row(short.clone(), true);
            assert_eq!(truncated, natural, "{font} must fit both native text slots");
            assert_eq!(
                self.window.invoke_measure_row(long.clone(), true),
                truncated
            );
            assert!(wrapped > truncated, "{font} repeated text must wrap");
            println!("{font} row at 320 px: one line per slot {truncated} px, repeated text wrapped {wrapped} px");
        }
        self.window.set_font_family(fonts[0].into());
        self.replace_measured(vec![long]);
        self.snapshot("truncate-font")?;
        self.window.set_font_family(old_font);
        self.window.set_list_width(old_width);
        self.window.set_overflow_mode(old_overflow);
        Ok(())
    }

    fn check_bounded_geometry(&mut self) -> Result<(), Box<dyn Error>> {
        for measured in [false, true] {
            let items = self.reset(1_000_000, false, Mode::Multiple, Style::Checkbox);
            if measured {
                self.window.set_row_layout_count(5);
                self.snapshot("mismatched-geometry")?;
                assert_eq!(self.state.borrow().geometry_reads.get(), 0);
                let offsets = RowOffsets::from_heights((0..1_000_000).map(|index| {
                    if index % 2 == 0 {
                        40.0
                    } else {
                        80.0
                    }
                }))
                .unwrap();
                set_row_offsets(&self.window, &self.state, offsets);
            }
            self.key(Key::Tab);
            self.snapshot("million-first")?;
            let before = items.reads.get();
            let geometry_before = self.state.borrow().geometry_reads.get();
            self.key(Key::End);
            self.snapshot("million-end")?;
            assert_eq!(
                self.state.borrow().controller.focused_key(),
                Some("row-999999")
            );
            let end = if measured { 60_000_000.0 } else { 40_000_000.0 };
            assert!((self.window.get_scroll_offset() - (end - 158.0)).abs() <= 4.0);
            assert!(self.window.get_first_realized() > 999_990);
            assert!(self.window.get_realized_count() <= 6);
            let row_reads = items.reads.get() - before;
            let geometry_reads = self.state.borrow().geometry_reads.get() - geometry_before;
            assert!(row_reads < 100, "{row_reads} model reads");
            assert!(geometry_reads < 50, "{geometry_reads} geometry lookups");
            assert!(measured || geometry_reads == 0);
            let case = if measured {
                "million-measured"
            } else {
                "million-fixed"
            };
            self.record_height(case, "end");
            println!("{case}: {row_reads} model reads, {geometry_reads} geometry lookups");
        }
        Ok(())
    }

    fn check_reordered_keys(&self) {
        self.window.invoke_focus_before();
        let rows = Rc::new(VecModel::from(
            (0..10).map(|i| row(i, false)).collect::<Vec<_>>(),
        ));
        configure(
            &self.window,
            &self.state,
            Rows::indexed(ModelRc::from(rows.clone())),
            Mode::Multiple,
            Style::Checkbox,
        );
        self.key(Key::Tab);
        self.key(Key::End);
        assert_eq!(self.state.borrow().controller.focused_key(), Some("row-9"));
        self.update_rows(&rows, &[9, 1, 2, 3, 4, 5, 6, 7, 8, 0], &[]);
        assert_eq!(self.window.get_focused_index(), 0);
        assert_eq!(self.state.borrow().controller.focused_key(), Some("row-9"));
        self.key(Key::End);
        assert_eq!(self.state.borrow().controller.focused_key(), Some("a"));
        self.update_rows(&rows, &[9, 1, 2, 3, 4, 5, 6, 0, 8, 7], &[]);
        assert_eq!(self.window.get_focused_index(), 7);
        assert_eq!(self.state.borrow().controller.focused_key(), Some("a"));
    }

    fn check_selection_reconciliation(&self) {
        self.reset(6, false, Mode::Multiple, Style::Checkbox);
        self.key(Key::Tab);
        self.key(Key::Space);
        self.modified(Key::Shift, Key::DownArrow);
        {
            let mut state = self.state.borrow_mut();
            let State {
                model, controller, ..
            } = &mut *state;
            controller.reconcile(model.as_ref().unwrap());
        }
        self.modified(Key::Shift, Key::DownArrow);
        self.modified(Key::Shift, Key::UpArrow);
        assert!(
            matches!(self.state.borrow().controller.selection(), Selection::Keys(keys)
            if keys.len() == 2 && keys.contains("a") && keys.contains("c"))
        );
        {
            let mut state = self.state.borrow_mut();
            let State {
                model, controller, ..
            } = &mut *state;
            controller.set_selection(
                model.as_ref().unwrap(),
                Selection::Keys(["a", "c", "d", "e", "f"].map(str::to_owned).into()),
            );
        }
        self.window
            .set_selection_revision(self.window.get_selection_revision().wrapping_add(1));
        let revision = self.window.get_selection_revision();
        self.modified(Key::Control, "a");
        assert_eq!(self.window.get_selection_revision(), revision);
        assert!(
            matches!(self.state.borrow().controller.selection(), Selection::Keys(keys) if keys.len() == 5)
        );
    }

    fn compare_typeahead(&self) -> Result<(), Box<dyn Error>> {
        let cases = fs::read_to_string(self.output.join("listview-typeahead.tsv"))?;
        let mut mismatches = Vec::new();
        let mut count = 0;
        for line in cases.lines() {
            let fields = line.split('\t').collect::<Vec<_>>();
            let [name, locale, b, c, d, keys, expected] = fields[..] else {
                return Err("invalid ListView typeahead case".into());
            };
            self.window.invoke_focus_before();
            let items = ["Start", b, c, d]
                .into_iter()
                .enumerate()
                .map(|(index, value)| ListViewRow {
                    text_value: value.into(),
                    ..row(index, true)
                })
                .collect::<Vec<_>>();
            let mut model = Rows::indexed(ModelRc::from(Rc::new(VecModel::from(items))));
            model.locale = locale.into();
            configure(
                &self.window,
                &self.state,
                model,
                Mode::Multiple,
                Style::Checkbox,
            );
            self.key(Key::Tab);
            self.key(Key::Space);
            assert_eq!(
                self.state.borrow().controller.focused_key(),
                Some("a"),
                "{name}"
            );
            let revision = self.window.get_selection_revision();
            let selected = Selection::Keys(["a".to_owned()].into());
            let mut actual = String::new();
            for key in keys.split(',') {
                match key {
                    "End" => self.key(Key::End),
                    "Space" => self.key(Key::Space),
                    _ => self.key(key),
                }
                let state = self.state.borrow();
                assert!(self.window.get_list_focused(), "{name}");
                assert_eq!(state.controller.selection(), &selected, "{name}");
                assert_eq!(self.window.get_selection_revision(), revision, "{name}");
                assert!(state.actions.is_empty(), "{name}");
                let index = usize::try_from(self.window.get_focused_index())?;
                let focused = state.model.as_ref().unwrap().row(index).unwrap();
                assert_eq!(state.controller.focused_key(), Some(focused.key.as_str()));
                actual.push_str(&focused.key);
            }
            if actual != expected {
                mismatches.push(format!("{name} expected {expected}, got {actual}"));
            }
            self.key(Key::Escape);
            self.key(Key::Home);
            self.key(Key::Return);
            let state = self.state.borrow();
            assert_eq!(state.controller.selection(), &Selection::default());
            assert_eq!(state.actions, ["a"], "{name} action control");
            count += 1;
        }
        if count == 0 || !mismatches.is_empty() {
            return Err(format!("ListView typeahead ({count} cases) {mismatches:?}").into());
        }
        println!("Matched {count} ListView typeahead cases");
        Ok(())
    }

    fn check_native_variants(&self) -> Result<(), Box<dyn Error>> {
        self.reset(6, true, Mode::Multiple, Style::Checkbox);
        self.window.set_right_to_left(true);
        self.click(300.0, 53.0);
        assert!(self.state.borrow().controller.selection().contains("a"));
        assert!(self.state.borrow().actions.is_empty());
        self.window.set_quiet(true);
        self.window.set_coarse(true);
        self.window.set_row_height(64.0);
        self.window.set_overflow_mode(ListViewOverflow::Wrap);
        self.key(Key::End);
        assert_eq!(self.window.get_focused_index(), 5);
        assert!(self.window.get_scroll_offset() > 200.0);
        assert!(self.window.get_realized_count() <= 5);
        self.snapshot("quiet-rtl-wrap")?;
        Ok(())
    }
}

async fn wait(milliseconds: u64) {
    let fired = Rc::new(Cell::new(false));
    let mut scheduled = false;
    poll_fn(|cx| {
        if fired.get() {
            return Poll::Ready(());
        }
        if !scheduled {
            let fired = fired.clone();
            let waker = cx.waker().clone();
            slint::Timer::single_shot(Duration::from_millis(milliseconds), move || {
                fired.set(true);
                waker.wake();
            });
            scheduled = true;
        }
        Poll::Pending
    })
    .await;
}

pub fn run(
    window: CollectionsExample,
    state: Rc<RefCell<State>>,
    output: PathBuf,
    mode: &str,
) -> Result<(), Box<dyn Error>> {
    fs::create_dir_all(&output)?;
    let mut trace = Trace {
        window: window.clone_strong(),
        state,
        output,
        theme: "light",
        lines: String::new(),
    };
    let (sender, receiver) = std::sync::mpsc::channel();
    let mode = mode.to_owned();
    slint::spawn_local(async move {
        let result: Result<(), Box<dyn Error>> = async {
            wait(100).await;
            if mode == "--row-heights" {
                return trace.compare_row_heights().await;
            }
            if mode == "--loading" {
                return trace.compare_loading().await;
            }
            if mode == "--typeahead" {
                return trace.compare_typeahead();
            }
            if mode == "--tab-entry" {
                return trace.compare_tab_entry();
            }
            if mode == "--checkbox-entry" {
                return trace.compare_checkbox_entry().await;
            }
            for (theme, dark) in [("light", false), ("dark", true)] {
                trace.theme = theme;
                trace.window.set_dark(dark);
                trace.scenario().await?;
                trace.check_model_mutations();
            }
            trace.check_loading().await;
            trace.check_scrolling_and_repeat();
            trace.check_reordered_keys();
            trace.check_selection_reconciliation();
            trace.check_native_variants()?;
            fs::write(trace.output.join("collections-native.tsv"), trace.lines)?;
            Ok(())
        }
        .await;
        sender.send(result).unwrap();
        slint::quit_event_loop().unwrap();
    })?;
    window.run()?;
    receiver.recv()?
}
