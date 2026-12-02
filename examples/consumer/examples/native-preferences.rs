use chrovelleaf::preferences::{
    self, ColorScheme, ForcedColors, Rgb, SystemColors, SystemPreferences,
};
use slint::{Color, ComponentHandle, PlatformError, Timer};
use std::{error::Error, time::Duration};

include!(concat!(env!("OUT_DIR"), "/native-preferences.rs"));

fn color(rgb: Rgb) -> Color {
    Color::from_rgb_u8(rgb.red, rgb.green, rgb.blue)
}

fn palette(colors: SystemColors) -> ChrovelleafSystemColors {
    ChrovelleafSystemColors {
        button_border: color(colors.button_border),
        button_face: color(colors.button_face),
        button_text: color(colors.button_text),
        canvas: color(colors.canvas),
        canvas_text: color(colors.canvas_text),
        field: color(colors.field),
        field_text: color(colors.field_text),
        gray_text: color(colors.gray_text),
        highlight: color(colors.highlight),
        highlight_text: color(colors.highlight_text),
        link_text: color(colors.link_text),
        active_text: color(colors.active_text),
        visited_text: color(colors.visited_text),
        mark: color(colors.mark),
        mark_text: color(colors.mark_text),
    }
}

fn slint_preferences(snapshot: SystemPreferences) -> ChrovelleafSystemPreferences {
    let color_scheme = match snapshot.color_scheme {
        Some(ColorScheme::Light) => SystemColorScheme::Light,
        Some(ColorScheme::Dark) => SystemColorScheme::Dark,
        None => SystemColorScheme::Unknown,
    };
    let motion = match snapshot.reduced_motion {
        Some(false) => SystemMotionPreference::Full,
        Some(true) => SystemMotionPreference::Reduced,
        None => SystemMotionPreference::Unknown,
    };
    let (forced_color_mode, colors) = match snapshot.forced_colors {
        Some(ForcedColors::Active(colors)) => (SystemForcedColorMode::Active, palette(colors)),
        Some(ForcedColors::Inactive) => (SystemForcedColorMode::Inactive, Default::default()),
        None => (SystemForcedColorMode::Unknown, Default::default()),
    };
    ChrovelleafSystemPreferences {
        color_scheme,
        motion,
        forced_color_mode,
        colors,
    }
}

fn run_live(window: PreferencesWindow, automatic_exit: bool) -> Result<(), PlatformError> {
    let weak = window.as_weak();
    let ui_thread = std::thread::current().id();
    let _subscription = preferences::watch(move |snapshot| {
        assert_eq!(std::thread::current().id(), ui_thread);
        if let Some(window) = weak.upgrade() {
            let theme = slint_preferences(snapshot);
            window.set_status(
                format!(
                    "Appearance: {:?}\nMotion: {:?}\nForced colors: {:?}",
                    theme.color_scheme, theme.motion, theme.forced_color_mode
                )
                .into(),
            );
            window
                .global::<ChrovelleafTheme>()
                .set_system_preferences(theme);
            println!("{snapshot:?}");
        }
    });
    if automatic_exit {
        Timer::single_shot(Duration::from_secs(3), || {
            slint::quit_event_loop().expect("quit the preferences example");
        });
    }
    window.run()
}

fn parse_rgb(input: &str) -> Rgb {
    let value = u32::from_str_radix(input, 16).expect("fixture color is hexadecimal RGB");
    let [_, red, green, blue] = value.to_be_bytes();
    Rgb { red, green, blue }
}

fn fixture_palette(input: &str) -> SystemColors {
    let colors = input.split(',').map(parse_rgb).collect::<Vec<_>>();
    let [button_border, button_face, button_text, canvas, canvas_text, field, field_text, gray_text, highlight, highlight_text, link_text, active_text, visited_text, mark, mark_text] =
        <[Rgb; 15]>::try_from(colors).expect("fixture supplies all system colors");
    SystemColors {
        button_border,
        button_face,
        button_text,
        canvas,
        canvas_text,
        field,
        field_text,
        gray_text,
        highlight,
        highlight_text,
        link_text,
        active_text,
        visited_text,
        mark,
        mark_text,
    }
}

fn check_pixels(
    window: &PreferencesWindow,
    divider: Rgb,
    all_dividers: bool,
) -> Result<(), PlatformError> {
    let screenshot = window.window().take_snapshot()?;
    assert_eq!(
        (screenshot.width(), screenshot.height()),
        (360, 180),
        "use SLINT_SCALE_FACTOR=1"
    );
    let coordinates = [(180, 91), (180, 112), (180, 130), (181, 156)];
    let samples = if all_dividers {
        &coordinates[..]
    } else {
        &coordinates[..1]
    };
    for &(x, y) in samples {
        let offset = (y * screenshot.width() as usize + x) * 4;
        assert_eq!(
            &screenshot.as_bytes()[offset..offset + 4],
            &[divider.red, divider.green, divider.blue, 255],
            "Divider paint at ({x}, {y})"
        );
    }
    Ok(())
}

fn compare(window: &PreferencesWindow, cases: &[String]) -> Result<(), PlatformError> {
    let theme = window.global::<ChrovelleafTheme>();
    let [light, dark, forced_light, forced_dark] = <&[String; 4]>::try_from(cases)
        .expect("fixture supplies light, dark, forced light, and forced dark");
    let forced_dark_palette = fixture_palette(forced_dark);
    let forced_dark_snapshot = slint_preferences(SystemPreferences {
        color_scheme: Some(ColorScheme::Dark),
        reduced_motion: Some(true),
        forced_colors: Some(ForcedColors::Active(forced_dark_palette)),
    });
    let active_light = fixture_palette(forced_light);
    let cases = [
        ("unknown", SystemPreferences::default(), parse_rgb(light)),
        (
            "light",
            SystemPreferences {
                color_scheme: Some(ColorScheme::Light),
                reduced_motion: Some(false),
                forced_colors: Some(ForcedColors::Inactive),
            },
            parse_rgb(light),
        ),
        (
            "dark and reduced",
            SystemPreferences {
                color_scheme: Some(ColorScheme::Dark),
                reduced_motion: Some(true),
                forced_colors: Some(ForcedColors::Inactive),
            },
            parse_rgb(dark),
        ),
        (
            "forced light",
            SystemPreferences {
                color_scheme: Some(ColorScheme::Light),
                reduced_motion: Some(false),
                forced_colors: Some(ForcedColors::Active(active_light)),
            },
            active_light.button_border,
        ),
        (
            "forced dark and reduced",
            SystemPreferences {
                color_scheme: Some(ColorScheme::Dark),
                reduced_motion: Some(true),
                forced_colors: Some(ForcedColors::Active(forced_dark_palette)),
            },
            forced_dark_palette.button_border,
        ),
    ];
    for (name, snapshot, divider) in cases {
        theme.set_system_preferences(slint_preferences(snapshot));
        assert_eq!(
            theme.get_dark(),
            snapshot.color_scheme == Some(ColorScheme::Dark)
        );
        assert_eq!(
            theme.get_reduced_motion(),
            snapshot.reduced_motion.unwrap_or(false)
        );
        let forced = matches!(snapshot.forced_colors, Some(ForcedColors::Active(_)));
        assert_eq!(theme.get_forced_colors(), forced);
        check_pixels(window, divider, forced)?;
        println!("{name}: matched browser Divider pixels");
    }

    theme.set_system_preferences(Default::default());
    assert_eq!(window.get_motion_position(), 0.0);
    window.set_motion_end(true);
    let full_motion_position = window.get_motion_position();
    #[cfg(target_os = "windows")]
    if preferences::read_windows_preferences().reduced_motion == Some(false) {
        assert!(
            full_motion_position < 100.0,
            "ordinary motion starts a transition"
        );
    }
    theme.set_system_preferences(forced_dark_snapshot.clone());
    window.set_motion_end(false);
    assert_eq!(
        window.get_motion_position(),
        0.0,
        "reduced motion jumps to the new value"
    );
    window.set_motion_end(true);
    assert_eq!(
        window.get_motion_position(),
        100.0,
        "reduced motion skips the transition"
    );
    println!("native motion: position after starting full motion = {full_motion_position}, reduced motion snaps");

    let custom_border = parse_rgb("12ef90");
    theme.set_dark(false);
    theme.set_reduced_motion(false);
    theme.set_forced_colors(false);
    theme.set_button_border(color(custom_border));
    theme.set_system_preferences(Default::default());
    theme.set_system_preferences(forced_dark_snapshot);
    assert!(!theme.get_dark());
    assert!(!theme.get_reduced_motion());
    assert!(!theme.get_forced_colors());
    assert_eq!(theme.get_button_border(), color(custom_border));
    check_pixels(window, parse_rgb(light), false)?;
    theme.set_forced_colors(true);
    theme.set_system_preferences(Default::default());
    assert!(theme.get_forced_colors());
    check_pixels(window, custom_border, true)?;
    println!("host overrides: preserved across native snapshot changes");
    Ok(())
}

fn run_comparison(window: PreferencesWindow, cases: Vec<String>) -> Result<(), Box<dyn Error>> {
    let weak = window.as_weak();
    let (send, receive) = std::sync::mpsc::channel();
    Timer::single_shot(Duration::from_millis(100), move || {
        send.send(compare(&weak.unwrap(), &cases))
            .expect("send the comparison result");
        slint::quit_event_loop().expect("quit the comparison");
    });
    window.run()?;
    Ok(receive.recv()??)
}

fn main() -> Result<(), Box<dyn Error>> {
    let window = PreferencesWindow::new()?;
    let mut args = std::env::args().skip(1);
    match args.next().as_deref() {
        Some("--compare") => run_comparison(window, args.collect()),
        Some("--smoke") => Ok(run_live(window, true)?),
        None => Ok(run_live(window, false)?),
        Some(other) => Err(format!("unknown argument {other}").into()),
    }
}
