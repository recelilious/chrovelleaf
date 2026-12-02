use slint::platform::{
    software_renderer::{MinimalSoftwareWindow, RepaintBufferType},
    Platform, WindowAdapter, WindowEvent,
};
use slint::{ComponentHandle, PhysicalSize};
use std::{error::Error, fs, path::PathBuf, rc::Rc};

include!(concat!(env!("OUT_DIR"), "/divider-caps.rs"));

struct Offscreen;

impl Platform for Offscreen {
    fn create_window_adapter(&self) -> Result<Rc<dyn WindowAdapter>, slint::PlatformError> {
        Ok(MinimalSoftwareWindow::new(RepaintBufferType::NewBuffer))
    }
}

fn main() -> Result<(), Box<dyn Error>> {
    let output = PathBuf::from(
        std::env::args_os()
            .nth(1)
            .ok_or("pass the native output directory")?,
    );
    fs::create_dir_all(&output)?;
    slint::platform::set_platform(Box::new(Offscreen))?;
    let ui = DividerCaps::new()?;
    let window = ui.window();
    ui.show()?;
    let scales = [
        ("1", 1.0),
        ("1.25", 1.25),
        ("1.5", 1.5),
        ("2", 2.0),
        ("3", 3.0),
        ("1", 1.0),
    ];
    for (drawing, mode) in ["stock", "filled-path", "round-stroke"]
        .into_iter()
        .enumerate()
    {
        ui.set_drawing(drawing as i32);
        for (theme, dark) in [("light", false), ("dark", true)] {
            ui.global::<ChrovelleafTheme>().set_dark(dark);
            for (geometry, offset, short) in [
                ("aligned", 0.0, false),
                ("shifted", 0.5, false),
                ("short", 0.5, true),
            ] {
                ui.set_offset(offset);
                ui.set_short(short);
                for (pass, (name, scale)) in scales.into_iter().enumerate() {
                    window.dispatch_event(WindowEvent::ScaleFactorChanged {
                        scale_factor: scale,
                    });
                    assert_eq!(window.scale_factor(), scale);
                    let size = PhysicalSize::new((352.0 * scale) as u32, (200.0 * scale) as u32);
                    window.set_size(size);
                    let snapshot = window.take_snapshot()?;
                    assert_eq!(
                        (snapshot.width(), snapshot.height()),
                        (size.width, size.height)
                    );
                    let file = output.join(format!("{name}-{theme}-{geometry}-{mode}.rgba"));
                    if pass == scales.len() - 1 {
                        assert_eq!(
                            snapshot.as_bytes(),
                            fs::read(file)?,
                            "stale pixels after scale round trip"
                        );
                    } else {
                        fs::write(file, snapshot.as_bytes())?;
                    }
                }
            }
        }
    }
    Ok(())
}
