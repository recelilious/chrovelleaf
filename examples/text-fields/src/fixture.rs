use crate::{FieldWindow, PasswordWindow};
use i_slint_backend_testing::{AccessibleRole, ElementHandle, ElementRoot};
use i_slint_core::input::{InternalKeyEvent, KeyEventType};
use i_slint_core::item_rendering::{PlainOrStyledText, RenderString};
use i_slint_core::platform::Clipboard;
use i_slint_core::window::WindowInner;
use slint::platform::{Key, PointerEventButton, WindowEvent};
use slint::{ComponentHandle, LogicalPosition, Model, SharedString, Window};
use std::fs::File;
use std::io::Write;
use std::path::Path;
use std::time::Duration;

pub fn verify_password(app: &PasswordWindow) {
    let window = app.window();
    let platform = WindowInner::from_pub(window).context();
    let password = node(app, "Password");
    let account = node(app, "Account");
    assert_eq!(password.accessible_role(), Some(AccessibleRole::TextInput));
    assert_eq!(password.accessible_value().unwrap_or_default(), "");
    assert_eq!(
        password.accessible_placeholder_text().as_deref(),
        Some("Enter a sample password")
    );
    assert_eq!(
        password.accessible_description().as_deref(),
        Some("Required. Use a synthetic value.")
    );
    assert_eq!(
        account.accessible_value().as_deref(),
        Some("example-account")
    );

    app.invoke_focus_password();
    assert!(app.get_password_focused());
    let editor = WindowInner::from_pub(window)
        .focus_item
        .borrow()
        .upgrade()
        .unwrap();
    let input = editor.downcast::<i_slint_core::items::TextInput>().unwrap();
    let input = input.as_pin_ref();
    assert!(input.is_password());
    let PlainOrStyledText::Plain(rendered) = RenderString::text(input) else {
        panic!("expected the Slint password mask");
    };
    assert_eq!(rendered, "●●●●●●●●●");

    platform
        .platform()
        .set_clipboard_text("sample-é猫", Clipboard::DefaultClipboard);
    platform
        .platform()
        .set_clipboard_text("primary-selection", Clipboard::SelectionClipboard);
    let origin = password.absolute_position();
    let size = password.size();
    let y = origin.y + size.height / 2.0;
    let end = origin.x + size.width - 2.0;
    press(window, origin.x + 1.0, y);
    window.dispatch_event(WindowEvent::PointerMoved {
        position: LogicalPosition::new(end, y),
    });
    release(window, end, y);
    assert_ne!(selection(window).0, selection(window).1);
    assert_eq!(
        platform
            .platform()
            .clipboard_text(Clipboard::SelectionClipboard)
            .as_deref(),
        Some("primary-selection")
    );

    key_with_modifiers(window, "a", true, false);
    assert_eq!(selection(window), (0, 9));
    for shortcut in ["c", "X"] {
        key_with_modifiers(window, shortcut, true, false);
        assert_eq!(clipboard(window).as_deref(), Some("sample-é猫"));
        assert_eq!(app.get_password_value(), "demo-only");
        assert_eq!(selection(window), (0, 9));
    }
    assert_eq!(app.get_password_edits(), 0);
    password.mock_single_click(PointerEventButton::Right);
    assert!(ElementHandle::find_by_accessible_label(app, "Paste")
        .next()
        .is_some());
    for label in ["Cut", "Copy", "demo-only"] {
        assert!(ElementHandle::find_by_accessible_label(app, label)
            .next()
            .is_none());
    }
    key(window, Key::Escape);
    assert!(app.get_password_focused());

    key_with_modifiers(window, "a", true, false);
    key_with_modifiers(window, "v", true, false);
    assert_eq!(app.get_password_value(), "sample-é猫");
    assert_eq!(app.get_password_edits(), 1);
    key(window, "!");
    assert_eq!(app.get_password_value(), "sample-é猫!");
    assert_eq!(app.get_password_edits(), 2);
    assert_eq!(password.accessible_value().unwrap_or_default(), "");
    key(window, Key::Tab);
    assert!(app.get_account_focused());
    assert_eq!(app.get_password_commits(), 1);

    key_with_modifiers(window, "a", true, false);
    key_with_modifiers(window, "c", true, false);
    assert_eq!(clipboard(window).as_deref(), Some("example-account"));
    key_with_modifiers(window, "x", true, false);
    assert!(app.get_account_value().is_empty());

    app.set_password_read_only(true);
    assert_eq!(password.accessible_read_only(), Some(true));
    app.invoke_focus_password();
    key_with_modifiers(window, "a", true, false);
    key_with_modifiers(window, "v", true, false);
    assert_eq!(app.get_password_value(), "sample-é猫!");
    assert_eq!(app.get_password_edits(), 2);

    app.set_password_invalid(true);
    assert_eq!(
        password.accessible_description().as_deref(),
        Some("Required. Invalid. Enter a different sample.")
    );
    app.set_password_read_only(false);
    app.set_password_enabled(false);
    assert_eq!(password.accessible_enabled(), Some(false));
    key(window, "?");
    password.set_accessible_value("disabled write".to_owned());
    assert_eq!(app.get_password_value(), "sample-é猫!");
    assert_eq!(app.get_password_edits(), 2);
    app.set_password_enabled(true);
    app.set_password_invalid(false);
    app.invoke_focus_password();
    key(window, Key::End);
    let compose = |preedit: &str| {
        window.dispatch_event(WindowEvent::internal(InternalKeyEvent {
            event_type: KeyEventType::UpdateComposition,
            preedit_text: preedit.into(),
            preedit_selection: Some(preedit.len() as i32..preedit.len() as i32),
            ..Default::default()
        }));
    };
    let check_mask = || {
        let PlainOrStyledText::Plain(text) = RenderString::text(input) else {
            panic!("expected plain mask glyphs");
        };
        assert!(!text.is_empty() && text.chars().all(|c| c == '●'));
        assert_eq!(password.accessible_value().unwrap_or_default(), "");
    };
    compose("にほん");
    check_mask();
    let commits = app.get_password_commits();
    key(window, Key::Return);
    assert_eq!(app.get_password_commits(), commits);
    compose("");
    assert_eq!(app.get_password_value(), "sample-é猫!");
    assert_eq!(app.get_password_edits(), 2);
    compose("にほん");
    let mut commit = InternalKeyEvent {
        event_type: KeyEventType::CommitComposition,
        ..Default::default()
    };
    commit.key_event.text = "日本".into();
    window.dispatch_event(WindowEvent::internal(commit));
    assert_eq!(app.get_password_value(), "sample-é猫!日本");
    assert_eq!(app.get_password_edits(), 3);
    check_mask();
    println!("Masked entry and plain-text regression passed.");
}

pub fn verify(app: &FieldWindow, private_clipboard: bool) {
    let window = app.window();
    let title = node(app, "Title Map");
    let notes = node(app, "Notes");
    let query = node(app, "Search");
    let clear = node(app, "Clear search");
    assert_eq!(
        node(app, "Map details").accessible_role(),
        Some(AccessibleRole::Form)
    );
    assert_eq!(title.accessible_role(), Some(AccessibleRole::TextInput));
    assert_eq!(
        title.accessible_placeholder_text().as_deref(),
        Some("Add a title")
    );
    assert_eq!(
        title.accessible_description().as_deref(),
        Some("Required. Shown in your library")
    );
    assert_eq!(
        notes.accessible_value().as_deref(),
        Some("First line\nSecond line")
    );
    assert_eq!(query.accessible_enabled(), Some(true));
    assert_eq!(clear.accessible_role(), Some(AccessibleRole::Button));

    app.invoke_focus_title();
    assert!(app.get_title_focused());
    key(window, Key::Return);
    assert_eq!(events(app), ["invalid:title"]);
    assert!(app.get_title_focused());
    assert_eq!(
        title.accessible_description().as_deref(),
        Some("Required. Invalid. Enter a title.")
    );

    app.set_title_value("Alpha Beta".into());
    assert_eq!(events(app), ["invalid:title"]);
    assert_eq!(title.accessible_value().as_deref(), Some("Alpha Beta"));
    key(window, Key::End);
    key_with_modifiers(window, Key::LeftArrow, true, true);
    if private_clipboard {
        key_with_modifiers(window, "c", true, false);
        assert_eq!(clipboard(window).as_deref(), Some("Beta"));
        key_with_modifiers(window, "x", true, false);
        assert_eq!(app.get_title_value(), "Alpha ");
        key_with_modifiers(window, "v", true, false);
        assert_eq!(app.get_title_value(), "Alpha Beta");
        key_with_modifiers(window, Key::LeftArrow, true, true);
    }
    key(window, "Z");
    assert_eq!(app.get_title_value(), "Alpha Z");
    undo(window);
    let separate_deletion = app.get_title_value() == "Alpha ";
    if separate_deletion {
        undo(window);
    }
    assert_eq!(app.get_title_value(), "Alpha Beta");
    redo(window);
    if separate_deletion {
        redo(window);
    }
    assert_eq!(app.get_title_value(), "Alpha Z");

    let start = title.absolute_position();
    let y = start.y + title.size().height / 2.0;
    press(window, start.x + 70.0, y);
    window.dispatch_event(WindowEvent::PointerMoved {
        position: LogicalPosition::new(start.x + 1.0, y),
    });
    release(window, start.x + 1.0, y);
    key(window, "Q");
    assert_eq!(app.get_title_value(), "Q");
    app.invoke_select_title();
    key(window, "Fixture");
    assert_eq!(app.get_title_value(), "Fixture");
    key(window, Key::Home);
    key(window, "A");
    assert_eq!(app.get_title_value(), "AFixture");
    let before = events(app).len();
    window.dispatch_event(WindowEvent::KeyPressed {
        text: Key::Return.into(),
    });
    window.dispatch_event(WindowEvent::KeyPressRepeated {
        text: Key::Return.into(),
    });
    window.dispatch_event(WindowEvent::KeyReleased {
        text: Key::Return.into(),
    });
    assert_eq!(events(app)[before..], ["form-submit", "form-submit"]);
    assert_eq!(events(app).last().map(String::as_str), Some("form-submit"));
    assert_eq!(
        submission(app),
        [
            ("title".into(), "AFixture".into()),
            ("notes".into(), "First line\nSecond line".into()),
            ("query".into(), "maps".into()),
            ("title".into(), "original".into()),
        ]
    );

    app.set_title_value("W".repeat(200).into());
    key(window, Key::Home);
    let at_start = title.absolute_position().x;
    key(window, Key::End);
    assert!(
        title.absolute_position().x < at_start - 100.0,
        "caret scrolls a long single line"
    );
    app.set_title_value("AFixture".into());

    key(window, Key::Tab);
    assert!(app.get_note_focused());
    key_with_modifiers(window, Key::End, true, false);
    key(window, Key::Return);
    key(window, "第三行");
    assert_eq!(app.get_note_value(), "First line\nSecond line\n第三行");
    app.set_expanded_area(true);
    let three_lines = app.get_area_height();
    app.set_note_value(
        (1..=22)
            .map(|line| format!("Line {line}"))
            .collect::<Vec<_>>()
            .join("\n")
            .into(),
    );
    assert!(app.get_area_height() > three_lines);
    app.set_expanded_area(false);
    assert!(app.get_area_height() <= 98.0);
    key_with_modifiers(window, Key::Home, true, false);
    let area_start = notes.absolute_position();
    window.dispatch_event(WindowEvent::PointerScrolled {
        position: LogicalPosition::new(area_start.x + 12.0, area_start.y + 12.0),
        delta_x: 0.0,
        delta_y: -80.0,
    });
    assert!(
        notes.absolute_position().y < area_start.y,
        "wheel scrolls the capped textarea"
    );
    key_with_modifiers(window, Key::End, true, false);
    assert!(
        notes.absolute_position().y < area_start.y - 100.0,
        "caret scrolls to the last row"
    );
    key(window, "!");
    assert!(app.get_note_value().ends_with("Line 22!"));

    key(window, Key::Tab);
    assert!(app.get_search_focused());
    let before = events(app).len();
    key(window, Key::Return);
    window.dispatch_event(WindowEvent::KeyPressRepeated {
        text: Key::Return.into(),
    });
    assert_eq!(events(app)[before..], ["search-submit:maps"]);
    let keys = [Key::Shift, Key::Control, Key::Alt, Key::Meta];
    for mask in 1..1 << keys.len() {
        let chord = keys
            .iter()
            .enumerate()
            .filter_map(|(bit, key)| (mask & (1 << bit) != 0).then_some(*key))
            .collect::<Vec<_>>();
        app.set_search_value("maps".into());
        let before = events(app).len();
        key_chord(window, Key::Return, &chord);
        assert_eq!(app.get_search_value(), "maps");
        if mask == 1 {
            assert_eq!(events(app)[before..], ["form-submit"]);
        } else {
            assert_eq!(events(app).len(), before, "modified Enter mask {mask}");
        }
        let before = events(app).len();
        key_chord(window, Key::Escape, &chord);
        assert_eq!(app.get_search_value(), "");
        assert_eq!(
            events(app)[before..],
            ["search-edit:"],
            "modified Escape mask {mask}"
        );
        assert!(app.get_search_focused());
    }
    app.set_search_value("maps".into());
    key(window, Key::Tab);
    assert!(
        !app.get_search_focused(),
        "Tab skips the search clear button"
    );
    app.invoke_focus_search();
    let clear = node(app, "Clear search");
    let pos = clear.absolute_position();
    let size = clear.size();
    let (x, y) = (pos.x + size.width / 2.0, pos.y + size.height / 2.0);
    press(window, x, y);
    window.dispatch_event(WindowEvent::PointerMoved {
        position: LogicalPosition::new(390.0, y),
    });
    release(window, 390.0, y);
    assert_eq!(app.get_search_value(), "maps");
    press(window, x, y);
    release(window, x, y);
    assert!(app.get_search_focused());
    assert_eq!(app.get_search_value(), "");
    let before = events(app).len() - 2;
    assert_eq!(events(app)[before..], ["search-edit:", "search-clear"]);
    assert_eq!(
        ElementHandle::find_by_accessible_label(app, "Clear search").count(),
        0
    );

    key(window, "nearby");
    key(window, Key::Escape);
    let after_clear = events(app).len();
    assert_eq!(
        events(app)[after_clear - 2..],
        ["search-edit:", "search-clear"]
    );
    key(window, Key::Escape);
    assert_eq!(events(app).len(), after_clear);

    app.set_search_value("fixed".into());
    app.set_readonly_search(true);
    assert_eq!(query.accessible_read_only(), Some(true));
    assert_eq!(
        ElementHandle::find_by_accessible_label(app, "Clear search").count(),
        0
    );
    assert_eq!(events(app).len(), after_clear);
    key_with_modifiers(window, "a", true, false);
    if private_clipboard {
        key_with_modifiers(window, "c", true, false);
        assert_eq!(clipboard(window).as_deref(), Some("fixed"));
        key_with_modifiers(window, "x", true, false);
        key_with_modifiers(window, "v", true, false);
    }
    query.set_accessible_value("edited by AT".to_owned());
    key(window, Key::Escape);
    key(window, "x");
    assert_eq!(app.get_search_value(), "fixed");
    assert_eq!(events(app).len(), after_clear);
    key(window, Key::Return);
    assert_eq!(events(app)[after_clear..], ["form-submit"]);
    let before = events(app).len();
    key_chord(window, Key::Return, &[Key::Shift]);
    assert_eq!(events(app)[before..], ["form-submit"]);
    let before = events(app).len();
    key_chord(window, Key::Escape, &[Key::Shift]);
    key_chord(window, Key::Return, &[Key::Control]);
    key_chord(window, Key::Return, &[Key::Alt]);
    key_chord(window, Key::Return, &[Key::Meta]);
    assert_eq!(app.get_search_value(), "fixed");
    assert_eq!(events(app).len(), before);

    app.set_readonly_search(false);
    app.set_enable_search(false);
    assert_eq!(query.accessible_enabled(), Some(false));
    node(app, "Clear search").invoke_accessible_default_action();
    app.invoke_focus_note();
    key(window, Key::Tab);
    assert!(
        !app.get_search_focused(),
        "Tab skips a disabled search field"
    );
    assert_eq!(app.get_search_value(), "fixed");
    app.set_enable_search(true);
    app.invoke_focus_search();
    node(app, "Clear search").invoke_accessible_default_action();
    let before = events(app).len();
    assert_eq!(events(app)[before - 2..], ["search-edit:", "search-clear"]);

    let mut preedit = InternalKeyEvent {
        event_type: KeyEventType::UpdateComposition,
        preedit_text: "にほん".into(),
        preedit_selection: Some(9..9),
        ..Default::default()
    };
    window.dispatch_event(WindowEvent::internal(preedit.clone()));
    assert_eq!(app.get_search_value(), "");
    key(window, Key::Return);
    key(window, Key::Escape);
    key_chord(window, Key::Return, &[Key::Shift]);
    key_chord(window, Key::Escape, &[Key::Shift]);
    assert_eq!(
        events(app).len(),
        before,
        "preedit and candidate keystrokes emit no field action"
    );
    preedit.event_type = KeyEventType::CommitComposition;
    preedit.key_event.text = "日本".into();
    preedit.preedit_text = "".into();
    preedit.preedit_selection = None;
    window.dispatch_event(WindowEvent::internal(preedit));
    assert_eq!(app.get_search_value(), "日本");
    assert_eq!(events(app)[before..], ["search-edit:日本"]);

    app.set_show_aria_decoration(true);
    app.invoke_submit_form();
    assert!(app.get_search_focused());
    assert_eq!(
        events(app).last().map(String::as_str),
        Some("invalid:query")
    );
    app.set_validation_mode(crate::FormValidation::Aria);
    app.invoke_submit_form();
    assert_eq!(submission(app)[2], ("query".into(), "日本".into()));
    let before = events(app).len();
    app.invoke_reset_form();
    assert_eq!(app.get_search_value(), "maps");
    assert_eq!(app.get_title_value(), "");
    assert_eq!(app.get_note_value(), "First line\nSecond line");
    assert_eq!(events(app)[before..], ["form-reset"]);
    println!("Native caret, selection, field actions, composition and form checks passed.");
}

pub fn verify_selection_history(app: &FieldWindow, extended: bool) {
    let window = app.window();
    app.set_title_value("Alpha Beta".into());
    app.invoke_focus_title();
    key(window, Key::End);
    key_with_modifiers(window, Key::LeftArrow, true, true);
    assert_eq!(selection(window), (10, 6));

    let initial = events(app).len();
    key(window, "Z");
    assert_eq!(app.get_title_value(), "Alpha Z");
    assert_eq!(selection(window), (7, 7));
    key(window, "Y");
    assert_eq!(app.get_title_value(), "Alpha ZY");
    undo(window);
    if !extended {
        assert_eq!(app.get_title_value(), "Alpha ");
        undo(window);
        assert_eq!(app.get_title_value(), "Alpha Beta");
        redo(window);
        assert_eq!(app.get_title_value(), "Alpha ");
        redo(window);
        assert_eq!(app.get_title_value(), "Alpha ZY");
        println!("Stock negative control observed separate deletion and insertion history.");
        return;
    }
    assert_eq!(app.get_title_value(), "Alpha Beta");
    assert_eq!(selection(window), (10, 6));
    redo(window);
    assert_eq!(app.get_title_value(), "Alpha ZY");
    assert_eq!(selection(window), (8, 8));
    assert_eq!(
        events(app)[initial..],
        [
            "title-edit:Alpha Z",
            "title-edit:Alpha ZY",
            "title-edit:Alpha Beta",
            "title-edit:Alpha ZY",
        ]
    );

    // After undo, a fresh edit at another position discards the old redo branch.
    undo(window);
    key(window, Key::End);
    key(window, "a");
    key(window, "b");
    let before_redo = events(app).len();
    redo(window);
    assert_eq!(app.get_title_value(), "Alpha Betaab");
    assert_eq!(events(app).len(), before_redo);
    undo(window);
    assert_eq!(app.get_title_value(), "Alpha Beta");
    redo(window);
    assert_eq!(app.get_title_value(), "Alpha Betaab");
    app.set_title_read_only(true);
    let readonly = events(app).len();
    undo(window);
    key(window, "R");
    assert_eq!(events(app).len(), readonly);
    assert_eq!(app.get_title_value(), "Alpha Betaab");

    app.set_note_value("top\nBêta\nend".into());
    app.invoke_focus_note();
    node(app, "Notes").set_accessible_selection_offsets(4, 9);
    assert_eq!(selection(window), (4, 9));
    WindowInner::from_pub(window)
        .context()
        .platform()
        .set_clipboard_text("猫\nnext", Clipboard::DefaultClipboard);
    let before_paste = events(app).len();
    key_with_modifiers(window, "v", true, false);
    assert_eq!(selection(window), (12, 12));
    undo(window);
    assert_eq!(selection(window), (4, 9));
    redo(window);
    assert_eq!(selection(window), (12, 12));
    assert_eq!(
        events(app)[before_paste..],
        [
            "note-edit:top\n猫\nnext\nend",
            "note-edit:top\nBêta\nend",
            "note-edit:top\n猫\nnext\nend",
        ]
    );

    app.set_search_value("oak maps".into());
    app.invoke_focus_search();
    key(window, Key::End);
    key_with_modifiers(window, Key::LeftArrow, true, true);
    assert_eq!(selection(window), (8, 4));
    let before_ime = events(app).len();
    window.dispatch_event(WindowEvent::internal(InternalKeyEvent {
        event_type: KeyEventType::UpdateComposition,
        preedit_text: "にほん".into(),
        preedit_selection: Some(9..9),
        ..Default::default()
    }));
    assert_eq!(events(app).len(), before_ime);
    assert_eq!(app.get_search_value(), "oak maps");
    let mut commit = InternalKeyEvent {
        event_type: KeyEventType::CommitComposition,
        ..Default::default()
    };
    commit.key_event.text = "日本".into();
    window.dispatch_event(WindowEvent::internal(commit));
    assert_eq!(selection(window), (10, 10));
    undo(window);
    assert_eq!(selection(window), (8, 4));
    redo(window);
    assert_eq!(selection(window), (10, 10));
    assert_eq!(
        events(app)[before_ime..],
        [
            "search-edit:oak 日本",
            "search-edit:oak maps",
            "search-edit:oak 日本",
        ]
    );
    println!("Extended selection replacement, typing, paste, composition and redo passed.");
}

fn selection(window: &Window) -> (i32, i32) {
    let editor = WindowInner::from_pub(window)
        .focus_item
        .borrow()
        .upgrade()
        .expect("focused editor");
    let input = editor
        .downcast::<i_slint_core::items::TextInput>()
        .expect("focused TextInput");
    let input = input.as_pin_ref();
    (
        input.anchor_position_byte_offset(),
        input.cursor_position_byte_offset(),
    )
}

fn undo(window: &Window) {
    key_with_modifiers(window, "z", true, false);
}

fn redo(window: &Window) {
    #[cfg(target_os = "windows")]
    key_with_modifiers(window, "y", true, false);
    #[cfg(not(target_os = "windows"))]
    key_with_modifiers(window, "z", true, true);
}

pub fn verify_form_revalidation(app: &FieldWindow) {
    fn settle() {
        i_slint_backend_testing::mock_elapsed_time(std::time::Duration::from_millis(5));
        for _ in 0..3 {
            slint::platform::update_timers_and_animations();
        }
    }

    fn reset(app: &FieldWindow) {
        app.invoke_reset_form();
        settle();
        app.set_events(slint::ModelRc::new(slint::VecModel::default()));
    }

    app.set_use_form_validation(true);
    app.set_validation_mode(crate::FormValidation::Native);
    reset(app);
    let title = node(app, "Title Map");
    let window = app.window();
    app.invoke_focus_title();
    settle();
    key(window, "A");
    assert_eq!(app.get_title_value(), "A");
    key(window, Key::Backspace);
    app.invoke_focus_note();
    settle();
    assert_eq!(app.get_title_value(), "");
    assert!(!app.get_title_invalid());
    assert_eq!(events(app), ["title-edit:A", "title-edit:"]);

    app.set_title_value("Old".into());
    app.set_reject_title(true);
    app.invoke_focus_title();
    settle();
    app.invoke_select_title();
    key(window, "New");
    app.invoke_select_title();
    key(window, "Old");
    app.invoke_focus_note();
    settle();
    assert!(app.get_reject_title());
    assert!(!events(app)
        .iter()
        .any(|event| event.starts_with("title-commit:")));

    app.invoke_focus_title();
    app.invoke_select_title();
    key(window, "New");
    settle();
    assert!(app.get_title_invalid());
    key(window, Key::Return);
    settle();
    assert!(app.get_title_focused());
    assert!(!app.get_title_invalid());
    assert!(events(app).ends_with(&["title-commit:New".into(), "form-submit".into()]));

    app.set_note_value("Old".into());
    app.invoke_focus_note();
    settle();
    let before = events(app).len();
    key(window, Key::End);
    key(window, Key::Return);
    assert_eq!(app.get_note_value(), "Old\n");
    key(window, Key::Backspace);
    app.invoke_focus_search();
    settle();
    assert_eq!(events(app)[before..], ["note-edit:Old\n", "note-edit:Old"]);

    let value = app.get_search_value();
    let before = events(app).len();
    key(window, Key::End);
    key(window, "X");
    key(window, Key::Backspace);
    app.invoke_focus_note();
    settle();
    assert_eq!(app.get_search_value(), value);
    assert_eq!(events(app).len(), before + 2);
    assert!(events(app)[before..]
        .iter()
        .all(|event| event.starts_with("search-edit:")));

    for set_ineligible in [
        FieldWindow::set_title_optional,
        FieldWindow::set_title_disabled,
        FieldWindow::set_title_read_only,
    ] {
        reset(app);
        set_ineligible(app, true);
        app.invoke_focus_note();
        app.invoke_submit_form();
        settle();
        assert!(!app.get_title_invalid());
        assert_eq!(events(app), ["form-submit"]);

        set_ineligible(app, false);
        reset(app);
        app.invoke_focus_note();
        app.invoke_submit_form();
        settle();
        assert!(app.get_title_focused());
        assert!(app.get_title_invalid());
        assert_eq!(events(app), ["invalid:title"]);
        set_ineligible(app, true);
        settle();
        assert!(app.get_title_invalid());
        assert!(title
            .accessible_description()
            .unwrap()
            .ends_with("Enter a title."));
        set_ineligible(app, false);
    }

    app.set_title_value("Programmatic".into());
    app.invoke_focus_note();
    settle();
    assert!(app.get_title_invalid());
    assert_eq!(events(app), ["invalid:title"]);
    reset(app);
    assert!(!app.get_title_invalid());
    println!("Form revalidation, net edit, Enter ordering and eligibility assertions passed.");
}

pub fn capture(app: &FieldWindow, output: &Path) {
    std::fs::create_dir_all(output).unwrap();
    app.global::<crate::ChrovelleafTheme>()
        .set_reduced_motion(true);
    let scale = app.window().scale_factor();
    println!("Software renderer scale factor {scale}");
    for (name, dark) in [("light", false), ("dark", true)] {
        app.global::<crate::ChrovelleafTheme>().set_dark(dark);
        app.invoke_reset_form();
        app.invoke_clear_fixture_focus();
        snapshot(app, output, name, "idle");
        for (state, code) in [("invalid-top", 1), ("disabled-side", 2)] {
            app.set_matrix_state(code);
            snapshot(app, output, name, state);
        }
        app.set_matrix_state(0);
        app.set_readonly_search(true);
        snapshot(app, output, name, "readonly");
        app.set_readonly_search(false);
        let title = node(app, "Title Map");
        let position = title.absolute_position();
        app.window().dispatch_event(WindowEvent::PointerMoved {
            position: LogicalPosition::new(
                position.x + 4.0,
                position.y + title.size().height / 2.0,
            ),
        });
        snapshot(app, output, name, "hover");
        app.window().dispatch_event(WindowEvent::PointerExited);
        app.invoke_focus_title();

        snapshot(app, output, name, "focus");
        app.invoke_submit_form();
        snapshot(app, output, name, "invalid");
        app.set_title_value("Alpha Beta Beta".into());
        title.set_accessible_selection_offsets(0, 10);
        snapshot(app, output, name, "selection");
        capture_form(app, output, name);
    }
}

fn capture_form(app: &FieldWindow, output: &Path, theme: &str) {
    let mut report = File::create(output.join(format!("form-{theme}.tsv"))).unwrap();
    app.invoke_reset_form();
    app.set_events(slint::ModelRc::new(slint::VecModel::default()));
    app.invoke_focus_title();
    key(app.window(), Key::Return);
    let event_log = events(app);
    let invalid = event_log.iter().any(|event| event == "invalid:title");
    let focused = if app.get_title_focused() { "title" } else { "" };
    let empty_submissions = event_log
        .iter()
        .filter(|event| *event == "form-submit")
        .count();
    writeln!(report, "invalid\t{invalid}\t{focused}\t{empty_submissions}").unwrap();
    app.set_title_value("Alpha Beta Beta".into());

    for event in [
        WindowEvent::KeyPressed {
            text: Key::Return.into(),
        },
        WindowEvent::KeyPressRepeated {
            text: Key::Return.into(),
        },
    ] {
        let before = events(app).len();
        app.window().dispatch_event(event);
        assert_eq!(events(app)[before..], ["form-submit"]);
        write!(report, "submit").unwrap();
        for (name, value) in submission(app) {
            write!(report, "\t{name}=").unwrap();
            for byte in value.bytes() {
                write!(report, "{byte:02x}").unwrap();
            }
        }
        writeln!(report).unwrap();
    }
    app.window().dispatch_event(WindowEvent::KeyReleased {
        text: Key::Return.into(),
    });
    app.invoke_reset_form();
    writeln!(
        report,
        "reset\t{}\t{}",
        app.get_title_value(),
        app.get_search_value()
    )
    .unwrap();
}

fn snapshot(app: &FieldWindow, output: &Path, theme: &str, state: &str) {
    let pixels = app
        .window()
        .take_snapshot()
        .expect("native software-rendered snapshot");
    let file = File::create(output.join(format!("native-{theme}-{state}.png"))).unwrap();
    let mut png = png::Encoder::new(file, pixels.width(), pixels.height());
    png.set_color(png::ColorType::Rgba);
    png.write_header()
        .unwrap()
        .write_image_data(pixels.as_bytes())
        .unwrap();
}

pub fn run_windowed_fixture(
    app: FieldWindow,
    output: std::path::PathBuf,
) -> Result<(), slint::PlatformError> {
    app.show()?;
    slint::Timer::single_shot(Duration::from_millis(180), {
        let app = app.as_weak();
        move || {
            let app = app.unwrap();
            capture(&app, &output);
            app.global::<crate::ChrovelleafTheme>().set_dark(false);
            app.invoke_reset_form();
            app.set_events(slint::ModelRc::new(slint::VecModel::default()));
            verify(&app, false);
            slint::quit_event_loop().unwrap();
        }
    });
    slint::run_event_loop()
}

fn node(app: &impl ElementRoot, name: &str) -> ElementHandle {
    let mut matches = ElementHandle::find_by_accessible_label(app, name);
    let node = matches
        .next()
        .unwrap_or_else(|| panic!("missing accessible element {name}"));
    assert!(
        matches.next().is_none(),
        "duplicate accessible element {name}"
    );
    node
}

fn events(app: &FieldWindow) -> Vec<String> {
    app.get_events()
        .iter()
        .map(|event| event.to_string())
        .collect()
}

fn submission(app: &FieldWindow) -> Vec<(String, String)> {
    app.get_last_submission()
        .iter()
        .map(|entry| (entry.name.to_string(), entry.value.to_string()))
        .collect()
}

fn key(window: &Window, text: impl Into<SharedString>) {
    let text = text.into();
    window.dispatch_event(WindowEvent::KeyPressed { text: text.clone() });
    window.dispatch_event(WindowEvent::KeyReleased { text });
}

fn key_with_modifiers(window: &Window, text: impl Into<SharedString>, control: bool, shift: bool) {
    let modifiers = [control.then_some(Key::Control), shift.then_some(Key::Shift)]
        .into_iter()
        .flatten()
        .collect::<Vec<_>>();
    key_chord(window, text, &modifiers);
}

fn key_chord(window: &Window, text: impl Into<SharedString>, modifiers: &[Key]) {
    for modifier in modifiers {
        window.dispatch_event(WindowEvent::KeyPressed {
            text: (*modifier).into(),
        });
    }
    let text = text.into();
    for event_type in [KeyEventType::KeyPressed, KeyEventType::KeyReleased] {
        let mut event = InternalKeyEvent {
            event_type,
            ..Default::default()
        };
        event.key_event.text = text.clone();
        // Match winit's named-key event. Without this Windows Slint treats
        // directed Ctrl+Alt on a non-alphanumeric key as an AltGr conversion.
        #[cfg(target_os = "windows")]
        {
            event.text_without_modifiers = text.clone();
        }
        window.dispatch_event(WindowEvent::internal(event));
    }
    for modifier in modifiers.iter().rev() {
        window.dispatch_event(WindowEvent::KeyReleased {
            text: (*modifier).into(),
        });
    }
}

fn press(window: &Window, x: f32, y: f32) {
    window.dispatch_event(WindowEvent::PointerPressed {
        position: LogicalPosition::new(x, y),
        button: PointerEventButton::Left,
    });
}

fn release(window: &Window, x: f32, y: f32) {
    window.dispatch_event(WindowEvent::PointerReleased {
        position: LogicalPosition::new(x, y),
        button: PointerEventButton::Left,
    });
}

fn clipboard(window: &Window) -> Option<String> {
    WindowInner::from_pub(window)
        .context()
        .platform()
        .clipboard_text(Clipboard::DefaultClipboard)
}
