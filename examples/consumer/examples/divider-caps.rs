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

#[derive(Clone, Copy)]
struct Profile {
    name: &'static str,
    offset: (f32, f32),
    ancestor: (f32, f32),
    length_delta: f32,
    short: bool,
}
impl Profile {
    const fn at(name: &'static str, x: f32, y: f32) -> Self {
        Self {
            name,
            offset: (x, y),
            ancestor: (0.0, 0.0),
            length_delta: 0.0,
            short: false,
        }
    }

    fn apply(self, ui: &DividerCaps) {
        ui.set_offset_x(self.offset.0);
        ui.set_offset_y(self.offset.1);
        ui.set_ancestor_x(self.ancestor.0);
        ui.set_ancestor_y(self.ancestor.1);
        ui.set_length_delta(self.length_delta);
        ui.set_short(self.short);
    }
}
const ALIGNED: Profile = Profile::at("aligned", 0.0, 0.0);
const SHORT: Profile = Profile {
    short: true,
    ..Profile::at("short", 0.5, 0.5)
};
const CAP_PROFILES: &[Profile] = &[ALIGNED, Profile::at("shifted", 0.5, 0.5), SHORT];
const PLACEMENT_PROFILES: &[Profile] = &[
    ALIGNED,
    Profile::at("shift-x", 0.5, 0.0),
    Profile::at("shift-y", 0.0, 0.5),
    Profile {
        ancestor: (0.125, 0.375),
        length_delta: 0.375,
        ..Profile::at("nested", 0.25, 0.25)
    },
    SHORT,
];

fn main() -> Result<(), Box<dyn Error>> {
    let mut args = std::env::args_os().skip(1);
    let first = args
        .next()
        .ok_or("pass an output directory or --placement DIRECTORY")?;
    let (output, profiles, modes) = if first == "--placement" {
        (
            args.next().ok_or("pass the placement output directory")?,
            PLACEMENT_PROFILES,
            &[(0, "shipped"), (3, "unsnapped")][..],
        )
    } else {
        (
            first,
            CAP_PROFILES,
            &[(3, "stock"), (1, "filled-path"), (2, "round-stroke")][..],
        )
    };
    let output = PathBuf::from(output);
    fs::create_dir_all(&output)?;
    // The offscreen sweep supplies scale events, even after a winit run at a fixed scale.
    std::env::remove_var("SLINT_SCALE_FACTOR");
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
    for &(drawing, mode) in modes {
        ui.set_drawing(drawing);
        for (theme, dark) in [("light", false), ("dark", true)] {
            ui.global::<ChrovelleafTheme>().set_dark(dark);
            for &profile in profiles {
                profile.apply(&ui);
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
                    let file = output.join(format!("{name}-{theme}-{}-{mode}.rgba", profile.name));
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
