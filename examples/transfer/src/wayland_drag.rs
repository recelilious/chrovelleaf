use crate::{FixtureFiles, TransferSystemSource};
use chrovelleaf::transfer::{wayland_drag::WaylandDragSource, Item, Offer, Operation};
use i_slint_backend_winit::{
    winit::{
        event::{ElementState, WindowEvent},
        keyboard::{Key, NamedKey},
        raw_window_handle::{HasDisplayHandle, HasWindowHandle, RawDisplayHandle, RawWindowHandle},
        window::Window,
    },
    EventResult, WinitWindowAccessor,
};
use slint::{ComponentHandle, Timer, TimerMode};
use std::{cell::RefCell, error::Error, fs, rc::Rc, sync::Arc, time::Duration};

struct Source {
    adapter: WaylandDragSource,
    _window: Arc<Window>,
}

async fn attach(source: &TransferSystemSource) -> Result<Source, Box<dyn Error>> {
    let window = source.window().winit_window().await?;
    let (RawDisplayHandle::Wayland(display), RawWindowHandle::Wayland(surface)) = (
        window.display_handle()?.as_raw(),
        window.window_handle()?.as_raw(),
    ) else {
        return Err("The fixture needs a Wayland window".into());
    };
    // SAFETY: The UI-thread adapter is released before its retained native window.
    let adapter = unsafe { WaylandDragSource::attach(display.display, surface.surface)? };
    Ok(Source {
        adapter,
        _window: window,
    })
}

pub fn run(fixtures: &FixtureFiles) -> Result<(), Box<dyn Error>> {
    let second = fixtures.directory.join("Second #100% 文.txt");
    fs::write(&second, "Private Wayland drag fixture")?;
    let offer = Offer {
        items: vec![
            Item::text("text", "Chrovelleaf Wayland 文"),
            Item::path("one", fixtures.file.clone(), "text/plain"),
            Item::path("two", second, "text/plain"),
        ],
        operations: vec![Operation::Copy, Operation::Move],
    };
    println!("wayland-drag-fixtures:{}", fixtures.directory.display());

    let source = TransferSystemSource::new()?;
    source.set_source_title("Chrovelleaf Wayland Drag Source".into());
    source.set_source_background(slint::Color::from_rgb_u8(0xe0, 0xba, 0x35).into());
    source.set_undecorated(true);
    let adapter = Rc::new(RefCell::<Option<Source>>::new(None));
    let closing = adapter.clone();
    source.window().on_close_requested(move || {
        closing.borrow_mut().take();
        slint::CloseRequestResponse::HideWindow
    });
    source.show()?;
    let failure = Rc::new(RefCell::new(None));
    let pending = adapter.clone();
    let attach_error = failure.clone();
    let weak = source.as_weak();
    slint::spawn_local(async move {
        let Some(source) = weak.upgrade() else { return };
        match attach(&source).await {
            Ok(value) => {
                *pending.borrow_mut() = Some(value);
                println!("wayland-drag-ready:{}", std::process::id());
            }
            Err(error) => {
                *attach_error.borrow_mut() = Some(error);
                slint::quit_event_loop().expect("exit failed Wayland source");
            }
        }
    })?;

    let start = adapter.clone();
    let weak = source.as_weak();
    source.on_start_drag(move || {
        let mut source = start.borrow_mut();
        let Some(source) = source.as_mut() else {
            return;
        };
        match source.adapter.begin(&offer) {
            Ok(Some(serial)) => {
                println!("wayland-drag-start:{serial}");
                if let Some(ui) = weak.upgrade() {
                    ui.set_status("Dragging text and files".into());
                }
            }
            Ok(None) => eprintln!("wayland-drag-ineligible"),
            Err(error) => eprintln!("wayland-drag-begin:{error}"),
        }
    });
    let keys = adapter.clone();
    source.window().on_winit_window_event(move |_, event| {
        if let WindowEvent::KeyboardInput { event, .. } = event {
            if event.state == ElementState::Pressed
                && event.logical_key == Key::Named(NamedKey::Escape)
            {
                if let Some(source) = keys.borrow_mut().as_mut() {
                    println!("wayland-drag-escape");
                    source.adapter.cancel();
                }
            }
        }
        EventResult::Propagate
    });

    let timer = Timer::default();
    let weak = source.as_weak();
    let poll_error = failure.clone();
    // The private integration checker uses this marker to exercise explicit host cancellation.
    let test_cancel = std::env::var_os("TRANSFER_WAYLAND_TEST_CONTROL")
        .map(|_| fixtures.directory.join("cancel-wayland-drag"));
    timer.start(TimerMode::Repeated, Duration::from_millis(12), move || {
        if let Some(source) = adapter.borrow_mut().as_mut() {
            if test_cancel
                .as_ref()
                .is_some_and(|path| fs::remove_file(path).is_ok())
            {
                println!("wayland-drag-host-cancel");
                source.adapter.cancel();
            }
            match source.adapter.poll() {
                Ok(Some(outcome)) => {
                    println!("wayland-drag-result:{outcome:?}");
                    if let Some(ui) = weak.upgrade() {
                        ui.set_status(format!("{outcome:?}").into());
                    }
                }
                Ok(None) => {}
                Err(error) => {
                    *poll_error.borrow_mut() = Some(error);
                    slint::quit_event_loop().expect("exit failed Wayland source");
                }
            }
        }
    });
    slint::run_event_loop()?;
    if let Some(error) = failure.borrow_mut().take() {
        return Err(error);
    }
    Ok(())
}
