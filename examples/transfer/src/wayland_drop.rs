use crate::{TransferItem, TransferKind, TransferWaylandTarget, TransferWindowsTarget};
use chrovelleaf::transfer::wayland_drop::{
    DropFormat, DropPayload, FileDropEvent, OfferedFormats, Position, TargetEvent, TargetHit,
    WaylandDropTarget, WaylandFileDrop,
};
use i_slint_backend_winit::{
    winit::{
        raw_window_handle::{HasDisplayHandle, HasWindowHandle, RawDisplayHandle, RawWindowHandle},
        window::Window,
    },
    WinitWindowAccessor,
};
use slint::{ComponentHandle, Model, Timer, TimerMode};
use std::{
    cell::RefCell, error::Error, ffi::c_void, fmt::Write, path::PathBuf, ptr::NonNull, rc::Rc,
    sync::Arc, time::Duration,
};

struct Recipient<A> {
    adapter: A,
    _window: Arc<Window>,
}

async fn attach<A>(
    target: &slint::Window,
    bind: impl FnOnce(NonNull<c_void>, NonNull<c_void>) -> Result<A, Box<dyn Error>>,
) -> Result<Recipient<A>, Box<dyn Error>> {
    let window = target.winit_window().await?;
    let (RawDisplayHandle::Wayland(display), RawWindowHandle::Wayland(surface)) = (
        window.display_handle()?.as_raw(),
        window.window_handle()?.as_raw(),
    ) else {
        return Err("The fixture needs a Wayland window".into());
    };
    let adapter = bind(display.display, surface.surface)?;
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
        // SAFETY: attach retains the native window until after adapter teardown.
        match attach(target.window(), |display, surface| unsafe {
            WaylandFileDrop::attach(display, surface)
        })
        .await
        {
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
            if let Some(items) = path_items(paths) {
                target.invoke_commit(items.as_slice().into());
            } else {
                target.invoke_leave();
            }
        }
    }
}

fn path_items(paths: Vec<PathBuf>) -> Option<Vec<TransferItem>> {
    paths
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
        .collect()
}

pub fn run_typed(disable_right: bool, reject_sample: bool) -> Result<(), Box<dyn Error>> {
    let target = TransferWindowsTarget::new()?;
    target.set_wayland_fixture(true);
    target.set_text_enabled(true);
    target.set_right_enabled(!disable_right);
    target.on_received(|zone, items| {
        if let Some(row) = items
            .row_data(0)
            .filter(|row| row.kind == TransferKind::Text)
        {
            assert_eq!(items.row_count(), 1);
            assert_eq!(row.mime_type, "text/plain");
            let mut hex = String::new();
            for byte in row.data.as_bytes() {
                write!(hex, "{byte:02x}").unwrap();
            }
            println!("wayland-typed-drop:{zone}:Copy:Text:{hex}");
        } else {
            let names = items
                .iter()
                .filter_map(|row| {
                    std::path::Path::new(row.data.as_str())
                        .file_name()?
                        .to_str()
                        .map(str::to_owned)
                })
                .collect::<Vec<_>>();
            println!("wayland-typed-drop:{zone}:Copy:Files:{}", names.join("|"));
        }
    });
    target.on_exited(|zone| println!("wayland-typed-exit:{zone}"));
    target.show()?;
    let receiver = Rc::new(RefCell::new(None));
    let error = Rc::new(RefCell::new(None));
    let startup = receiver.clone();
    let startup_error = error.clone();
    let weak = target.as_weak();
    slint::spawn_local(async move {
        let Some(target) = weak.upgrade() else { return };
        // SAFETY: attach retains the native window until after adapter teardown.
        match attach(target.window(), |display, surface| unsafe {
            WaylandDropTarget::attach(display, surface)
        })
        .await
        {
            Ok(value) => {
                *startup.borrow_mut() = Some(value);
                println!("wayland-typed-ready:{}", std::process::id());
            }
            Err(error) => {
                *startup_error.borrow_mut() = Some(error);
                slint::quit_event_loop().expect("close failed Wayland recipient");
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
        let result = recipient.adapter.poll(
            |position, offered| typed_hit(&target, position, offered),
            |event| apply_typed(&target, event, reject_sample),
        );
        if let Err(error) = result {
            *failure.borrow_mut() = Some(error);
            slint::quit_event_loop().expect("close failed Wayland recipient");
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

fn typed_hit(
    target: &TransferWindowsTarget,
    position: Position,
    offered: OfferedFormats,
) -> Option<TargetHit> {
    let zone = target.invoke_hit(position.x as f32, position.y as f32);
    if zone < 0 {
        return None;
    }
    let format = if zone == 1 && offered.files {
        DropFormat::Files
    } else if offered.utf8_text {
        DropFormat::Utf8Text
    } else if offered.plain_text {
        DropFormat::PlainText
    } else {
        return None;
    };
    Some(TargetHit {
        zone: zone as u32,
        format,
    })
}

fn apply_typed(ui: &TransferWindowsTarget, event: TargetEvent, reject_sample: bool) -> bool {
    let log = |kind: &str, target: TargetHit, position: Position| {
        println!(
            "wayland-typed-{kind}:{}:{}:{:.2},{:.2}",
            target.zone,
            target.format.mime_type(),
            position.x,
            position.y
        );
    };
    let local = |zone, position: Position| {
        (
            position.x as f32 - ui.invoke_origin_x(zone),
            position.y as f32 - ui.invoke_origin_y(zone),
        )
    };
    match event {
        TargetEvent::Enter { target, position } => {
            log("enter", target, position);
            let (x, y) = local(target.zone as i32, position);
            ui.invoke_enter(target.zone as i32, x, y);
        }
        TargetEvent::Move { target, position } => {
            log("motion", target, position);
            let (x, y) = local(target.zone as i32, position);
            ui.invoke_motion(target.zone as i32, x, y);
        }
        TargetEvent::Leave { target } => ui.invoke_leave(target.zone as i32),
        TargetEvent::Drop {
            target,
            position,
            payload,
        } => {
            log("release", target, position);
            let items = match payload {
                DropPayload::Paths(paths) => {
                    let Some(items) = path_items(paths) else {
                        return false;
                    };
                    items
                }
                DropPayload::Text(text) => {
                    if reject_sample && text == "decline this sample" {
                        println!("wayland-typed-reject:{}", target.zone);
                        return false;
                    }
                    vec![TransferItem {
                        key: "wayland-text".into(),
                        kind: TransferKind::Text,
                        mime_type: "text/plain".into(),
                        data: text.into(),
                    }]
                }
            };
            ui.invoke_commit(target.zone as i32, items.as_slice().into());
        }
    }
    true
}
