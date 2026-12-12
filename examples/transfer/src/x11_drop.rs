use crate::{TransferItem, TransferKind, TransferWindowsTarget};
use chrovelleaf::transfer::x11_drop::{
    DropFormat, DropPayload, DropPoint, OfferedFormats, TargetEvent, TargetHit, X11DropTarget,
};
use i_slint_backend_winit::{
    winit::{
        event::WindowEvent,
        raw_window_handle::{HasWindowHandle, RawWindowHandle},
        window::Window,
    },
    EventResult, WinitWindowAccessor,
};
use slint::{ComponentHandle, Model, Timer, TimerMode};
use std::{cell::RefCell, error::Error, fmt::Write, rc::Rc, sync::Arc, time::Duration};

struct Recipient {
    adapter: X11DropTarget,
    _window: Arc<Window>,
}

async fn attach(ui: &slint::Window) -> Result<(u32, Recipient), Box<dyn Error>> {
    let window = ui.winit_window().await?;
    let xid = match window.window_handle()?.as_raw() {
        RawWindowHandle::Xlib(handle) => u32::try_from(handle.window)?,
        RawWindowHandle::Xcb(handle) => handle.window.get(),
        _ => return Err("The fixture needs an X11 window".into()),
    };
    let adapter = X11DropTarget::attach(None, xid)?;
    Ok((
        xid,
        Recipient {
            adapter,
            _window: window,
        },
    ))
}

pub fn run(disable_right: bool, disable_after_enter: bool) -> Result<(), Box<dyn Error>> {
    let target = TransferWindowsTarget::new()?;
    target.set_x11_fixture(true);
    target.set_text_enabled(true);
    target.set_right_enabled(!disable_right);
    target.on_received(|zone, items| {
        if let Some(row) = items
            .row_data(0)
            .filter(|row| row.kind == TransferKind::Text)
        {
            assert_eq!(items.row_count(), 1);
            assert_eq!(row.mime_type, "text/plain");
            println!(
                "x11-typed-drop:{zone}:Copy:Text:{}",
                hex(row.data.as_bytes())
            );
        } else {
            let paths = items
                .iter()
                .map(|row| hex(row.data.as_bytes()))
                .collect::<Vec<_>>();
            println!("x11-typed-drop:{zone}:Copy:Files:{}", paths.join("|"));
        }
    });
    target.window().on_winit_window_event(|_, event| {
        let event = match event {
            WindowEvent::HoveredFile(_) => "hover",
            WindowEvent::DroppedFile(_) => "drop",
            WindowEvent::HoveredFileCancelled => "cancel",
            _ => return EventResult::Propagate,
        };
        println!("x11-stock:{event}");
        EventResult::Propagate
    });
    target.show()?;

    let receiver = Rc::new(RefCell::new(None));
    let error = Rc::new(RefCell::new(None));
    let startup = receiver.clone();
    let startup_error = error.clone();
    let weak = target.as_weak();
    slint::spawn_local(async move {
        let Some(target) = weak.upgrade() else { return };
        match attach(target.window()).await {
            Ok((xid, recipient)) => {
                *startup.borrow_mut() = Some(recipient);
                println!("x11-typed-ready:{}:{xid}", std::process::id());
            }
            Err(error) => {
                *startup_error.borrow_mut() = Some(error);
                slint::quit_event_loop().expect("close failed X11 recipient");
            }
        }
    })?;

    let weak = target.as_weak();
    let failure = error.clone();
    let polling = receiver.clone();
    let timer = Timer::default();
    timer.start(TimerMode::Repeated, Duration::from_millis(12), move || {
        let Some(target) = weak.upgrade() else { return };
        let mut receiver = polling.borrow_mut();
        let Some(recipient) = receiver.as_mut() else {
            return;
        };
        let result = recipient.adapter.poll(
            target.window().scale_factor(),
            |point, formats| hit(&target, point, formats),
            |event| apply(&target, event, disable_after_enter),
        );
        if let Err(error) = result {
            *failure.borrow_mut() = Some(error);
            slint::quit_event_loop().expect("close failed X11 recipient");
        }
    });

    let result = slint::run_event_loop();
    drop(timer);
    receiver.borrow_mut().take();
    result?;
    if let Some(error) = error.borrow_mut().take() {
        return Err(error);
    }
    Ok(())
}

fn hex(bytes: &[u8]) -> String {
    let mut hex = String::with_capacity(bytes.len() * 2);
    for byte in bytes {
        write!(hex, "{byte:02x}").unwrap();
    }
    hex
}

fn hit(ui: &TransferWindowsTarget, point: DropPoint, formats: OfferedFormats) -> Option<TargetHit> {
    let zone = u32::try_from(ui.invoke_hit(point.logical_x, point.logical_y)).ok()?;
    let format = if zone == 1 && formats.files {
        DropFormat::Files
    } else {
        [
            DropFormat::Utf8Text,
            DropFormat::Utf8String,
            DropFormat::PlainText,
        ]
        .into_iter()
        .find(|format| formats.supports(*format))?
    };
    Some(TargetHit { zone, format })
}

fn apply(ui: &TransferWindowsTarget, event: TargetEvent, disable_after_enter: bool) -> bool {
    let log = |kind, hit: TargetHit, point: DropPoint| {
        println!(
            "x11-typed-{kind}:{}:{:?}:{},{}:{:.2},{:.2}",
            hit.zone,
            hit.format,
            point.physical_x,
            point.physical_y,
            point.logical_x,
            point.logical_y
        );
    };
    let local = |hit: TargetHit, point: DropPoint| {
        let zone = hit.zone as i32;
        (
            zone,
            point.logical_x - ui.invoke_origin_x(zone),
            point.logical_y - ui.invoke_origin_y(zone),
        )
    };
    match event {
        TargetEvent::Enter { hit, point } => {
            log("enter", hit, point);
            let (zone, x, y) = local(hit, point);
            ui.invoke_enter(zone, x, y);
            if hit.zone == 1 && disable_after_enter {
                let weak = ui.as_weak();
                Timer::single_shot(Duration::from_millis(90), move || {
                    if let Some(ui) = weak.upgrade() {
                        ui.set_right_enabled(false);
                        println!("x11-typed-disabled:1");
                    }
                });
            }
        }
        TargetEvent::Move { hit, point } => {
            log("move", hit, point);
            let (zone, x, y) = local(hit, point);
            ui.invoke_motion(zone, x, y);
        }
        TargetEvent::Leave { hit } => {
            println!("x11-typed-leave:{}", hit.zone);
            ui.invoke_leave(hit.zone as i32);
        }
        TargetEvent::Drop {
            hit,
            point,
            payload,
        } => {
            log("release", hit, point);
            let items = match payload {
                DropPayload::Paths(paths) => paths
                    .into_iter()
                    .enumerate()
                    .map(|(index, path)| {
                        Some(TransferItem {
                            key: format!("x11-path-{index}").into(),
                            kind: TransferKind::Path,
                            mime_type: "application/octet-stream".into(),
                            data: path.into_os_string().into_string().ok()?.into(),
                        })
                    })
                    .collect::<Option<Vec<_>>>(),
                DropPayload::Text(text) if text == "decline this sample" => None,
                DropPayload::Text(text) => Some(vec![TransferItem {
                    key: "x11-text".into(),
                    kind: TransferKind::Text,
                    mime_type: "text/plain".into(),
                    data: text.into(),
                }]),
            };
            let Some(items) = items else { return false };
            ui.invoke_commit(hit.zone as i32, items.as_slice().into());
        }
    }
    true
}
