use i_slint_backend_testing::{AccessibleRole, ElementHandle};
use slint::platform::{
    software_renderer::{MinimalSoftwareWindow, RepaintBufferType},
    update_timers_and_animations, Platform, WindowAdapter, WindowEvent,
};
use slint::{Color, ComponentHandle, Image, LogicalPosition, Rgba8Pixel, SharedPixelBuffer};
use std::{cell::Cell, error::Error, fs, path::Path, rc::Rc, time::Duration};

include!(concat!(env!("OUT_DIR"), "/incomplete-system-palette.rs"));

#[path = "incomplete-system-palette/window.rs"]
mod window;

const BACKDROP: [u8; 4] = [97, 115, 152, 255];
const DIVIDERS: [(usize, usize); 8] = [
    (256, 25),
    (256, 41),
    (256, 57),
    (256, 73),
    (225, 104),
    (241, 104),
    (257, 104),
    (273, 104),
];

struct Offscreen(Rc<Cell<Duration>>);

impl Platform for Offscreen {
    fn create_window_adapter(&self) -> Result<Rc<dyn WindowAdapter>, slint::PlatformError> {
        Ok(MinimalSoftwareWindow::new(RepaintBufferType::NewBuffer))
    }

    fn duration_since_start(&self) -> Duration {
        self.0.get()
    }
}

struct Frame(SharedPixelBuffer<Rgba8Pixel>);

impl Frame {
    fn capture(ui: &PaletteProbe) -> Self {
        update_timers_and_animations();
        Self::read(ui)
    }

    fn read(ui: &PaletteProbe) -> Self {
        let image = ui.window().take_snapshot().expect("render fixture frame");
        assert_eq!((image.width(), image.height()), (336, 144));
        Self(image)
    }

    fn pixel(&self, x: usize, y: usize) -> [u8; 4] {
        let offset = (y * self.0.width() as usize + x) * 4;
        self.0.as_bytes()[offset..offset + 4].try_into().unwrap()
    }

    fn face(&self) -> [u8; 4] {
        self.pixel(88, 28)
    }
    fn border(&self) -> [u8; 4] {
        self.pixel(104, 24)
    }
    fn ring(&self) -> [u8; 4] {
        self.pixel(104, 20)
    }

    fn has_content(&self) -> bool {
        let face = self.face();
        (32..48).any(|y| (50..158).any(|x| self.pixel(x, y) != face))
    }

    fn button(&self) -> Vec<u8> {
        let stride = self.0.width() as usize * 4;
        (18..62)
            .flat_map(|y| &self.0.as_bytes()[y * stride + 26 * 4..y * stride + 182 * 4])
            .copied()
            .collect()
    }

    fn divider_pixels(&self) -> [[u8; 4]; 8] {
        DIVIDERS.map(|(x, y)| self.pixel(x, y))
    }

    fn save(&self, output: Option<&Path>, name: &str) -> Result<(), Box<dyn Error>> {
        if let Some(output) = output {
            fs::write(output.join(format!("{name}.rgba")), self.0.as_bytes())?;
        }
        Ok(())
    }
}

#[derive(Default)]
struct Checks {
    count: usize,
    failures: Vec<String>,
}

impl Checks {
    fn check(&mut self, label: &str, condition: bool) {
        self.count += 1;
        if !condition {
            eprintln!("FAIL {label}");
            self.failures.push(label.to_owned());
        }
    }
}

fn rgba(rgb: u32) -> Color {
    Color::from_argb_encoded(0xff00_0000 | rgb)
}

fn pixels(color: Color) -> [u8; 4] {
    [color.red(), color.green(), color.blue(), color.alpha()]
}

fn palette() -> ChrovelleafSystemColors {
    ChrovelleafSystemColors {
        button_face: rgba(0xffe6aa),
        button_text: rgba(0x1c2548),
        button_border: rgba(0x6b33ac),
        highlight: rgba(0x164a3b),
        highlight_text: rgba(0xfaeeee),
        gray_text: rgba(0x715551),
        canvas: rgba(0x132039),
        ..Default::default()
    }
}

fn apply(ui: &PaletteProbe, dark: bool, colors: Option<ChrovelleafSystemColors>) {
    let mode = if colors.is_some() {
        SystemForcedColorMode::Active
    } else {
        SystemForcedColorMode::Inactive
    };
    ui.global::<ChrovelleafTheme>()
        .set_system_preferences(ChrovelleafSystemPreferences {
            color_scheme: if dark {
                SystemColorScheme::Dark
            } else {
                SystemColorScheme::Light
            },
            forced_color_mode: mode,
            colors: colors.unwrap_or_default(),
            ..Default::default()
        });
}

fn local_palette(system: &ChrovelleafSystemColors) -> ButtonForcedColors {
    ButtonForcedColors {
        button_face: system.button_face,
        button_text: system.button_text,
        button_border: system.button_border,
        highlight: system.highlight,
        highlight_text: system.highlight_text,
        gray_text: system.gray_text,
        background: system.canvas,
    }
}

fn show(ui: &PaletteProbe) -> Result<(), slint::PlatformError> {
    ui.global::<ChrovelleafTheme>().set_reduced_motion(true);
    ui.global::<ChrovelleafTheme>()
        .set_font_family("Arial".into());
    ui.show()?;
    ui.window().set_size(slint::PhysicalSize::new(336, 144));
    ui.window()
        .dispatch_event(WindowEvent::WindowActiveChanged(true));
    Ok(())
}

fn test_dividers(
    checks: &mut Checks,
    dark: bool,
    output: Option<&Path>,
) -> Result<(), Box<dyn Error>> {
    let ui = PaletteProbe::new()?;
    show(&ui)?;
    let scheme = if dark {
        "divider-dark"
    } else {
        "divider-light"
    };
    apply(&ui, dark, None);
    let ordinary = Frame::capture(&ui);
    let ordinary_pixels = ordinary.divider_pixels();
    checks.check(
        scheme,
        ordinary_pixels.iter().all(|pixel| *pixel != BACKDROP),
    );
    ordinary.save(output, &format!("{scheme}-ordinary"))?;

    // Exercise the host's simple boolean setter with an otherwise empty or inactive snapshot.
    let theme = ui.global::<ChrovelleafTheme>();
    theme.set_forced_colors(true);
    let empty = Frame::capture(&ui);
    checks.check(
        &format!("{scheme}: empty palette falls back"),
        empty.divider_pixels() == ordinary_pixels,
    );
    empty.save(output, &format!("{scheme}-empty"))?;

    let system = palette();
    let forced = [pixels(system.button_border); 8];
    apply(&ui, dark, Some(system.clone()));
    checks.check(
        &format!("{scheme}: complete palette"),
        Frame::capture(&ui).divider_pixels() == forced,
    );
    apply(
        &ui,
        dark,
        Some(ChrovelleafSystemColors {
            button_border: Color::default(),
            ..system.clone()
        }),
    );
    checks.check(
        &format!("{scheme}: missing border falls back"),
        Frame::capture(&ui).divider_pixels() == ordinary_pixels,
    );
    apply(
        &ui,
        dark,
        Some(ChrovelleafSystemColors {
            button_border: rgba(0x6b33ac).with_alpha(0.5),
            ..Default::default()
        }),
    );
    let translucent = Frame::capture(&ui).divider_pixels();
    checks.check(
        &format!("{scheme}: nonzero alpha is available"),
        translucent
            .iter()
            .all(|pixel| *pixel == translucent[0] && *pixel != BACKDROP && *pixel != forced[0]),
    );
    apply(
        &ui,
        dark,
        Some(ChrovelleafSystemColors {
            canvas: Color::default(),
            ..system
        }),
    );
    checks.check(
        &format!("{scheme}: unrelated missing canvas and live restoration"),
        Frame::capture(&ui).divider_pixels() == forced,
    );
    let manual_border = rgba(0xc23e48);
    theme.set_button_border(manual_border);
    apply(&ui, dark, Some(Default::default()));
    checks.check(
        &format!("{scheme}: explicit border wins over an empty snapshot"),
        Frame::capture(&ui).divider_pixels() == [pixels(manual_border); 8],
    );
    theme.set_forced_colors(false);
    checks.check(
        &format!("{scheme}: forced mode clears"),
        Frame::capture(&ui).divider_pixels() == ordinary_pixels,
    );
    Ok(())
}

struct Subject {
    name: &'static str,
    outline: bool,
    link: bool,
    overlay: StaticColor,
}

const SUBJECTS: [Subject; 4] = [
    Subject {
        name: "button-fill",
        outline: false,
        link: false,
        overlay: StaticColor::None,
    },
    Subject {
        name: "button-outline",
        outline: true,
        link: false,
        overlay: StaticColor::None,
    },
    Subject {
        name: "link-button",
        outline: false,
        link: true,
        overlay: StaticColor::None,
    },
    Subject {
        name: "static-outline",
        outline: true,
        link: false,
        overlay: StaticColor::Auto,
    },
];

fn test_button(
    checks: &mut Checks,
    subject: &Subject,
    dark: bool,
    clock: &Cell<Duration>,
    output: Option<&Path>,
) -> Result<(), Box<dyn Error>> {
    let ui = PaletteProbe::new()?;
    ui.set_outline(subject.outline);
    ui.set_link(subject.link);
    ui.set_static_color(subject.overlay);
    ui.set_caption("Readable".into());
    show(&ui)?;
    let name = format!("{}-{}", subject.name, if dark { "dark" } else { "light" });
    let mut check = |label: &str, result| checks.check(&format!("{name}: {label}"), result);
    let system = palette();
    let else_face = if subject.outline {
        system.button_face
    } else {
        system.button_text
    };
    ui.window().dispatch_event(WindowEvent::PointerExited);
    apply(&ui, dark, None);
    let ordinary = Frame::capture(&ui);
    check("ordinary content control", ordinary.has_content());
    ordinary.save(output, &format!("{name}-ordinary"))?;
    apply(&ui, dark, Some(Default::default()));
    let empty = Frame::capture(&ui);
    check(
        "idle empty palette falls back",
        empty.button() == ordinary.button(),
    );
    check("idle empty palette keeps content", empty.has_content());
    empty.save(output, &format!("{name}-empty"))?;

    apply(&ui, dark, Some(system.clone()));
    let complete = Frame::capture(&ui);
    check(
        "complete palette paints surface and content",
        complete.face() == pixels(else_face) && complete.has_content(),
    );
    if subject.outline {
        check(
            "complete palette paints border",
            complete.border() == pixels(system.button_border),
        );
    }
    apply(
        &ui,
        dark,
        Some(ChrovelleafSystemColors {
            canvas: Color::default(),
            ..system.clone()
        }),
    );
    check(
        "unrelated missing canvas preserves idle paint",
        Frame::capture(&ui).button() == complete.button(),
    );

    let mut missing_face = system.clone();
    let mut missing_content = system.clone();
    if subject.outline {
        missing_face.button_face = Color::default();
        missing_content.button_text = Color::default();
    } else {
        missing_face.button_text = Color::default();
        missing_content.button_face = Color::default();
    }
    apply(&ui, dark, Some(missing_face));
    check(
        "missing surface uses ordinary paint",
        Frame::capture(&ui).face() == ordinary.face(),
    );
    apply(&ui, dark, Some(missing_content.clone()));
    check(
        "missing foreground keeps label visible",
        Frame::capture(&ui).has_content(),
    );
    let mut glyph = SharedPixelBuffer::<Rgba8Pixel>::new(8, 8);
    const SOURCE_GLYPH: [u8; 4] = [255, 0, 220, 255];
    for pixel in glyph.make_mut_bytes().chunks_exact_mut(4) {
        pixel.copy_from_slice(&SOURCE_GLYPH);
    }
    ui.set_caption("".into());
    ui.set_glyph(Image::from_rgba8(glyph));
    let icon = Frame::capture(&ui);
    check(
        "missing foreground keeps a tinted icon visible",
        icon.has_content() && icon.pixel(104, 40) != SOURCE_GLYPH,
    );
    ui.set_caption("Readable".into());
    ui.set_glyph(Default::default());
    if subject.outline {
        apply(
            &ui,
            dark,
            Some(ChrovelleafSystemColors {
                button_border: Color::default(),
                ..system.clone()
            }),
        );
        check(
            "missing outline border uses ordinary paint",
            Frame::capture(&ui).border() == ordinary.border(),
        );
    }

    apply(&ui, dark, None);
    ui.window().dispatch_event(WindowEvent::PointerMoved {
        position: LogicalPosition::new(76.0, 42.0),
    });
    let hover = Frame::capture(&ui);
    check("hover input is routed", ui.get_hovered());
    apply(&ui, dark, Some(system.clone()));
    let forced_hover = Frame::capture(&ui);
    let hover_ink = |frame: &Frame| {
        if subject.outline {
            frame.border()
        } else {
            frame.face()
        }
    };
    check(
        "complete hover uses Highlight",
        hover_ink(&forced_hover) == pixels(system.highlight) && forced_hover.has_content(),
    );
    apply(
        &ui,
        dark,
        Some(ChrovelleafSystemColors {
            highlight: Color::default(),
            ..system.clone()
        }),
    );
    check(
        "missing Highlight uses ordinary hover",
        hover_ink(&Frame::capture(&ui)) == hover_ink(&hover),
    );
    ui.window().dispatch_event(WindowEvent::PointerExited);

    ui.set_enabled(false);
    apply(&ui, dark, None);
    let disabled = Frame::capture(&ui);
    apply(&ui, dark, Some(system.clone()));
    let forced_disabled = Frame::capture(&ui);
    check(
        "complete disabled uses GrayText",
        hover_ink(&forced_disabled) == pixels(system.gray_text) && forced_disabled.has_content(),
    );
    apply(
        &ui,
        dark,
        Some(ChrovelleafSystemColors {
            gray_text: Color::default(),
            ..system.clone()
        }),
    );
    let missing_gray = Frame::capture(&ui);
    check(
        "missing GrayText uses ordinary disabled paint",
        hover_ink(&missing_gray) == hover_ink(&disabled) && missing_gray.has_content(),
    );
    if !subject.outline {
        apply(
            &ui,
            dark,
            Some(ChrovelleafSystemColors {
                highlight_text: Color::default(),
                ..system.clone()
            }),
        );
        check(
            "missing disabled foreground keeps content",
            Frame::capture(&ui).has_content(),
        );
    }
    ui.set_enabled(true);
    apply(&ui, dark, None);
    ui.invoke_focus_subject();
    let focused = Frame::capture(&ui);
    check(
        "keyboard focus control",
        ui.get_focus_visible() && focused.ring() != BACKDROP,
    );
    apply(
        &ui,
        dark,
        Some(ChrovelleafSystemColors {
            highlight: Color::default(),
            ..system.clone()
        }),
    );
    let missing_ring = Frame::capture(&ui);
    check(
        "missing Highlight preserves focus ring and forced face",
        missing_ring.ring() == focused.ring() && missing_ring.face() == pixels(else_face),
    );
    missing_ring.save(output, &format!("{name}-missing-highlight"))?;
    apply(&ui, dark, Some(system.clone()));
    check(
        "restoring Highlight repaints without losing focus",
        Frame::capture(&ui).ring() == pixels(system.highlight) && ui.get_focus_visible(),
    );

    apply(&ui, dark, Some(Default::default()));
    ui.set_local_palette(local_palette(&system));
    ui.set_use_local_palette(true);
    check(
        "explicit complete local palette wins",
        Frame::capture(&ui).face() == pixels(else_face),
    );
    ui.set_local_palette(local_palette(&missing_content));
    check(
        "explicit incomplete local palette keeps content",
        Frame::capture(&ui).has_content(),
    );
    ui.set_use_local_palette(false);
    check(
        "clearing local override restores missing global fallback",
        Frame::capture(&ui).button() == focused.button(),
    );
    apply(&ui, dark, None);
    ui.set_standalone(true);
    let standalone = Frame::capture(&ui);
    check(
        "standalone forced palette still works",
        standalone.face() == pixels(rgba(if subject.outline { 0xffffff } else { 0 }))
            && standalone.has_content(),
    );
    ui.set_standalone(false);
    check(
        "clearing standalone mode restores ordinary",
        Frame::capture(&ui).button() == focused.button(),
    );

    let advance = |ms| clock.set(clock.get() + Duration::from_millis(ms));
    let revealed = || {
        ElementHandle::find_by_accessible_label(&ui, "pending")
            .any(|node| node.accessible_role() == Some(AccessibleRole::ProgressIndicator))
    };
    apply(&ui, dark, Some(Default::default()));
    ui.set_pending(true);
    check(
        "pending entry keeps content",
        Frame::capture(&ui).has_content() && !revealed(),
    );
    advance(500);
    check(
        "pending at 500 ms keeps content",
        Frame::capture(&ui).has_content() && !revealed(),
    );
    apply(&ui, dark, Some(system.clone()));
    advance(499);
    check(
        "pending at 999 ms keeps content and focus",
        Frame::capture(&ui).has_content() && !revealed() && ui.get_focus_visible(),
    );
    advance(1);
    Frame::capture(&ui);
    check(
        "changing the palette did not restart the pending timer",
        revealed(),
    );
    for palette_without_role in [
        ChrovelleafSystemColors {
            canvas: Color::default(),
            ..system.clone()
        },
        ChrovelleafSystemColors {
            gray_text: Color::default(),
            ..system.clone()
        },
    ] {
        apply(&ui, dark, Some(palette_without_role));
        let pending_fallback = Frame::capture(&ui);
        check(
            "missing pending role preserves the ordinary face, arc and focus ring",
            revealed()
                && pending_fallback.face() == disabled.face()
                && pending_fallback.has_content()
                && pending_fallback.ring() == focused.ring(),
        );
    }
    apply(
        &ui,
        dark,
        Some(ChrovelleafSystemColors {
            highlight_text: Color::default(),
            ..system.clone()
        }),
    );
    let pending_system = Frame::capture(&ui);
    check(
        "restored pending roles use the system face and arc with label ink unavailable",
        revealed()
            && pending_system.has_content()
            && pending_system.face()
                == pixels(if subject.outline {
                    system.button_face
                } else {
                    system.gray_text
                })
            && pending_system.ring() == pixels(system.highlight),
    );
    apply(&ui, dark, Some(system.clone()));
    ui.set_pending(false);
    check(
        "cancellation restores label, focus, and actions",
        Frame::capture(&ui).has_content() && !revealed() && ui.get_focus_visible(),
    );
    apply(&ui, dark, Some(Default::default()));
    ui.set_pending(true);
    Frame::capture(&ui);
    advance(600);
    Frame::capture(&ui);
    ui.set_pending(false);
    advance(400);
    check(
        "early cancellation retains content with no late reveal",
        Frame::capture(&ui).has_content() && !revealed(),
    );
    check(
        "no paint mutation dispatches activation or navigation",
        ui.get_activations() == 0 && ui.get_navigations() == 0,
    );

    apply(&ui, dark, Some(system.clone()));
    Frame::capture(&ui);
    ui.global::<ChrovelleafTheme>().set_reduced_motion(false);
    for (label, colors) in [
        (
            "dropping available roles",
            ChrovelleafSystemColors::default(),
        ),
        ("restoring available roles", system),
    ] {
        apply(&ui, dark, Some(colors));
        for (elapsed, delta) in [(0, 0), (37, 37), (75, 38), (150, 75)] {
            advance(delta);
            let frame = Frame::capture(&ui);
            check(
                &format!("{label} at {elapsed} ms keeps content and keyboard focus"),
                frame.has_content() && frame.ring() != BACKDROP && ui.get_focus_visible(),
            );
        }
    }
    ui.global::<ChrovelleafTheme>().set_reduced_motion(true);
    apply(&ui, dark, None);
    ui.global::<ChrovelleafTheme>().set_forced_colors(true);
    check(
        "host boolean without a snapshot falls back",
        Frame::capture(&ui).button() == focused.button(),
    );
    Ok(())
}

fn window_baseline(output: &Path) -> Result<(), Box<dyn Error>> {
    let ui = PaletteProbe::new()?;
    ui.set_caption("Readable".into());
    show(&ui)?;
    let weak = ui.as_weak();
    let output = output.to_owned();
    let (send, receive) = std::sync::mpsc::channel();
    // Leave one full renderer reporting interval for the native protocol probe.
    slint::Timer::single_shot(Duration::from_millis(1500), move || {
        let result = (|| -> Result<(), Box<dyn Error>> {
            let ui = weak.unwrap();
            for dark in [false, true] {
                apply(&ui, dark, None);
                let ordinary = Frame::read(&ui);
                apply(&ui, dark, Some(Default::default()));
                let empty = Frame::read(&ui);
                assert!(
                    ordinary.has_content()
                        && ordinary
                            .divider_pixels()
                            .iter()
                            .all(|pixel| *pixel != BACKDROP)
                );
                assert!(!empty.has_content() && empty.divider_pixels() == [BACKDROP; 8]);
                let scheme = if dark { "dark" } else { "light" };
                ordinary.save(Some(&output), &format!("window-{scheme}-ordinary"))?;
                empty.save(Some(&output), &format!("window-{scheme}-empty"))?;
            }
            println!("Native window reproduced invisible content and separators in both schemes");
            Ok(())
        })();
        send.send(result).unwrap();
        slint::quit_event_loop().unwrap();
    });
    ui.run()?;
    receive.recv()?
}

fn main() -> Result<(), Box<dyn Error>> {
    let mut args = std::env::args_os().skip(1);
    let mode = args.next().unwrap_or_else(|| "--verify".into());
    if mode == "--retain-executable" {
        let path = args
            .next()
            .ok_or("--retain-executable needs a destination")?;
        if args.next().is_some() {
            return Err("--retain-executable takes one destination".into());
        }
        fs::copy(std::env::current_exe()?, path)?;
        return Ok(());
    }
    let output_path = if ["--baseline", "--window-baseline", "--window-verify"]
        .iter()
        .any(|flag| mode == *flag)
    {
        let path = std::path::PathBuf::from(
            args.next()
                .ok_or("baseline mode needs an output directory")?,
        );
        fs::create_dir_all(&path)?;
        Some(path)
    } else {
        None
    };
    if ![
        "--baseline",
        "--window-baseline",
        "--window-verify",
        "--verify",
        "--verify-divider",
    ]
    .iter()
    .any(|flag| mode == *flag)
        || args.next().is_some()
    {
        return Err("usage: --baseline OUTPUT | --window-baseline OUTPUT | --window-verify OUTPUT | --verify | --verify-divider | --retain-executable DESTINATION".into());
    }
    if mode == "--window-baseline" {
        return window_baseline(output_path.as_deref().unwrap());
    }
    if mode == "--window-verify" {
        return window::verify(output_path.unwrap());
    }
    let clock = Rc::new(Cell::new(Duration::ZERO));
    slint::platform::set_platform(Box::new(Offscreen(clock.clone())))?;
    let mut checks = Checks::default();
    for dark in [false, true] {
        test_dividers(&mut checks, dark, output_path.as_deref())?;
        if mode != "--verify-divider" {
            for subject in &SUBJECTS {
                test_button(&mut checks, subject, dark, &clock, output_path.as_deref())?;
            }
        }
    }
    println!(
        "{} assertions, {} failures",
        checks.count,
        checks.failures.len()
    );
    if mode == "--baseline" {
        for required in [
            "divider-light: empty palette falls back",
            "divider-dark: missing border falls back",
            "button-fill-light: idle empty palette keeps content",
            "button-outline-dark: missing Highlight preserves focus ring and forced face",
            "link-button-light: idle empty palette keeps content",
        ] {
            assert!(
                checks.failures.iter().any(|failure| failure == required),
                "baseline did not reproduce {required}"
            );
        }
        assert!(
            !checks.failures.iter().any(|failure| [
                "ordinary content control",
                "complete palette",
                "keyboard focus control",
                "hover input is routed",
                "did not restart",
                "no paint mutation",
                "unrelated missing canvas",
                "standalone forced palette",
            ]
            .iter()
            .any(|positive| failure.contains(positive))),
            "a positive control failed on the frozen baseline"
        );
        Ok(())
    } else if checks.failures.is_empty() {
        Ok(())
    } else {
        Err("incomplete palette regression".into())
    }
}
