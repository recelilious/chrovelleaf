use crate::{FixtureFiles, TransferSystemSource};
use chrovelleaf::transfer::{
    x11_drag::{Outcome, X11DragSource},
    Item, Offer, Operation,
};
use i_slint_backend_winit::{
    winit::{
        event::{ElementState, WindowEvent},
        keyboard::{Key, NamedKey},
        raw_window_handle::{HasWindowHandle, RawWindowHandle},
    },
    EventResult, WinitWindowAccessor,
};
use slint::{ComponentHandle, Timer, TimerMode};
use std::{cell::RefCell, error::Error, fs, path::Path, rc::Rc, time::Duration};

pub fn run(
    fixtures: &FixtureFiles,
    preferred_operation: Operation,
    move_fixtures: bool,
) -> Result<(), Box<dyn Error>> {
    let second = fixtures.directory.join("Second #100% 文.txt");
    fs::write(&second, "Private X11 transfer fixture")?;
    let offer = Offer {
        items: vec![
            Item::text("text", "Chrovelleaf XDND 文"),
            Item::path("one", fixtures.file.clone(), "text/plain"),
            Item::path("two", second.clone(), "text/plain"),
        ],
        operations: match preferred_operation {
            Operation::Copy => vec![Operation::Copy, Operation::Move, Operation::Link],
            Operation::Move => vec![Operation::Move, Operation::Copy, Operation::Link],
            Operation::Link => vec![Operation::Link, Operation::Copy, Operation::Move],
        },
    };
    let source = TransferSystemSource::new()?;
    source.set_undecorated(true);
    source.show()?;
    let adapter = Rc::new(RefCell::<Option<X11DragSource>>::new(None));
    let ready = adapter.clone();
    let weak = source.as_weak();
    slint::spawn_local(async move {
        let Some(source) = weak.upgrade() else { return };
        match attach(&source).await {
            Ok((window, drag)) => {
                ready.replace(Some(drag));
                println!("xdnd-ready:pid={}:xid={window}", std::process::id());
            }
            Err(error) => {
                eprintln!("xdnd-init:{error}");
                slint::quit_event_loop().expect("exit failed fixture");
            }
        }
    })?;

    println!("xdnd-fixtures:{}", fixtures.directory.display());
    let start = adapter.clone();
    let weak = source.as_weak();
    source.on_start_drag(move || {
        if let Some(drag) = start.borrow_mut().as_mut() {
            match drag.begin(&offer) {
                Ok(()) => {
                    println!("xdnd-start");
                    if let Some(ui) = weak.upgrade() {
                        ui.set_status("Dragging text and files".into());
                    }
                }
                Err(error) => eprintln!("xdnd-begin:{error}"),
            }
        }
    });

    let keys = adapter.clone();
    let weak = source.as_weak();
    source.window().on_winit_window_event(move |_, event| {
        if let WindowEvent::KeyboardInput { event, .. } = event {
            if event.state == ElementState::Pressed
                && event.logical_key == Key::Named(NamedKey::Escape)
            {
                if let Some(outcome) = keys.borrow_mut().as_mut().and_then(X11DragSource::cancel) {
                    show_result(&weak, outcome);
                }
            }
        }
        EventResult::Propagate
    });

    let timer = Timer::default();
    let weak = source.as_weak();
    let managed_files =
        move_fixtures.then(|| (fixtures.directory.clone(), [fixtures.file.clone(), second]));
    timer.start(TimerMode::Repeated, Duration::from_millis(12), move || {
        if let Some(drag) = adapter.borrow_mut().as_mut() {
            match drag.poll() {
                Ok(Some(outcome)) => {
                    if let (Outcome::Dropped(Operation::Move), Some((directory, paths))) =
                        (outcome, &managed_files)
                    {
                        match move_test_files(
                            directory,
                            paths.each_ref().map(|path| path.as_path()),
                        ) {
                            Ok(()) => println!("xdnd-host-move:{}", paths.len()),
                            Err(error) => eprintln!("xdnd-host-move:{error}"),
                        }
                    }
                    show_result(&weak, outcome);
                }
                Ok(None) => {}
                Err(error) => eprintln!("xdnd-transport:{error}"),
            }
        }
    });
    Ok(slint::run_event_loop()?)
}

fn move_test_files(directory: &Path, paths: [&Path; 2]) -> std::io::Result<()> {
    let destination = directory.join("moved-after-confirmation");
    fs::create_dir(&destination)?;
    for path in paths {
        fs::rename(
            path,
            destination.join(path.file_name().expect("fixture filename")),
        )?;
    }
    Ok(())
}

async fn attach(source: &TransferSystemSource) -> Result<(u32, X11DragSource), Box<dyn Error>> {
    let window = source.window().winit_window().await?;
    let handle = match window.window_handle()?.as_raw() {
        RawWindowHandle::Xlib(handle) => handle.window.try_into()?,
        RawWindowHandle::Xcb(handle) => handle.window.get(),
        _ => return Err("expected an X11 winit window".into()),
    };
    Ok((handle, X11DragSource::connect(None, handle)?))
}

fn show_result(source: &slint::Weak<TransferSystemSource>, outcome: Outcome) {
    println!("xdnd-result:{outcome:?}");
    if let Some(source) = source.upgrade() {
        source.set_status(format!("{outcome:?}").into());
    }
}
