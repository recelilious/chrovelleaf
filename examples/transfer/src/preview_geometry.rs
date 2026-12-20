use crate::{
    ChrovelleafTheme, DragPreviewGeometry, DragPreviewMultiline, DragPreviewStackFlow,
    PreviewMultilineCase,
};
use slint::{ComponentHandle, Model, ModelRc, Timer, VecModel};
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
    if mode == "--preview-multiline" {
        let window = DragPreviewMultiline::new()?;
        window.set_dark(theme == "dark");
        window.set_coarse(density == "coarse");
        window.set_rtl(direction == "rtl");
        window
            .global::<ChrovelleafTheme>()
            .set_font_family(font.into());
        let cases = include_str!("../ui/preview-multiline.txt")
            .lines()
            .map(|line| {
                let parts = line.split('|').collect::<Vec<_>>();
                let [_, slot, stack, count, word] = parts[..] else {
                    panic!("invalid multiline fixture row");
                };
                let text = vec![word; count.parse().expect("multiline repetition count")].join(" ");
                let (label, description) = if slot == "label" {
                    (text, String::new())
                } else {
                    ("ID".to_owned(), text)
                };
                PreviewMultilineCase {
                    label: label.into(),
                    description: description.into(),
                    stack: stack == "stack",
                }
            })
            .collect::<Vec<_>>();
        let heights = Rc::new(RefCell::new(vec![-1.; cases.len()]));
        let measured = heights.clone();
        window.set_cases(ModelRc::new(VecModel::from(cases)));
        window.on_measured(move |index, height| measured.borrow_mut()[index as usize] = height);
        let weak = window.as_weak();
        Timer::single_shot(Duration::from_millis(750), move || {
            weak.unwrap().invoke_request_metrics()
        });
        return run_window(window, output, move |_| {
            ModelRc::new(VecModel::from(heights.borrow().clone()))
        });
    }

    if mode == "--preview-stack-flow" {
        let window = DragPreviewStackFlow::new()?;
        window.set_dark(theme == "dark");
        window.set_coarse(density == "coarse");
        window.set_rtl(direction == "rtl");
        window
            .global::<ChrovelleafTheme>()
            .set_font_family(font.into());
        return run_window(window, output, DragPreviewStackFlow::invoke_allocations);
    }

    let window = DragPreviewGeometry::new()?;
    window.set_allocation_mode(mode == "--preview-allocation");
    window.set_dark(theme == "dark");
    window.set_coarse(density == "coarse");
    window.set_rtl(direction == "rtl");
    window
        .global::<ChrovelleafTheme>()
        .set_font_family(font.into());
    run_window(window, output, DragPreviewGeometry::invoke_allocations)
}

fn run_window<T: ComponentHandle + 'static>(
    window: T,
    output: PathBuf,
    allocations: impl FnOnce(&T) -> ModelRc<f32> + 'static,
) -> Result {
    window.show()?;
    let weak = window.as_weak();
    let result = Rc::new(RefCell::new(None::<Result>));
    let saved = result.clone();
    Timer::single_shot(Duration::from_millis(1250), move || {
        let window = weak.unwrap();
        *saved.borrow_mut() = Some(capture(window.window(), allocations(&window), output));
        slint::quit_event_loop().expect("close the preview geometry fixture");
    });
    slint::run_event_loop()?;
    let completed = result
        .borrow_mut()
        .take()
        .unwrap_or_else(|| Err("geometry capture did not run".into()));
    completed
}

fn capture(window: &slint::Window, allocations: ModelRc<f32>, output: PathBuf) -> Result {
    let pixels = window.take_snapshot()?;
    let mut file = io::BufWriter::new(std::fs::File::create(output)?);
    writeln!(
        file,
        "{} {} {}",
        pixels.width(),
        pixels.height(),
        window.scale_factor()
    )?;
    writeln!(file, "{:?}", allocations.iter().collect::<Vec<_>>())?;
    file.write_all(pixels.as_bytes())?;
    file.flush()?;
    Ok(())
}
