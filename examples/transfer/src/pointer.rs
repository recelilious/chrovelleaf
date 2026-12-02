use crate::{slint_operation, transfer_rows, DropOperation, FixtureFiles, TransferPointer};
use chrovelleaf::transfer::{DragSession, DropPolicy, Item, Offer, Operation};
use slint::platform::{PointerEventButton, WindowEvent};
use slint::{ComponentHandle, Model, Rgba8Pixel, SharedPixelBuffer};
use std::{cell::RefCell, error::Error, rc::Rc, time::Duration};

fn policy(ui: &TransferPointer) -> DropPolicy {
    DropPolicy {
        accepted_types: ui
            .get_types()
            .iter()
            .map(|entry| entry.to_string())
            .collect(),
        ..DropPolicy::default()
    }
}

fn payload(transfer: &slint::DataTransfer) -> Option<Rc<Offer>> {
    transfer.user_data()?.downcast().ok()
}

pub fn run(fixtures: &FixtureFiles, verify: bool) -> Result<(), Box<dyn Error>> {
    let ui = TransferPointer::new()?;
    let offer = Offer {
        items: vec![
            Item::text("caption", "Transfer text"),
            Item::path("file", fixtures.file.clone(), "application/octet-stream"),
        ],
        operations: vec![Operation::Move, Operation::Copy],
    };
    let mut data = slint::DataTransfer::default();
    data.set_plain_text("Transfer text".into())
        .set_file_paths([&fixtures.file])
        .set_user_data(Rc::new(offer));
    ui.set_payload(data);

    let weak = ui.as_weak();
    ui.on_operation(move |data, _| {
        let Some(ui) = weak.upgrade() else {
            return DropOperation::Cancel;
        };
        payload(&data)
            .and_then(|offer| policy(&ui).negotiate(&offer))
            .map(slint_operation)
            .unwrap_or(DropOperation::Cancel)
    });
    let weak = ui.as_weak();
    ui.on_items(move |data| {
        let (Some(ui), Some(offer)) = (weak.upgrade(), payload(&data)) else {
            return Default::default();
        };
        let mut session = DragSession::default();
        session.begin((*offer).clone());
        session
            .commit(&policy(&ui))
            .map(|drop| transfer_rows(drop.items))
            .unwrap_or_default()
    });

    ui.show()?;
    let weak = ui.as_weak();
    slint::Timer::single_shot(Duration::from_millis(300), move || {
        let ui = weak.unwrap();
        if let Err(error) = set_preview_image(&ui) {
            eprintln!("Could not capture the pointer preview: {error}");
        }
    });
    if verify {
        verify_pointer(&ui)
    } else {
        ui.on_received(|rows, operation| println!("pointer:{operation:?}:{}", rows.row_count()));
        slint::run_event_loop()?;
        Ok(())
    }
}

fn set_preview_image(ui: &TransferPointer) -> Result<(), Box<dyn Error>> {
    ui.set_preview_image(slint::Image::from_rgba8(preview_bitmap(ui.window())?));
    Ok(())
}

pub(crate) fn preview_bitmap(
    window: &slint::Window,
) -> Result<SharedPixelBuffer<Rgba8Pixel>, Box<dyn Error>> {
    let rgba = window.take_snapshot()?;
    let scale = window.scale_factor();
    let pixel = |logical: u32| (logical as f32 * scale).round() as usize;
    let (x, y, width, height) = (pixel(16), pixel(16), pixel(206), pixel(46));
    let stride = rgba.width() as usize;
    if x + width > stride || y + height > rgba.height() as usize {
        return Err("preview exceeds captured window".into());
    }
    let mut preview = SharedPixelBuffer::<Rgba8Pixel>::new(width as u32, height as u32);
    for (index, row) in preview.make_mut_slice().chunks_exact_mut(width).enumerate() {
        let start = (y + index) * stride + x;
        row.copy_from_slice(&rgba.as_slice()[start..start + width]);
    }
    Ok(preview)
}

fn press_and_drag(ui: &TransferPointer) {
    let window = ui.window();
    window.dispatch_event(WindowEvent::PointerPressed {
        position: slint::LogicalPosition::new(34.0, 35.0),
        button: PointerEventButton::Left,
    });
    for (x, y) in [(92., 48.), (280., 100.), (304., 112.)] {
        window.dispatch_event(WindowEvent::PointerMoved {
            position: slint::LogicalPosition::new(x, y),
        });
    }
}

fn release(ui: &TransferPointer) {
    ui.window().dispatch_event(WindowEvent::PointerReleased {
        position: slint::LogicalPosition::new(304., 112.),
        button: PointerEventButton::Left,
    });
}

fn verify_pointer(ui: &TransferPointer) -> Result<(), Box<dyn Error>> {
    let events = Rc::new(RefCell::new(Vec::new()));
    let outcome = Rc::new(RefCell::new(false));
    ui.on_entered({
        let events = events.clone();
        move || events.borrow_mut().push("enter".into())
    });
    ui.on_exited({
        let events = events.clone();
        move || events.borrow_mut().push("exit".into())
    });
    ui.on_received({
        let events = events.clone();
        move |rows, operation| {
            let valid = operation == slint_operation(Operation::Copy)
                && rows
                    .iter()
                    .map(|row| row.key.to_string())
                    .collect::<Vec<_>>()
                    == ["caption", "file"];
            events.borrow_mut().push(format!("drop:{valid}"));
        }
    });
    ui.on_finished({
        let events = events.clone();
        move |action| events.borrow_mut().push(format!("finish:{action:?}"))
    });
    let weak = ui.as_weak();
    let saved = outcome.clone();
    slint::Timer::single_shot(Duration::from_millis(430), move || {
        let ui = weak.unwrap();
        ui.set_zone_enabled(false);
        press_and_drag(&ui);
        let disabled = !ui.get_target_active();
        release(&ui);
        ui.set_zone_enabled(true);
        ui.set_types(["image/*".into()].as_slice().into());
        press_and_drag(&ui);
        slint::Timer::single_shot(Duration::from_millis(30), move || {
            let rejected = !ui.get_target_active();
            release(&ui);
            ui.set_types(Default::default());
            press_and_drag(&ui);
            slint::Timer::single_shot(Duration::from_millis(30), move || {
                let hovered = ui.get_pointer_dragging() && ui.get_target_active();
                let preview = ui.get_preview_image().size().width != 0;
                release(&ui);
                slint::Timer::single_shot(Duration::from_millis(30), move || {
                    let observed = events.borrow();
                    let expected = [
                        "finish:None",
                        "finish:None",
                        "enter",
                        "drop:true",
                        "exit",
                        "finish:Copy",
                    ];
                    let sequence = observed.as_slice() == expected;
                    println!("pointer-assertions rejected={rejected} accepted={hovered} bitmap={preview} sequence={sequence} events={observed:?}");
                    println!("pointer-disabled-assertions rejected={disabled} sequence={sequence}");
                    *saved.borrow_mut() = disabled && rejected && hovered && preview && sequence;
                    slint::quit_event_loop().expect("stop pointer trace");
                });
            });
        });
    });
    slint::run_event_loop()?;
    if *outcome.borrow() {
        Ok(())
    } else {
        Err("in-window pointer transfer verification failed".into())
    }
}
