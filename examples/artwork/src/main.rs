use slint::platform::software_renderer::{MinimalSoftwareWindow, RepaintBufferType};
use slint::platform::{Platform, WindowAdapter, WindowEvent};
use slint::{Color, ComponentHandle, LogicalSize, PhysicalSize, VecModel};
use std::error::Error;
use std::fs;
use std::io::{Error as IoError, ErrorKind, Write};
use std::path::Path;
use std::rc::Rc;
use std::time::Duration;

slint::include_modules!();

struct Offscreen(Rc<MinimalSoftwareWindow>);

impl Platform for Offscreen {
    fn create_window_adapter(&self) -> Result<Rc<dyn WindowAdapter>, slint::PlatformError> {
        Ok(self.0.clone())
    }
}

fn invalid(message: &str) -> IoError {
    IoError::new(ErrorKind::InvalidData, message)
}

fn color(hex: &str) -> Result<Color, Box<dyn Error>> {
    if hex.len() != 8 {
        return Err(invalid("expected RRGGBBAA color").into());
    }
    let [red, green, blue, alpha] = u32::from_str_radix(hex, 16)?.to_be_bytes();
    Ok(Color::from_argb_u8(alpha, red, green, blue))
}

fn swatch(line: &str) -> Result<Swatch, Box<dyn Error>> {
    let columns = line.split_ascii_whitespace().collect::<Vec<_>>();
    let [kind, size, tier, foreground, extent, left, top] = columns.as_slice() else {
        return Err(invalid("expected kind, size, tier, foreground, extent, left, top").into());
    };
    Ok(Swatch {
        kind: match *kind {
            "search" => SpectrumGlyphKind::Search,
            "alert-triangle" => SpectrumGlyphKind::AlertTriangle,
            "checkmark" => SpectrumGlyphKind::Checkmark,
            "dash" => SpectrumGlyphKind::Dash,
            "cross" => SpectrumGlyphKind::Cross,
            "asterisk" => SpectrumGlyphKind::Asterisk,
            _ => return Err(invalid("unknown glyph kind").into()),
        },
        size: match *size {
            "s" => ControlSize::S,
            "m" => ControlSize::M,
            "l" => ControlSize::L,
            "xl" => ControlSize::Xl,
            _ => return Err(invalid("unknown control size").into()),
        },
        glyph_size: match *tier {
            "control" => SpectrumGlyphSize::Control,
            "xs" => SpectrumGlyphSize::Xs,
            "s" => SpectrumGlyphSize::S,
            "m" => SpectrumGlyphSize::M,
            "l" => SpectrumGlyphSize::L,
            "xl" => SpectrumGlyphSize::Xl,
            "xxl" => SpectrumGlyphSize::Xxl,
            "xxxl" => SpectrumGlyphSize::Xxxl,
            "xxxxl" => SpectrumGlyphSize::Xxxxl,
            _ => return Err(invalid("unknown glyph tier").into()),
        },
        foreground: color(foreground)?,
        extent: extent.parse()?,
        left: left.parse()?,
        top: top.parse()?,
        caption: Default::default(),
    })
}

fn snapshot(ui: &ArtworkWindow, path: &Path) -> Result<(), Box<dyn Error>> {
    let pixels = ui.window().take_snapshot()?;
    let mut file = fs::File::create(path)?;
    writeln!(file, "{} {}", pixels.width(), pixels.height())?;
    file.write_all(pixels.as_bytes())?;
    Ok(())
}

fn capture(input: &Path, output: &Path, native_window: bool) -> Result<(), Box<dyn Error>> {
    let text = fs::read_to_string(input)?;
    let mut lines = text.lines();
    let header = lines
        .next()
        .ok_or_else(|| invalid("missing artwork matrix header"))?;
    let columns = header.split_ascii_whitespace().collect::<Vec<_>>();
    let [width, height, backdrop] = columns.as_slice() else {
        return Err(invalid("expected width, height, and backdrop").into());
    };
    let width: u32 = width.parse()?;
    let height: u32 = height.parse()?;
    let swatches = lines.map(swatch).collect::<Result<Vec<_>, _>>()?;

    if !native_window {
        let adapter = MinimalSoftwareWindow::new(RepaintBufferType::NewBuffer);
        slint::platform::set_platform(Box::new(Offscreen(adapter)))?;
    }
    let ui = ArtworkWindow::new()?;
    ui.set_backdrop(color(backdrop)?);
    ui.set_swatches(Rc::new(VecModel::from(swatches)).into());

    if native_window {
        ui.window()
            .set_size(LogicalSize::new(width as f32, height as f32));
        let ui_ref = ui.as_weak();
        let path = output.to_owned();
        slint::Timer::single_shot(Duration::from_millis(300), move || {
            let ui = ui_ref.unwrap();
            snapshot(&ui, &path).expect("capture the native window");
            println!(
                "fixture: artwork snapshot at scale {}",
                ui.window().scale_factor()
            );
            slint::quit_event_loop().expect("quit the artwork event loop");
        });
        ui.run()?;
    } else {
        ui.window()
            .dispatch_event(WindowEvent::ScaleFactorChanged { scale_factor: 2.0 });
        ui.window()
            .set_size(PhysicalSize::new(width * 2, height * 2));
        snapshot(&ui, output)?;
    }
    Ok(())
}

fn show_example() -> Result<(), Box<dyn Error>> {
    let ui = ArtworkWindow::new()?;
    let kinds = [
        (SpectrumGlyphKind::Search, "Search"),
        (SpectrumGlyphKind::AlertTriangle, "Alert"),
        (SpectrumGlyphKind::Checkmark, "Checkmark"),
        (SpectrumGlyphKind::Dash, "Dash"),
        (SpectrumGlyphKind::Cross, "Cross"),
        (SpectrumGlyphKind::Asterisk, "Asterisk"),
    ];
    let sizes = [
        (ControlSize::S, "S"),
        (ControlSize::M, "M"),
        (ControlSize::L, "L"),
        (ControlSize::Xl, "XL"),
    ];
    let mut swatches = Vec::new();
    for (row, (kind, name)) in kinds.into_iter().enumerate() {
        for (column, (size, tier)) in sizes.into_iter().enumerate() {
            swatches.push(Swatch {
                kind,
                size,
                foreground: if kind == SpectrumGlyphKind::AlertTriangle {
                    color("d73220ff")?
                } else {
                    color("222222ff")?
                },
                left: 12.0 + 114.0 * column as f32,
                top: 12.0 + 36.0 * row as f32,
                caption: format!("{name} {tier}").into(),
                ..Default::default()
            });
        }
    }
    ui.set_swatches(Rc::new(VecModel::from(swatches)).into());
    ui.window().set_size(LogicalSize::new(468.0, 228.0));
    ui.run()?;
    Ok(())
}

fn main() -> Result<(), Box<dyn Error>> {
    let args = std::env::args_os().skip(1).collect::<Vec<_>>();
    match args.as_slice() {
        [] => show_example(),
        [mode, input, output] if mode == "--capture" || mode == "--winit-snapshot" => capture(
            Path::new(input),
            Path::new(output),
            mode == "--winit-snapshot",
        ),
        _ => Err(
            invalid("usage: chrovelleaf-artwork [--capture|--winit-snapshot INPUT OUTPUT]").into(),
        ),
    }
}
