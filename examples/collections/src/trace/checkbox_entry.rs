// SPDX-License-Identifier: Apache-2.0
use super::*;

impl Trace {
    // Read the rendered ring independently of the private receiver bookkeeping.
    // At 1x the 16px mark starts at x=13. Its two-pixel ring is offset by 2px.
    fn painted_receiver(&self, space_down: bool) -> Result<&'static str, Box<dyn Error>> {
        if self.window.get_after_focused() {
            return Ok("after");
        }
        if !self.window.get_list_focused() {
            return Ok("outside");
        }
        let index = self.window.get_focused_index();
        if index < 0 {
            return Ok("grid");
        }
        let y = 53 + index * 40 - self.window.get_scroll_offset().round() as i32;
        if !(53..=171).contains(&y) {
            return Ok("clipped");
        }
        let frame = self.window.window().take_snapshot()?;
        if (frame.width(), frame.height()) != (420, 240) {
            return Err("set SLINT_SCALE_FACTOR=1".into());
        }
        let color = if self.window.get_dark() {
            [64, 105, 253]
        } else {
            [75, 117, 255]
        };
        let blue = |x: usize| {
            let offset = 4 * (420 * y as usize + x);
            frame.as_bytes()[offset..offset + 3] == color
        };
        // With motion reduced, 24px perspective and 2px depth contract each
        // side of the pressed checkbox by one device pixel at this scale.
        let checkbox = if space_down {
            !blue(9) && blue(10) && blue(11) && blue(30) && blue(31) && !blue(32)
        } else {
            blue(9) && blue(10) && !blue(11) && !blue(12) && blue(31) && blue(32)
        };
        Ok(match (blue(1) && blue(2), checkbox) {
            (true, false) => "row",
            (false, true) => "checkbox",
            (false, false) => "no-ring",
            (true, true) => "two-rings",
        })
    }

    fn checkbox_step(
        &self,
        step: &str,
        rows: &VecModel<ListViewRow>,
    ) -> Result<(), Box<dyn Error>> {
        match step {
            "forward-entry" | "forward-exit" => self.tab(false),
            "reverse-entry" | "reverse-reentry" => self.tab(true),
            "next-row" => self.key(Key::DownArrow),
            "previous-row" => self.key(Key::UpArrow),
            "space-down" => self.press(Key::Space),
            "space-repeat" => self.send(WindowEvent::KeyPressRepeated {
                text: Key::Space.into(),
            }),
            "space-up" => self.release(Key::Space),
            "enter-down" => self.press(Key::Return),
            "enter-repeat" => self.send(WindowEvent::KeyPressRepeated {
                text: Key::Return.into(),
            }),
            "enter-up" => self.release(Key::Return),
            "blur" => self.window.invoke_focus_after(),
            "remove-remembered" => self.update_rows(rows, &[0, 1], &["c"]),
            _ => return Err(format!("unknown checkbox step {step}").into()),
        }
        Ok(())
    }

    pub(super) async fn compare_checkbox_entry(&self) -> Result<(), Box<dyn Error>> {
        let configs = fs::read_to_string(self.output.join("listview-checkbox-config.tsv"))?;
        let states = fs::read_to_string(self.output.join("listview-checkbox-entry.tsv"))?;
        let mut steps = states.lines().peekable();
        let mut failures = Vec::new();
        let mut compared = 0;
        let mut cases = 0;
        self.window.invoke_set_reduced_motion(true);
        for line in configs.lines() {
            let fields = line.split('\t').collect::<Vec<_>>();
            let [name, mode, style, count, disabled, action, start, seed, exclude, color] =
                &fields[..]
            else {
                return Err("invalid checkbox configuration".into());
            };
            let mode = match *mode {
                "none" => Mode::None,
                "single" => Mode::Single,
                "multiple" => Mode::Multiple,
                _ => return Err("unknown checkbox mode".into()),
            };
            let style = match *style {
                "checkbox" => Style::Checkbox,
                "highlight" => Style::Highlight,
                _ => return Err("unknown selection style".into()),
            };
            let count = count.parse()?;
            let action = action.parse()?;
            let rows = Rc::new(VecModel::default());
            self.window.set_dark(*color == "dark");
            if count > 6 {
                self.reset(count, action, mode, style);
            } else {
                self.window.invoke_focus_before();
                self.move_to(400.0, 230.0);
                for index in 0..count {
                    let mut item = row(index, action);
                    item.disabled = disabled.split(',').any(|key| key == item.key.as_str());
                    rows.push(item);
                }
                configure(
                    &self.window,
                    &self.state,
                    Rows::indexed(ModelRc::from(rows.clone())),
                    mode,
                    style,
                );
                self.window.invoke_scroll_to_row(0);
            }
            if !seed.is_empty() {
                let mut state = self.state.borrow_mut();
                let State {
                    controller, model, ..
                } = &mut *state;
                controller.set_selection(
                    model.as_ref().unwrap(),
                    Selection::Keys(seed.split(',').map(String::from).collect()),
                );
                drop(state);
                self.window
                    .set_selection_revision(self.window.get_selection_revision() + 1);
            }
            if *start == "after" {
                self.window.invoke_focus_after();
            }
            let mut changes = 0;
            let mut seen = 0;
            while steps
                .peek()
                .is_some_and(|s| s.split('\t').next() == Some(name))
            {
                let expected = steps.next().unwrap();
                seen += 1;
                if *exclude == "true" {
                    // Reference-only control that manually removes inputs from the DOM tab order.
                    continue;
                }
                let fields = expected.split('\t').collect::<Vec<_>>();
                let [_, step, _, _, _, _, _] = &fields[..] else {
                    return Err("invalid checkbox trace".into());
                };
                let before = self.window.get_selection_revision();
                self.checkbox_step(step, &rows)?;
                if *step != "remove-remembered" {
                    changes += self.window.get_selection_revision() - before;
                }
                let part = self.painted_receiver(matches!(*step, "space-down" | "space-repeat"))?;
                let state = self.state.borrow();
                let key = if self.window.get_list_focused() {
                    state.controller.focused_key().unwrap_or("")
                } else {
                    ""
                };
                let Selection::Keys(keys) = state.controller.selection() else {
                    return Err("unexpected selection complement".into());
                };
                let mut keys = keys.iter().map(String::as_str).collect::<Vec<_>>();
                keys.sort_unstable();
                let actual = format!(
                    "{name}\t{step}\t{part}\t{key}\t{}\t{changes}\t{}",
                    keys.join(","),
                    state.actions.len()
                );
                if actual != expected {
                    failures.push(format!("{actual} expected {expected}"));
                }
                compared += 1;
            }
            if seen == 0 {
                return Err(format!("missing steps for {name}").into());
            }
            cases += 1;
        }
        if steps.next().is_some() || cases != 32 || compared != 135 || !failures.is_empty() {
            return Err(format!(
                "{cases} cases, {compared} states, {} failures\n{}",
                failures.len(),
                failures.join("\n")
            )
            .into());
        }
        self.check_checkbox_cancellation().await?;
        println!("Matched {compared} ListView receiver states plus native cancellation checks");
        Ok(())
    }

    async fn check_checkbox_cancellation(&self) -> Result<(), Box<dyn Error>> {
        self.window.set_dark(false);
        for change in [
            "blur",
            "navigate",
            "direct",
            "disable",
            "style",
            "replace",
            "reorder",
            "recycle",
            "disable-row",
            "pointer",
        ] {
            self.reset(30, false, Mode::Multiple, Style::Checkbox);
            self.window.invoke_focus_after();
            self.tab(true);
            // An offscreen endpoint receives row focus. A second reverse entry
            // sees that endpoint mounted and can retain the child.
            self.tab(false);
            self.tab(true);
            self.key(Key::DownArrow);
            assert_eq!(self.painted_receiver(false)?, "checkbox", "{change}");
            self.state.borrow_mut().focus_trace = Some(Vec::new());
            self.press(Key::Space);
            match change {
                "blur" => {
                    self.window.invoke_focus_after();
                    self.tab(true);
                }
                "navigate" => {
                    self.key(Key::UpArrow);
                    self.key(Key::DownArrow);
                    assert_eq!(self.painted_receiver(false)?, "row");
                }
                "direct" => self.window.invoke_focus_list(),
                "pointer" => self.click(130.0, 171.0),
                "disable" => self.window.set_list_enabled(false),
                "style" => self.window.set_style(CollectionSelectionStyle::Highlight),
                "replace" | "reorder" | "disable-row" => {
                    let mut items = (0..30).map(|i| row(i, false)).collect::<Vec<_>>();
                    if change == "disable-row" {
                        items[29].disabled = true;
                    } else if change == "replace" {
                        items[29] = row(30, false);
                    } else {
                        items.swap(28, 29);
                    }
                    self.replace_measured(items);
                }
                "recycle" => self.window.invoke_scroll_to_row(0),
                _ => unreachable!(),
            }
            wait(16).await;
            self.window.set_list_enabled(true);
            self.window.set_style(CollectionSelectionStyle::Checkbox);
            self.window.invoke_scroll_to_row(29);
            self.release(Key::Space);
            let mut state = self.state.borrow_mut();
            assert!(
                !state.focus_trace.take().unwrap().contains(&"checkbox"),
                "{change}"
            );
            assert!(state.actions.is_empty(), "{change}");
        }
        Ok(())
    }
}
