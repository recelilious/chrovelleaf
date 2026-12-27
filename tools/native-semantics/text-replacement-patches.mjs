// SPDX-License-Identifier: Apache-2.0
// The unchanged patch context comes from Slint 1.19.1, items/text.rs.
// The extended bundle includes the pinned Slint licensing terms.

const text = 'items/text.rs';

export const textReplacementChanges = [
  [text, `enum UndoItemKind {
    TextInsert,
    TextRemove,
}`, `enum UndoItemKind {
    TextInsert,
    TextRemove,
    TextReplace,
    TypedReplace,
}`],
  [text, `/// The implementation of the \`TextInput\` element`, `impl UndoItem {
    fn replacement_parts(&self) -> (&str, &str) {
        // A replacement stores the original selection followed by the inserted text.
        // Its original endpoints give the byte length without enlarging every undo item.
        self.text.split_at(self.cursor.abs_diff(self.anchor))
    }
}

/// The implementation of the \`TextInput\` element`],
  [text, `                // save real anchor/cursor for undo/redo
                let (real_cursor, real_anchor) = {
                    let text = self.text();
                    (self.cursor_position(&text), self.anchor_position(&text))
                };

                if !self.accept_text_input(event.key_event.text.as_str(), window_adapter) {
                    return KeyEventResult::EventIgnored;
                }

                self.delete_selection(window_adapter, self_rc, TextChangeNotify::SkipCallbacks);

                let mut text: String = self.text().into();

                // FIXME: respect grapheme boundaries
                let insert_pos = self.selection_anchor_and_cursor().1;
                text.insert_str(insert_pos, &event.key_event.text);

                self.add_undo_item(UndoItem {
                    pos: insert_pos,
                    text: event.key_event.text.clone(),
                    cursor: real_cursor,
                    anchor: real_anchor,
                    kind: UndoItemKind::TextInsert,
                });

                self.as_ref().set_text_internal(text.into());
                let new_cursor_pos = (insert_pos + event.key_event.text.len()) as i32;`, `                if !self.accept_text_input(event.key_event.text.as_str(), window_adapter) {
                    return KeyEventResult::EventIgnored;
                }

                let new_cursor_pos =
                    self.replace_selection_for_insert(event.key_event.text.clone(), true);`],
  [text, `        self.add_undo_item(UndoItem {
            pos: anchor,
            text: removed_text,
            cursor: real_cursor,
            anchor: real_anchor,
            kind: UndoItemKind::TextRemove,
        });`, `        self.add_undo_item(
            UndoItem {
                pos: anchor,
                text: removed_text,
                cursor: real_cursor,
                anchor: real_anchor,
                kind: UndoItemKind::TextRemove,
            },
            false,
        );`],
  [text, String.raw`        let (real_cursor, real_anchor) = {
            let text = self.text();
            (self.cursor_position(&text), self.anchor_position(&text))
        };

        self.delete_selection(window_adapter, self_rc, TextChangeNotify::SkipCallbacks);
        let mut text: String = self.text().into();
        let cursor_pos = self.selection_anchor_and_cursor().1;
        let mut inserted_text: SharedString = text_to_insert.into();
        if text_to_insert.contains('\n') && self.single_line() {
            inserted_text = text_to_insert.replace('\n', " ").into();
            text.insert_str(cursor_pos, &inserted_text);
        } else {
            text.insert_str(cursor_pos, text_to_insert);
        }

        self.add_undo_item(UndoItem {
            pos: cursor_pos,
            text: inserted_text,
            cursor: real_cursor,
            anchor: real_anchor,
            kind: UndoItemKind::TextInsert,
        });

        let cursor_pos = cursor_pos + text_to_insert.len();
        self.set_text_internal(text.into());
        self.anchor_position_byte_offset.set(cursor_pos as i32);
        self.set_cursor_position(
            cursor_pos as i32,`, String.raw`        let inserted = if text_to_insert.contains('\n') && self.single_line() {
            text_to_insert.replace('\n', " ").into()
        } else {
            text_to_insert.into()
        };
        let cursor_pos = self.replace_selection_for_insert(inserted, false);
        self.anchor_position_byte_offset.set(cursor_pos);
        self.set_cursor_position(
            cursor_pos,`],
  [text, `    fn add_undo_item(self: Pin<&Self>, item: UndoItem) {`, `    fn replace_selection_for_insert(self: Pin<&Self>, inserted: SharedString, typed: bool) -> i32 {
        let current = self.text();
        let cursor = self.cursor_position(&current);
        let anchor = self.anchor_position(&current);
        let start = cursor.min(anchor);
        let end = cursor.max(anchor);
        let mut current: String = current.into();
        let next_cursor = (start + inserted.len()) as i32;
        let (text, kind) = if start == end {
            current.insert_str(start, &inserted);
            (inserted, UndoItemKind::TextInsert)
        } else {
            let mut saved: SharedString = current[start..end].into();
            saved += &inserted;
            current.replace_range(start..end, &inserted);
            let kind = if typed { UndoItemKind::TypedReplace } else { UndoItemKind::TextReplace };
            (saved, kind)
        };
        self.add_undo_item(UndoItem { pos: start, text, cursor, anchor, kind }, typed);
        self.set_text_internal(current.into());
        next_cursor
    }

    fn add_undo_item(self: Pin<&Self>, item: UndoItem, typed: bool) {`],
  [text, `                (UndoItemKind::TextRemove, UndoItemKind::TextRemove)`, String.raw`                (UndoItemKind::TextInsert, UndoItemKind::TypedReplace) if typed => {
                    let (_, replacement) = last.replacement_parts();
                    if item.pos == last.pos + replacement.len()
                        && item.text != "\n"
                        && replacement != "\n"
                    {
                        last.text += &item.text;
                    } else {
                        items.push(item);
                    }
                }
                (UndoItemKind::TextRemove, UndoItemKind::TextRemove)`],
  [text, `        self.undo_items.set(items);
    }

    pub fn undo`, `        self.undo_items.set(items);
        // A fresh edit after undo starts a new branch. Replacement ranges in the
        // former redo branch belong to its own text, so they cannot be replayed.
        self.redo_items.set(Default::default());
    }

    fn replay_replacement(
        self: Pin<&Self>,
        last: &UndoItem,
        undo: bool,
        window_adapter: &Rc<dyn WindowAdapter>,
        self_rc: &ItemRc,
    ) {
        let (original, replacement) = last.replacement_parts();
        let (removed, inserted, anchor, cursor) = if undo {
            (replacement, original, last.anchor, last.cursor)
        } else {
            let end = last.pos + replacement.len();
            (original, replacement, end, end)
        };
        let mut text: String = self.text().into();
        text.replace_range(last.pos..last.pos + removed.len(), inserted);
        self.set_text_internal(text.into());
        self.anchor_position_byte_offset.set(anchor as i32);
        self.set_cursor_position(
            cursor as i32,
            true,
            TextChangeNotify::TriggerCallbacks,
            window_adapter,
            self_rc,
        );
    }

    pub fn undo`],
  [text, `        }
        self.undo_items.set(items);

        let mut redo`, `            UndoItemKind::TextReplace | UndoItemKind::TypedReplace => {
                self.replay_replacement(&last, true, window_adapter, self_rc);
            }
        }
        self.undo_items.set(items);

        let mut redo`],
  [text, `        }

        self.redo_items.set(items);

        let mut undo_items`, `            UndoItemKind::TextReplace | UndoItemKind::TypedReplace => {
                self.replay_replacement(&last, false, window_adapter, self_rc);
            }
        }

        self.redo_items.set(items);

        let mut undo_items`],
];
