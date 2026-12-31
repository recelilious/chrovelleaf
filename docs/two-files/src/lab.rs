mod choices;
mod updates;

use std::path::{Path, PathBuf};

include!(concat!(env!("OUT_DIR"), "/lab.rs"));

type Result<T> = std::result::Result<T, Box<dyn std::error::Error>>;

fn snapshot(window: &slint::Window, directory: &Path, name: &str) -> Result<()> {
    let frame = window.take_snapshot()?;
    if (frame.width(), frame.height()) != (880, 600) {
        return Err("verification requires an 880 by 600 window at scale 1".into());
    }
    let file = std::fs::File::create_new(directory.join(name))?;
    let mut encoder = png::Encoder::new(file, frame.width(), frame.height());
    encoder.set_color(png::ColorType::Rgba);
    encoder.set_depth(png::BitDepth::Eight);
    encoder.write_header()?.write_image_data(frame.as_bytes())?;
    Ok(())
}

fn main() -> Result<()> {
    const USAGE: &str = "Usage: editor-lab <updates|choices> [--verify NEW_DIRECTORY]";
    let args: Vec<_> = std::env::args_os().skip(1).collect();
    let run = match args.first().and_then(|arg| arg.to_str()) {
        Some("updates") => updates::run,
        Some("choices") => choices::run,
        _ => return Err(USAGE.into()),
    };
    let destination = match args.as_slice() {
        [_] => None,
        [_, flag, path] if flag == "--verify" => {
            let directory = PathBuf::from(path);
            std::fs::create_dir(&directory)?;
            std::env::set_var("SLINT_SCALE_FACTOR", "1");
            Some(directory)
        }
        _ => return Err(USAGE.into()),
    };
    slint::BackendSelector::new()
        .backend_name("winit".into())
        .renderer_name("software".into())
        .select()?;
    run(destination)
}
