use crate::{ChrovelleafTheme, DragPreviewGeometry};
use slint::{ComponentHandle, Model, Timer};
use std::cell::RefCell;
use std::error::Error;
use std::ffi::OsStr;
use std::io::{self, Write};
use std::path::PathBuf;
use std::rc::Rc;
use std::time::Duration;

type Result = std::result::Result<(), Box<dyn Error>>;

pub fn run(configuration: &str, font: &str, output: PathBuf, mode: &OsStr) -> Result {
    let [theme @ ("light" | "dark"), density @ ("fine" | "coarse"), direction @ ("ltr" | "rtl")] =
        configuration.split('-').collect::<Vec<_>>()[..]
    else {
        return Err("use light|dark-fine|coarse-ltr|rtl".into());
    };
    let window = DragPreviewGeometry::new()?;
    window.set_allocation_mode(mode == "--preview-allocation");
    window.set_stack_flow_mode(mode == "--preview-stack-flow");
    window.set_dark(theme == "dark");
    window.set_coarse(density == "coarse");
    window.set_rtl(direction == "rtl");
    window
        .global::<ChrovelleafTheme>()
        .set_font_family(font.into());
    window.show()?;
    let weak = window.as_weak();
    let result = Rc::new(RefCell::new(None::<Result>));
    let saved = result.clone();
    Timer::single_shot(Duration::from_millis(1250), move || {
        *saved.borrow_mut() = Some(capture(&weak.unwrap(), output));
        slint::quit_event_loop().expect("close the preview geometry fixture");
    });
    slint::run_event_loop()?;
    let completed = result
        .borrow_mut()
        .take()
        .unwrap_or_else(|| Err("geometry capture did not run".into()));
    completed
}

fn capture(window: &DragPreviewGeometry, output: PathBuf) -> Result {
    let pixels = window.window().take_snapshot()?;
    let mut file = io::BufWriter::new(std::fs::File::create(output)?);
    writeln!(
        file,
        "{} {} {}",
        pixels.width(),
        pixels.height(),
        window.window().scale_factor()
    )?;
    writeln!(
        file,
        "{:?}",
        window.invoke_allocations().iter().collect::<Vec<_>>()
    )?;
    file.write_all(pixels.as_bytes())?;
    file.flush()?;
    Ok(())
}
