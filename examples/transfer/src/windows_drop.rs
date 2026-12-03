use crate::{FixtureFiles, TransferItem, TransferKind, TransferWindowsTarget};
use chrovelleaf::transfer::windows_drop::{DropEvent, DropPoint, Hit, WindowsFileDrop};
use i_slint_backend_winit::{
    winit::{
        platform::windows::WindowAttributesExtWindows,
        raw_window_handle::{HasWindowHandle, RawWindowHandle},
        window::Window,
    },
    WinitWindowAccessor,
};
use slint::{ComponentHandle, Model};
use std::{cell::RefCell, error::Error, rc::Rc, sync::Arc};

struct Receiver {
    _registration: WindowsFileDrop,
    _window: Arc<Window>,
}

pub fn run(disable_right: bool) -> Result<(), Box<dyn Error>> {
    let backend = i_slint_backend_winit::Backend::builder()
        .with_renderer_name("software")
        .with_window_attributes_hook(|attributes| attributes.with_drag_and_drop(false))
        .build()?;
    slint::platform::set_platform(Box::new(backend))?;
    let fixtures = FixtureFiles::new()?;
    println!("target-fixtures:{}", fixtures.directory.display());
    let target = TransferWindowsTarget::new()?;
    target.set_right_enabled(!disable_right);
    target.on_received(|zone, items| {
        let names = items
            .iter()
            .filter_map(|row| {
                std::path::Path::new(row.data.as_str())
                    .file_name()?
                    .to_str()
                    .map(str::to_owned)
            })
            .collect::<Vec<_>>();
        println!("target-drop:{zone}:Copy:{}", names.join("|"));
    });
    target.on_exited(|zone| println!("target-exit:{zone}"));
    let receiver = Rc::new(RefCell::new(None));
    let closing = receiver.clone();
    target.window().on_close_requested(move || {
        closing.borrow_mut().take();
        slint::CloseRequestResponse::HideWindow
    });
    let error = Rc::new(RefCell::new(None));
    let slot = receiver.clone();
    let failure = error.clone();
    let weak = target.as_weak();
    slint::spawn_local(async move {
        let Some(target) = weak.upgrade() else { return };
        match attach(&target).await {
            Ok(value) => {
                *slot.borrow_mut() = Some(value);
                println!("target-ready:scale={}", target.window().scale_factor());
            }
            Err(error) => {
                *failure.borrow_mut() = Some(error);
                slint::quit_event_loop().expect("stop failed drop fixture");
            }
        }
    })?;
    let result = target.run();
    drop(receiver);
    result?;
    if let Some(error) = error.borrow_mut().take() {
        return Err(error);
    }
    Ok(())
}

async fn attach(target: &TransferWindowsTarget) -> Result<Receiver, Box<dyn Error>> {
    let window = target.window().winit_window().await?;
    let RawWindowHandle::Win32(handle) = window.window_handle()?.as_raw() else {
        return Err("Expected a Win32 window".into());
    };
    let viewport = target.as_weak();
    let hit_target = target.as_weak();
    let events = target.as_weak();
    // SAFETY: The registration is STA-bound, its window handle comes from winit, and the
    // receiver retains the native window until the registration has been revoked.
    let registration = unsafe {
        WindowsFileDrop::attach(
            std::ptr::NonNull::new(handle.hwnd.get() as *mut _).ok_or("Missing Win32 window")?,
            move || {
                viewport
                    .upgrade()
                    .map_or(0.0, |ui| f64::from(ui.window().scale_factor()))
            },
            move |point| {
                let target = hit_target.upgrade()?;
                let (x, y) = point.logical;
                let zone = target.invoke_hit(x as f32, y as f32);
                if zone < 0 {
                    return None;
                }
                Some(Hit {
                    zone: zone as u32,
                    local: (
                        x - f64::from(target.invoke_origin_x(zone)),
                        y - f64::from(target.invoke_origin_y(zone)),
                    ),
                })
            },
            move |event| events.upgrade().is_some_and(|target| apply(&target, event)),
        )?
    };
    Ok(Receiver {
        _registration: registration,
        _window: window,
    })
}

fn log(name: &str, hit: Hit, point: DropPoint) {
    let (px, py) = point.physical;
    let (x, y) = point.logical;
    let (lx, ly) = hit.local;
    println!("target-{name}:{}:{px},{py}:{x},{y}:{lx},{ly}", hit.zone);
}

fn apply(target: &TransferWindowsTarget, event: DropEvent) -> bool {
    match event {
        DropEvent::Enter { hit, point } => {
            log("enter", hit, point);
            target.invoke_enter(hit.zone as i32, hit.local.0 as f32, hit.local.1 as f32);
        }
        DropEvent::Move { hit, point } => {
            log("motion", hit, point);
            target.invoke_motion(hit.zone as i32, hit.local.0 as f32, hit.local.1 as f32);
        }
        DropEvent::Exit { zone } => target.invoke_leave(zone as i32),
        DropEvent::Drop { hit, point, paths } => {
            let items = paths
                .into_iter()
                .enumerate()
                .map(|(index, path)| {
                    Some(TransferItem {
                        key: format!("ole-{index}").into(),
                        kind: TransferKind::Path,
                        mime_type: "application/octet-stream".into(),
                        data: path.into_os_string().into_string().ok()?.into(),
                    })
                })
                .collect::<Option<Vec<_>>>();
            let Some(items) = items else { return false };
            log("release", hit, point);
            target.invoke_commit(hit.zone as i32, items.as_slice().into());
        }
    }
    true
}
