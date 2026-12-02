use crate::{policy, slint_operation, transfer_rows, DropOperation, TransferDestination};
use chrovelleaf::transfer::{DragSession, Item, Offer, Operation};
use i_slint_backend_winit::{winit::event::WindowEvent, EventResult, WinitWindowAccessor};
use slint::{ComponentHandle, Timer};
use std::{cell::RefCell, path::PathBuf, rc::Rc, time::Duration};

fn offer(paths: &[PathBuf]) -> Offer {
    Offer {
        items: paths
            .iter()
            .enumerate()
            .map(|(index, path)| {
                let mime = if path.is_dir() {
                    "inode/directory"
                } else if path
                    .extension()
                    .is_some_and(|ext| ext.eq_ignore_ascii_case("txt"))
                {
                    "text/plain"
                } else {
                    "application/octet-stream"
                };
                Item::path(format!("winit-{index}"), path.clone(), mime)
            })
            .collect(),
        operations: vec![Operation::Copy],
    }
}

// winit's native path events are window-wide and emitted once per file. The
// event loop does not mark the last file. Wait briefly for the batch to settle.
pub fn connect(target: &TransferDestination) {
    let pending = Rc::new(RefCell::new(Vec::new()));
    let mut hover = Vec::new();
    let settle = Timer::default();
    let weak = target.as_weak();
    target.window().on_winit_window_event(move |_, event| {
        let Some(target) = weak.upgrade() else {
            return EventResult::Propagate;
        };
        match event {
            WindowEvent::HoveredFile(path) => {
                println!("winit-hover-path");
                if !hover.contains(path) {
                    hover.push(path.clone());
                }
                let choice = policy(&target, 0)
                    .negotiate(&offer(&hover))
                    .map(slint_operation)
                    .unwrap_or(DropOperation::Cancel);
                target.invoke_target(0, choice);
            }
            WindowEvent::HoveredFileCancelled => {
                println!("winit-cancel-path");
                hover.clear();
                if pending.borrow().is_empty() {
                    target.invoke_clear();
                }
            }
            WindowEvent::DroppedFile(path) => {
                println!("winit-drop-path");
                hover.clear();
                pending.borrow_mut().push(path.clone());
                let pending = pending.clone();
                let weak = weak.clone();
                settle.start(
                    slint::TimerMode::SingleShot,
                    Duration::from_millis(16),
                    move || {
                        let paths = std::mem::take(&mut *pending.borrow_mut());
                        let Some(target) = weak.upgrade() else { return };
                        let mut session = DragSession::default();
                        session.begin(offer(&paths));
                        if let Some(result) = session.commit(&policy(&target, 0)) {
                            target.invoke_target(0, slint_operation(result.operation));
                            target.invoke_deliver(0, transfer_rows(result.items));
                        } else {
                            target.invoke_clear();
                        }
                    },
                );
            }
            _ => {}
        }
        EventResult::Propagate
    });
}
