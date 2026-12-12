// SPDX-License-Identifier: Apache-2.0
use crate::{ClipboardContent, ClipboardPasteWindow, DropOperation, TransferItem, TransferKind};
use chrovelleaf::transfer::read_clipboard_text;
use i_slint_backend_winit::{
    winit::raw_window_handle::{HasWindowHandle, RawWindowHandle},
    WinitWindowAccessor,
};
use slint::{
    platform::{Key, WindowEvent},
    ComponentHandle, Model, SharedString, Timer, Window,
};
use std::{
    cell::{Cell, RefCell},
    error::Error,
    rc::Rc,
    time::Duration,
};

type Result = std::result::Result<(), Box<dyn Error>>;
const SAMPLE: &str = "Private transfer clipboard";
const UNICODE: &str = "café 文 🧪 e\u{301}\r\nsecond\n";

fn row(mime: &str, data: &str) -> TransferItem {
    TransferItem {
        key: "clipboard-item".into(),
        kind: TransferKind::Text,
        mime_type: mime.into(),
        data: data.into(),
    }
}

fn contents(items: Vec<TransferItem>) -> ClipboardContent {
    ClipboardContent {
        available: true,
        items: items.as_slice().into(),
    }
}

fn native_contents(window: &Window) -> ClipboardContent {
    read_clipboard_text(window)
        .map(|text| contents(vec![row("text/plain", &text)]))
        .unwrap_or_default()
}

pub fn run(verify_fixture: bool) -> Result {
    let app = ClipboardPasteWindow::new()?;
    let weak = app.as_weak();
    app.on_clipboard_items(move || {
        weak.upgrade()
            .map(|app| native_contents(app.window()))
            .unwrap_or_default()
    });
    let weak = app.as_weak();
    app.on_received(move |items, operation, x, y| {
        if verify_fixture {
            assert!(
                is_sample(&items.iter().collect::<Vec<_>>()),
                "unexpected fixture clipboard payload"
            );
            assert!(operation == DropOperation::Copy && (x, y) == (0., 0.));
            println!("clipboard-native-copy:verified");
        }
        if let Some(app) = weak.upgrade() {
            app.set_status(
                format!(
                    "Received {} clipboard representation(s).",
                    items.row_count()
                )
                .into(),
            );
        }
    });
    if verify_fixture {
        app.on_sibling_edited(|text| {
            assert!(text == SAMPLE, "unexpected sibling clipboard payload");
            println!("clipboard-native-sibling:verified");
            slint::quit_event_loop().expect("end the native clipboard fixture");
        });
    }
    app.run()?;
    Ok(())
}

fn is_sample(items: &[TransferItem]) -> bool {
    matches!(items, [item] if item.kind == TransferKind::Text
        && item.mime_type == "text/plain" && item.data == SAMPLE)
}

fn verify_shortcuts(
    window: &Window,
    requests: &Cell<usize>,
    deliveries: &RefCell<Vec<Delivery>>,
    marker: &str,
) {
    for (name, modifier, symbol, repeats, presses, expected) in [
        ("Control+V", Key::Control, "V".into(), 0, 1, 1),
        ("Shift+Insert", Key::Shift, Key::Insert.into(), 0, 1, 1),
        ("Control+V-repeat", Key::Control, "v".into(), 1, 1, 2),
        ("Control+V-separate", Key::Control, "v".into(), 0, 2, 2),
        ("Shift+V", Key::Shift, "V".into(), 0, 1, 0),
    ] {
        let symbol: SharedString = symbol;
        let before = requests.get();
        let delivered = deliveries.borrow().len();
        for _ in 0..presses {
            key_chord(window, modifier, symbol.clone(), repeats);
        }
        assert_eq!(requests.get() - before, expected, "{name} provider calls");
        assert_eq!(
            deliveries.borrow().len() - delivered,
            expected,
            "{name} deliveries"
        );
        println!("{marker}:{name}:{expected}");
    }
}

#[derive(Clone, Copy)]
enum Provider {
    Rich,
    Empty,
    EmptyText,
    Missing,
    RedirectFocus,
    Native,
}

struct Delivery {
    items: Vec<TransferItem>,
    operation: DropOperation,
    position: (f32, f32),
}

fn probe(app: &ClipboardPasteWindow, test_native: bool) {
    let requests = Rc::new(Cell::new(0));
    let provider = Rc::new(Cell::new(Provider::Rich));
    let deliveries = Rc::new(RefCell::new(Vec::<Delivery>::new()));
    let lifecycle = Rc::new(RefCell::new(Vec::<SharedString>::new()));
    let forwarded = Rc::new(Cell::new(0));

    let mode = provider.clone();
    let calls = requests.clone();
    let weak = app.as_weak();
    app.on_clipboard_items(move || {
        calls.set(calls.get() + 1);
        let app = weak.unwrap();
        match mode.get() {
            Provider::Rich => {
                assert!(!app.invoke_request_paste(), "reader reentered paste");
                contents(vec![
                    row("text/plain", UNICODE),
                    row("text/html", "<b>fixture</b>"),
                ])
            }
            Provider::Empty => contents(Vec::new()),
            Provider::EmptyText => contents(vec![row("text/plain", "")]),
            Provider::Missing => ClipboardContent::default(),
            Provider::RedirectFocus => {
                app.invoke_focus_sibling();
                contents(vec![row("text/plain", "fixture")])
            }
            Provider::Native => native_contents(app.window()),
        }
    });
    let delivered = deliveries.clone();
    let weak = app.as_weak();
    app.on_received(move |items, operation, x, y| {
        assert!(
            !weak.unwrap().invoke_request_paste(),
            "delivery reentered paste"
        );
        delivered.borrow_mut().push(Delivery {
            items: items.iter().collect(),
            operation,
            position: (x, y),
        });
    });
    let events = lifecycle.clone();
    app.on_lifecycle(move |event| events.borrow_mut().push(event));
    let count = forwarded.clone();
    app.on_editor_shortcut(move || count.set(count.get() + 1));
    app.set_route_editor_keys(true);

    let window = app.window();
    window.dispatch_event(WindowEvent::WindowActiveChanged(true));
    app.invoke_focus_zone();
    assert!(app.get_zone_focused());
    verify_shortcuts(window, &requests, &deliveries, "clipboard-shortcut");
    assert!(lifecycle.borrow().is_empty());
    for delivery in deliveries.borrow().iter() {
        assert_eq!(delivery.operation, DropOperation::Copy);
        assert_eq!(delivery.position, (0., 0.));
        assert_eq!(delivery.items.len(), 2);
        let [plain, html] = delivery.items.as_slice() else {
            unreachable!()
        };
        assert!(
            plain.key == html.key
                && plain.mime_type == "text/plain"
                && plain.data == UNICODE
                && html.mime_type == "text/html"
                && html.data == "<b>fixture</b>"
        );
    }
    let initial = deliveries.borrow().len();
    assert_eq!(initial, 6);
    key_chord(window, Key::Alt, "v", 0);
    key_chord(window, Key::Control, Key::Insert, 0);
    assert_eq!(
        requests.get(),
        initial,
        "an unrelated chord read the clipboard"
    );

    provider.set(Provider::Empty);
    assert!(app.invoke_request_paste());
    assert!(deliveries.borrow()[initial].items.is_empty());
    provider.set(Provider::EmptyText);
    paste_key(window, "v", 0);
    assert!(
        matches!(deliveries.borrow()[initial + 1].items.as_slice(), [item] if item.data.is_empty())
    );
    provider.set(Provider::Missing);
    paste_key(window, "v", 0);
    assert_eq!(requests.get(), initial + 3);
    assert_eq!(deliveries.borrow().len(), initial + 2);

    provider.set(Provider::RedirectFocus);
    paste_key(window, "v", 1);
    assert!(app.get_sibling_focused());
    assert_eq!(requests.get(), initial + 4);
    key_chord(window, Key::Shift, Key::Insert, 0);
    app.invoke_focus_child();
    assert!(app.get_child_focused());
    paste_key(window, "v", 0);
    key_chord(window, Key::Shift, Key::Insert, 0);
    assert_eq!(forwarded.get(), 4);
    assert!(!app.invoke_request_paste());
    assert_eq!(requests.get(), initial + 4);
    assert_eq!(deliveries.borrow().len(), initial + 2);

    app.invoke_focus_zone();
    window.dispatch_event(WindowEvent::WindowActiveChanged(false));
    assert!(!app.invoke_request_paste());
    window.dispatch_event(WindowEvent::WindowActiveChanged(true));
    app.set_paste_enabled(false);
    paste_key(window, "v", 0);
    app.set_paste_enabled(true);
    app.set_zone_enabled(false);
    app.invoke_focus_zone();
    paste_key(window, "v", 0);
    key_chord(window, Key::Shift, Key::Insert, 0);
    assert_eq!(requests.get(), initial + 4);
    assert_eq!(deliveries.borrow().len(), initial + 2);
    app.set_zone_enabled(true);
    app.invoke_focus_zone();

    provider.set(Provider::Rich);
    app.invoke_enter_drag();
    paste_key(window, "v", 0);
    assert_eq!(app.get_operation(), DropOperation::Move);
    assert_eq!((app.get_drag_x(), app.get_drag_y()), (31., 44.));
    assert_eq!(lifecycle.borrow().as_slice(), ["enter"]);
    assert_eq!(
        deliveries.borrow()[initial + 2].operation,
        DropOperation::Copy
    );
    assert_eq!(deliveries.borrow()[initial + 2].position, (0., 0.));
    let moved = [row("text/plain", "managed drag fixture")];
    app.invoke_finish_drag(moved.as_slice().into());
    assert_eq!(lifecycle.borrow().as_slice(), ["enter", "exit"]);
    assert_eq!(app.get_operation(), DropOperation::Cancel);
    assert_eq!(
        deliveries.borrow()[initial + 3].operation,
        DropOperation::Move
    );
    assert_eq!(deliveries.borrow()[initial + 3].position, (31., 44.));
    let before_native = deliveries.borrow().len();
    assert_eq!(before_native, initial + 4);

    if test_native {
        provider.set(Provider::Native);
        app.set_route_editor_keys(false);
        verify_shortcuts(window, &requests, &deliveries, "clipboard-native-shortcut");
        assert_eq!(deliveries.borrow().len(), before_native + initial);
        assert!(
            deliveries.borrow()[before_native..]
                .iter()
                .all(|delivery| delivery.operation == DropOperation::Copy
                    && delivery.position == (0., 0.)
                    && is_sample(&delivery.items)),
            "clipboard differs from the seeded fixture"
        );
        app.invoke_focus_sibling();
        paste_key(window, "v", 0);
        assert!(
            app.get_sibling_text() == SAMPLE,
            "sibling did not paste the isolated sample"
        );
        app.invoke_focus_child();
        paste_key(window, "v", 0);
        assert!(
            app.get_child_text() == SAMPLE,
            "child did not paste the isolated sample"
        );
        assert_eq!(deliveries.borrow().len(), before_native + initial);
    }
    println!("clipboard-probe:focus,rich,empty,shortcuts,repeat,drag:passed");
    if test_native {
        println!("clipboard-probe:known-text,child,sibling:passed");
    }
}

fn paste_key(window: &Window, letter: &str, repeats: usize) {
    key_chord(window, Key::Control, letter, repeats);
}

fn key_chord(window: &Window, modifier: Key, symbol: impl Into<SharedString>, repeats: usize) {
    let modifier: SharedString = modifier.into();
    let text: SharedString = symbol.into();
    window.dispatch_event(WindowEvent::KeyPressed {
        text: modifier.clone(),
    });
    window.dispatch_event(WindowEvent::KeyPressed { text: text.clone() });
    for _ in 0..repeats {
        window.dispatch_event(WindowEvent::KeyPressRepeated { text: text.clone() });
    }
    window.dispatch_event(WindowEvent::KeyReleased { text });
    window.dispatch_event(WindowEvent::KeyReleased { text: modifier });
}

#[cfg(feature = "clipboard-fixture")]
pub fn isolated() -> Result {
    use i_slint_core::{platform::Clipboard, window::WindowInner};
    i_slint_backend_testing::init_no_event_loop();
    let app = ClipboardPasteWindow::new()?;
    app.show()?;
    WindowInner::from_pub(app.window())
        .context()
        .platform()
        .set_clipboard_text(SAMPLE, Clipboard::DefaultClipboard);
    probe(&app, true);
    Ok(())
}

pub fn directed(test_native: bool) -> Result {
    let app = ClipboardPasteWindow::new()?;
    app.show()?;
    let weak = app.as_weak();
    let failure = Rc::new(RefCell::new(None::<Box<dyn Error>>));
    let error = failure.clone();
    slint::spawn_local(async move {
        let app = weak.unwrap();
        let identity = async {
            let window = app.window().winit_window().await?;
            let backend = match window.window_handle()?.as_raw() {
                RawWindowHandle::Win32(_) => "win32",
                RawWindowHandle::Wayland(_) => "wayland",
                RawWindowHandle::Xlib(_) | RawWindowHandle::Xcb(_) => "x11",
                RawWindowHandle::AppKit(_) => "appkit",
                _ => return Err("unexpected winit backend".into()),
            };
            Ok::<_, Box<dyn Error>>(backend)
        }
        .await;
        match identity {
            Ok(backend) => {
                println!("clipboard-probe:backend:{backend}");
                Timer::single_shot(Duration::from_millis(1300), move || {
                    probe(&app, test_native);
                    slint::quit_event_loop().expect("end clipboard probe");
                });
            }
            Err(problem) => {
                *error.borrow_mut() = Some(problem);
                slint::quit_event_loop().expect("end failed clipboard probe");
            }
        }
    })?;
    slint::run_event_loop()?;
    if let Some(error) = failure.borrow_mut().take() {
        return Err(error);
    }
    Ok(())
}
