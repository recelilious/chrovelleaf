use slint::platform::{
    software_renderer::{MinimalSoftwareWindow, RepaintBufferType},
    Platform, WindowAdapter, WindowEvent,
};
use slint::{ComponentHandle, PhysicalSize};
use std::{error::Error, fs, path::PathBuf, rc::Rc, time::Duration};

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
const SCALES: [(&str, f32); 5] = [
    ("1", 1.0),
    ("1.25", 1.25),
    ("1.5", 1.5),
    ("2", 2.0),
    ("3", 3.0),
];
const THEMES: [(&str, bool); 2] = [("light", false), ("dark", true)];
const PLACEMENT_MODES: [(i32, &str); 2] = [(0, "shipped"), (3, "unsnapped")];

fn capture_frameless(output: PathBuf, scale_name: &str) -> Result<(), Box<dyn Error>> {
    let (name, scale) = SCALES
        .into_iter()
        .find(|(name, _)| *name == scale_name)
        .ok_or("expected scale 1, 1.25, 1.5, 2 or 3")?;
    fs::create_dir_all(&output)?;
    slint::BackendSelector::new()
        .backend_name("winit".into())
        .renderer_name("software".into())
        .select()?;
    let ui = DividerCaps::new()?;
    ui.set_frameless(true);
    let size = PhysicalSize::new((352.0 * scale) as u32, (200.0 * scale) as u32);
    let mut samples = PLACEMENT_MODES.into_iter().flat_map(|(drawing, mode)| {
        THEMES.into_iter().flat_map(move |(theme, dark)| {
            PLACEMENT_PROFILES
                .iter()
                .map(move |profile| (drawing, mode, theme, dark, profile))
        })
    });
    let apply =
        |ui: &DividerCaps, (drawing, _, _, dark, profile): (i32, &str, &str, bool, &Profile)| {
            ui.set_drawing(drawing);
            ui.global::<ChrovelleafTheme>().set_dark(dark);
            profile.apply(ui);
        };
    let active = samples.next().expect("placement samples");
    apply(&ui, active);
    ui.show()?;
    ui.window().set_size(size);
    let weak = ui.as_weak();
    let (sender, finished) = std::sync::mpsc::channel::<Result<(), String>>();
    let timer = slint::Timer::default();
    // Give the mapped window's event loop a redraw between successive states.
    // The protocol driver separately verifies a committed buffer and frame callback.
    let active = std::cell::Cell::new(active);
    let samples = std::cell::RefCell::new(samples);
    timer.start(slint::TimerMode::Repeated, Duration::from_millis(150), move || {
        let result = (|| -> Result<bool, Box<dyn Error>> {
            let ui = weak.upgrade().ok_or("window closed during placement capture")?;
            let window = ui.window();
            if window.scale_factor() != scale {
                return Err(format!("expected SLINT_SCALE_FACTOR={name}, got {}", window.scale_factor()).into());
            }
            let (_, mode, theme, _, profile) = active.get();
            let snapshot = window.take_snapshot()?;
            if (snapshot.width(), snapshot.height()) != (size.width, size.height) {
                return Err(format!("expected {size:?}, got {}x{}", snapshot.width(), snapshot.height()).into());
            }
            fs::write(output.join(format!("{name}-{theme}-{}-{mode}.rgba", profile.name)), snapshot.as_bytes())?;
            if let Some(next) = samples.borrow_mut().next() {
                active.set(next);
                apply(&ui, next);
                return Ok(false);
            }
            println!("fixture: divider-placement-frameless scale={scale} view={}x{} snapshots=20 font=DejaVu Sans", size.width, size.height);
            Ok(true)
        })();
        if !matches!(result, Ok(false)) {
            sender.send(result.map(|_| ()).map_err(|error| error.to_string())).expect("send placement result");
            slint::quit_event_loop().expect("quit the Divider placement probe");
        }
    });
    slint::run_event_loop()?;
    finished.try_recv()??;
    Ok(())
}

fn main() -> Result<(), Box<dyn Error>> {
    let mut args = std::env::args_os().skip(1);
    let first = args.next().ok_or(
        "pass an output directory, --placement DIRECTORY or --placement-frameless DIRECTORY SCALE",
    )?;
    if first == "--placement-frameless" {
        let output = args.next().ok_or("pass the placement output directory")?;
        let scale = args.next().ok_or("pass the forced Slint scale")?;
        if args.next().is_some() {
            return Err("unexpected frameless placement argument".into());
        }
        return capture_frameless(output.into(), scale.to_str().ok_or("invalid scale")?);
    }
    let (output, profiles, modes) = if first == "--placement" {
        (
            args.next().ok_or("pass the placement output directory")?,
            PLACEMENT_PROFILES,
            &PLACEMENT_MODES[..],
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
    slint::platform::set_platform(Box::new(Offscreen))?;
    let ui = DividerCaps::new()?;
    let window = ui.window();
    ui.show()?;
    let scales = SCALES.into_iter().chain([SCALES[0]]);
    for &(drawing, mode) in modes {
        ui.set_drawing(drawing);
        for (theme, dark) in THEMES {
            ui.global::<ChrovelleafTheme>().set_dark(dark);
            for &profile in profiles {
                profile.apply(&ui);
                for (pass, (name, scale)) in scales.clone().enumerate() {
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
                    if pass == SCALES.len() {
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
