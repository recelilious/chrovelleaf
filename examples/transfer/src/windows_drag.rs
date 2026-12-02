use crate::{pointer::preview_bitmap, FixtureFiles, TransferSystemSource};
use chrovelleaf::transfer::{
    windows_drag::{drag, DragData, DragImage},
    Operation,
};
use slint::ComponentHandle;
use std::{error::Error, path::PathBuf, rc::Rc, time::Duration};

pub fn run(fixtures: &FixtureFiles) -> Result<(), Box<dyn Error>> {
    let source = TransferSystemSource::new()?;
    let paths = Rc::new([fixtures.file.clone(), fixtures.directory.join("Second.txt")]);
    println!("native-source-fixtures:{}", fixtures.directory.display());
    let weak = source.as_weak();
    source.on_start_drag(move || {
        let weak = weak.clone();
        let paths = paths.clone();
        // The Shell pumps native events. Leave the Slint input callback before opening its loop.
        slint::Timer::single_shot(Duration::ZERO, move || {
            if let Some(source) = weak.upgrade() {
                let status = match start(&source, paths.as_slice()) {
                    Ok(Some(operation)) => format!("Dropped with {operation:?}"),
                    Ok(None) => "Canceled".into(),
                    Err(error) => format!("Drag failed: {error}"),
                };
                println!("native-source-result:{status}");
                source.set_status(status.into());
            }
        });
    });
    source.run()?;
    Ok(())
}

fn start(
    source: &TransferSystemSource,
    paths: &[PathBuf],
) -> Result<Option<Operation>, Box<dyn Error>> {
    let bitmap = preview_bitmap(source.window())?;
    let offset = (12.0 * source.window().scale_factor()).round() as u32;
    let image = DragImage {
        width: bitmap.width(),
        height: bitmap.height(),
        rgba: bitmap.as_bytes(),
        hotspot: (
            offset.min(bitmap.width() - 1),
            offset.min(bitmap.height() - 1),
        ),
    };
    let data = DragData {
        text: Some("Chrovelleaf native drag 文"),
        paths,
    };
    println!("native-source-start:{}x{}", image.width, image.height);
    Ok(drag(
        data,
        image,
        &[Operation::Copy, Operation::Move, Operation::Link],
    )?)
}
