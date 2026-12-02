use crate::{TransferItem, TransferKind, TransferWaylandTarget};
use chrovelleaf::transfer::wayland_drop::{FileDropEvent, WaylandFileDrop};
use i_slint_backend_winit::{
    winit::{
        raw_window_handle::{HasDisplayHandle, HasWindowHandle, RawDisplayHandle, RawWindowHandle},
        window::Window,
    },
    WinitWindowAccessor,
};
use slint::{ComponentHandle, Model, Timer, TimerMode};
use std::{cell::RefCell, error::Error, rc::Rc, sync::Arc, time::Duration};

struct Recipient {
    adapter: WaylandFileDrop,
    _window: Arc<Window>,
}

async fn attach(target: &TransferWaylandTarget) -> Result<Recipient, Box<dyn Error>> {
    let window = target.window().winit_window().await?;
    let (RawDisplayHandle::Wayland(display), RawWindowHandle::Wayland(surface)) = (
        window.display_handle()?.as_raw(),
        window.window_handle()?.as_raw(),
    ) else {
        return Err("The fixture needs a Wayland window".into());
    };
    // SAFETY: The retained native window outlives the adapter field.
    let adapter = unsafe { WaylandFileDrop::attach(display.display, surface.surface)? };
    Ok(Recipient {
        adapter,
        _window: window,
    })
}

pub fn run() -> Result<(), Box<dyn Error>> {
    let target = TransferWaylandTarget::new()?;
    target.on_received(|items| {
        let names = items
            .iter()
            .filter_map(|row| {
                std::path::Path::new(row.data.as_str())
                    .file_name()?
                    .to_str()
                    .map(str::to_owned)
            })
            .collect::<Vec<_>>();
        println!("wayland-drop:Copy:{}", names.join("|"));
    });
    target.show()?;
    let receiver = Rc::new(RefCell::new(None));
    let error = Rc::new(RefCell::new(None));
    let startup = receiver.clone();
    let startup_error = error.clone();
    let weak = target.as_weak();
    slint::spawn_local(async move {
        let Some(target) = weak.upgrade() else { return };
        match attach(&target).await {
            Ok(recipient) => {
                *startup.borrow_mut() = Some(recipient);
                println!("wayland-recipient-ready");
            }
            Err(error) => {
                *startup_error.borrow_mut() = Some(error);
                slint::quit_event_loop().expect("close failed Wayland receiver");
            }
        }
    })?;
    let weak = target.as_weak();
    let failure = error.clone();
    let timer = Timer::default();
    timer.start(TimerMode::Repeated, Duration::from_millis(12), move || {
        let Some(target) = weak.upgrade() else { return };
        let mut receiver = receiver.borrow_mut();
        let Some(recipient) = receiver.as_mut() else {
            return;
        };
        match recipient
            .adapter
            .poll(|point| target.invoke_hit(point.x as f32, point.y as f32))
        {
            Ok(events) => events.into_iter().for_each(|event| apply(&target, event)),
            Err(error) => {
                *failure.borrow_mut() = Some(error);
                target.invoke_leave();
                slint::quit_event_loop().expect("close failed Wayland receiver");
            }
        }
    });
    let result = slint::run_event_loop();
    drop(timer);
    result?;
    if let Some(error) = error.borrow_mut().take() {
        return Err(error);
    }
    Ok(())
}

fn apply(target: &TransferWaylandTarget, event: FileDropEvent) {
    match event {
        FileDropEvent::Enter(position) => {
            println!("wayland-enter:{:.2},{:.2}", position.x, position.y);
            target.invoke_enter(position.x as f32, position.y as f32);
        }
        FileDropEvent::Move(position) => {
            println!("wayland-motion:{:.2},{:.2}", position.x, position.y);
            target.invoke_motion(position.x as f32, position.y as f32);
        }
        FileDropEvent::Leave => target.invoke_leave(),
        FileDropEvent::Drop { position, paths } => {
            println!(
                "wayland-commit-position:{:.2},{:.2}",
                position.x, position.y
            );
            let items = paths
                .into_iter()
                .enumerate()
                .map(|(index, path)| {
                    Some(TransferItem {
                        key: format!("wayland-{index}").into(),
                        kind: TransferKind::Path,
                        mime_type: "application/octet-stream".into(),
                        data: path.into_os_string().into_string().ok()?.into(),
                    })
                })
                .collect::<Option<Vec<_>>>();
            if let Some(items) = items {
                target.invoke_commit(items.as_slice().into());
            } else {
                target.invoke_leave();
            }
        }
    }
}
