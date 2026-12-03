mod flow;
mod text_skeleton_lines;

use serde_json::json;
use slint::{ComponentHandle, Model};
use std::{
    env, fs,
    path::{Path, PathBuf},
    rc::Rc,
    time::Duration,
};

slint::include_modules!();

fn sample(pixels: &slint::SharedPixelBuffer<slint::Rgba8Pixel>, x: f32, y: f32) -> [u8; 4] {
    let index = y as usize * pixels.width() as usize + x as usize;
    let pixel = pixels.as_slice()[index];
    [pixel.r, pixel.g, pixel.b, pixel.a]
}

fn capture(window: &ContentWindow, directory: &Path, name: &str, dark: bool, coarse: bool) {
    let pixels = window
        .window()
        .take_snapshot()
        .expect("snapshot from winit software");
    assert_eq!((pixels.width(), pixels.height()), (640, 820));
    let mut surface_pixels = Vec::new();
    for origin in window.get_surface_origins().iter() {
        surface_pixels.push(sample(&pixels, origin.x + 2.0, origin.y + 2.0));
    }
    let expected_surfaces = if dark {
        [17, 248, 34, 17]
    } else {
        [255, 27, 255, 255]
    };
    for (pixel, expected) in surface_pixels.iter().zip(expected_surfaces) {
        assert_eq!(*pixel, [expected, expected, expected, 255]);
    }

    let graphic_pixels: Vec<_> = window
        .get_graphic_origins()
        .iter()
        .map(|origin| sample(&pixels, origin.x + 3.0, origin.y + 3.0))
        .collect();
    assert_eq!(graphic_pixels, [[32, 160, 128, 255]; 2]);
    let skeleton_origin = window.get_skeleton_origin();
    let skeleton_pixel = sample(
        &pixels,
        skeleton_origin.x + 4.0,
        skeleton_origin.y + window.get_skeleton_height() / 2.0,
    );
    let gray = if dark { 44 } else { 233 };
    assert_eq!(skeleton_pixel, [gray, gray, gray, 255]);

    let main = window.get_main_settings();
    let nested = window.get_nested_settings();
    let overlay = window.get_transparent_settings();
    let sibling = window.get_sibling_settings();
    let rtl = window.get_rtl_settings();
    assert_eq!(main.dark, dark);
    assert_eq!(main.coarse_input, coarse);
    assert!(main.reduced_motion);
    assert_eq!(main.locale, "en-US");
    assert_ne!(main.dark, nested.dark);
    assert_eq!(nested.locale, "fr-FR");
    assert_eq!(overlay.locale, nested.locale);
    assert_eq!(overlay.backdrop, nested.backdrop);
    assert_eq!(overlay.font_family, main.font_family);
    assert_eq!(sibling.dark, main.dark);
    assert_eq!(sibling.locale, main.locale);
    assert_eq!(rtl.locale, "ar");
    assert_eq!(rtl.direction, ContentDirection::Rtl);
    assert_eq!(window.get_formatted_euro(), "1\u{202f}234,50\u{a0}€");
    assert_eq!(window.get_formatted_side(), "$1,234.50");
    assert_eq!(window.get_plain_number(), "42.5");
    assert_eq!(window.get_scoped_arabic(), "12");
    assert_eq!(window.get_navigation(), "/details/42");
    assert_eq!(window.get_body_slot(), "body");
    assert_eq!(
        (window.get_heading_level(), window.get_heading_size()),
        (3, 21.0)
    );
    assert_eq!(window.get_content_inset(), 16.0);
    assert_eq!(window.get_short_text_gap(), 5.0);
    assert!(window.get_wrapped_height() > window.get_elided_height() * 1.5);
    assert_eq!(window.get_hidden_height(), 0.0);
    let baseline_heights: Vec<_> = window.get_baseline_heights().iter().collect();
    let baseline_offsets: Vec<_> = window.get_baseline_offsets().iter().collect();
    assert_eq!(baseline_heights, [18.0, 32.0]);
    assert_eq!(baseline_offsets, [14.0, 23.0]);
    assert_eq!(
        (
            window.get_short_graphic_offset(),
            window.get_tall_graphic_offset()
        ),
        (5.0, 0.0)
    );
    assert!(window.get_in_form_height() >= if coarse { 40.0 } else { 32.0 });

    let part_heights = window.get_part_heights().iter().collect::<Vec<_>>();
    let child_order = window.get_content_child_order();
    window.set_hide_slots(true);
    let hidden_part_heights = [
        window.get_hidden_header_height(),
        window.get_hidden_content_height(),
        window.get_hidden_footer_height(),
        window.get_hidden_keyboard_height(),
    ];
    window.set_hide_slots(false);
    let result = json!({
        "font": main.font_family.as_str(),
        "displayFont": window.get_display_font().as_str(),
        "size": [pixels.width(), pixels.height()],
        "surfacePixels": surface_pixels,
        "graphicPixels": graphic_pixels,
        "skeletonPixel": skeleton_pixel,
        "wrapHeight": window.get_wrapped_height(),
        "elideHeight": window.get_elided_height(),
        "fieldHeights": window.get_field_heights().iter().collect::<Vec<_>>(),
        "bareValueHeight": window.get_bare_value_height(),
        "inFormHeight": window.get_in_form_height(),
        "baselineHeights": baseline_heights,
        "baselineOffsets": baseline_offsets,
        "graphicOffsets": [window.get_short_graphic_offset(), window.get_tall_graphic_offset()],
        "localeValue": window.get_formatted_euro().as_str(),
        "parts": {
            "children": window.get_part_text().iter().map(|text| text.to_string()).collect::<Vec<_>>(),
            "contentSlot": window.get_body_slot().as_str(),
            "contentChildOrder": child_order,
            "heights": part_heights,
            "hiddenHeights": hidden_part_heights,
        },
    });
    fs::write(
        directory.join(format!("{name}.json")),
        serde_json::to_vec_pretty(&result).unwrap(),
    )
    .unwrap();
    let png = fs::File::create(directory.join(format!("{name}.png"))).unwrap();
    let mut encoder = png::Encoder::new(png, pixels.width(), pixels.height());
    encoder.set_color(png::ColorType::Rgba);
    encoder.set_depth(png::BitDepth::Eight);
    encoder
        .write_header()
        .unwrap()
        .write_image_data(pixels.as_bytes())
        .unwrap();
    println!("fixture: {name} content assertions passed");
}

fn capture_profiles(weak: slint::Weak<ContentWindow>, directory: Rc<PathBuf>, index: usize) {
    let profiles = [
        (false, false, "light-fine"),
        (false, true, "light-coarse"),
        (true, false, "dark-fine"),
        (true, true, "dark-coarse"),
    ];
    let Some(window) = weak.upgrade() else { return };
    if let Some(&(dark, coarse, name)) = profiles.get(index) {
        window.set_dark(dark);
        window.set_coarse_input(coarse);
        slint::Timer::single_shot(Duration::from_millis(100), move || {
            let window = weak.upgrade().unwrap();
            capture(&window, &directory, name, dark, coarse);
            capture_profiles(weak, directory, index + 1);
        });
    } else {
        assert!(window.get_hidden_header_height() > 0.0);
        assert!(window.get_hidden_content_height() > 0.0);
        assert!(window.get_hidden_footer_height() > 0.0);
        window.set_hide_slots(true);
        slint::Timer::single_shot(Duration::from_millis(100), move || {
            let window = weak.upgrade().unwrap();
            assert_eq!(window.get_hidden_header_height(), 0.0);
            assert_eq!(window.get_hidden_content_height(), 0.0);
            assert_eq!(window.get_hidden_footer_height(), 0.0);
            println!("fixture: hidden slots collapsed");
            slint::quit_event_loop().unwrap();
        });
    }
}

fn main() -> Result<(), slint::PlatformError> {
    slint::BackendSelector::new()
        .backend_name("winit".into())
        .renderer_name("software".into())
        .select()?;
    let mut args = env::args_os().skip(1).peekable();
    if args
        .peek()
        .is_some_and(|arg| arg == "--skeleton-lines-a11y")
    {
        args.next();
        let mode = args.next().expect("specify loading or settled");
        let loading = match mode.to_str() {
            Some("loading") => true,
            Some("settled") => false,
            _ => panic!("specify loading or settled"),
        };
        return text_skeleton_lines::accessibility_probe(loading);
    }
    if args.peek().is_some_and(|arg| arg == "--skeleton-lines") {
        args.next();
        let reference = args
            .next()
            .expect("--skeleton-lines requires the reference JSON file");
        let output = args
            .next()
            .expect("--skeleton-lines requires an output directory");
        return text_skeleton_lines::run(PathBuf::from(reference), PathBuf::from(output));
    }
    if args.peek().is_some_and(|arg| arg == "--flow") {
        args.next();
        let path = args.next().expect("--flow requires a JSON output path");
        let font = args
            .next()
            .map(|arg| arg.to_string_lossy().into_owned())
            .unwrap_or_else(|| "Arial".into());
        return flow::run(PathBuf::from(path), font.into());
    }
    let window = ContentWindow::new()?;
    if cfg!(target_os = "linux") {
        window.set_body_font("DejaVu Sans".into());
        window.set_display_font("DejaVu Serif".into());
    }

    // This example formats one known amount. Applications can bind their locale formatter here.
    window.on_demo_currency(|locale, value| {
        if locale == "fr-FR" && value == 1234.5 {
            "1\u{202f}234,50\u{a0}€".into()
        } else {
            value.to_string().into()
        }
    });
    window.invoke_try_navigation();
    if args.peek().is_some_and(|arg| arg == "--frameless") {
        args.next();
        window.set_frameless(true);
    }
    let mode = args.next();
    if mode.as_deref() == Some("--hidden".as_ref()) {
        window.set_hide_slots(true);
    }
    if mode.as_deref() == Some("--capture".as_ref()) {
        let directory = PathBuf::from(args.next().expect("--capture requires a directory"));
        fs::create_dir_all(&directory).unwrap();
        for (level, expected_font_size) in [
            (1, 28.0),
            (2, 21.0),
            (3, 16.38),
            (4, 14.0),
            (5, 11.62),
            (6, 9.38),
        ] {
            window.set_probe_heading_level(level);
            assert_eq!(window.get_heading_level(), level);
            assert!((window.get_level_font_size() - expected_font_size).abs() < 0.01);
        }
        window.set_probe_heading_level(0);
        assert_eq!(window.get_heading_level(), 1);
        window.set_probe_heading_level(7);
        assert_eq!(window.get_heading_level(), 6);
        window.set_probe_heading_level(3);
        window.show()?;
        capture_profiles(window.as_weak(), Rc::new(directory), 0);
        slint::run_event_loop()
    } else {
        window.run()
    }
}
