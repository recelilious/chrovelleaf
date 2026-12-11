use std::rc::Rc;
use std::time::Duration;

#[cfg(feature = "comparison")]
mod comparison;

slint::include_modules!();

fn set_palette(
    window: &IndicatorWindow,
    mode: SystemForcedColorMode,
    colors: ChrovelleafSystemColors,
) {
    let theme = window.global::<ChrovelleafTheme>();
    let mut snapshot = theme.get_system_preferences();
    snapshot.forced_color_mode = mode;
    snapshot.colors = colors;
    theme.set_system_preferences(snapshot);
}

fn synthetic_palette() -> ChrovelleafSystemColors {
    let rgb = slint::Color::from_rgb_u8;
    ChrovelleafSystemColors {
        canvas: rgb(235, 246, 220),
        canvas_text: rgb(45, 18, 91),
        button_face: rgb(246, 213, 172),
        button_text: rgb(9, 85, 112),
        button_border: rgb(160, 29, 61),
        highlight: rgb(27, 135, 67),
        gray_text: rgb(111, 105, 100),
        ..ChrovelleafSystemColors::default()
    }
}

fn bar(name: &str, value: f32) -> Sample {
    Sample {
        name: name.into(),
        label: "Transfer".into(),
        maximum: 100.,
        value,
        size: ControlSize::M,
        circle_size: ProgressCircleSize::M,
        ..Sample::default()
    }
}

fn circle(name: &str, size: ProgressCircleSize, value: f32) -> Sample {
    Sample {
        kind: IndicatorKind::Circle,
        label: "Indexing".into(),
        circle_size: size,
        ..bar(name, value)
    }
}

fn meter(name: &str, variant: MeterVariant) -> Sample {
    Sample {
        kind: IndicatorKind::Meter,
        label: "Capacity".into(),
        value_text: "7 of 20 GB".into(),
        side: true,
        variant,
        ..bar(name, 35.)
    }
}

const LONG_VALUE: &str = "123456789012345GB";
const SPACED_VALUE: &str = "7 of 20 GB";

fn value_overflow_samples() -> Vec<Sample> {
    let mut cases = Vec::new();
    for (control, kind) in [
        ("progress", IndicatorKind::Bar),
        ("meter", IndicatorKind::Meter),
    ] {
        for (layout, side) in [("top", false), ("side", true)] {
            for (direction, rtl) in [("ltr", false), ("rtl", true)] {
                for (form, text) in [("long", LONG_VALUE), ("units", SPACED_VALUE)] {
                    for width in [132, 208] {
                        cases.push(Sample {
                            kind,
                            label: "Job".into(),
                            value_text: text.into(),
                            side,
                            rtl,
                            width: width as f32,
                            ..bar(
                                &format!("{control}-{layout}-{direction}-{form}-{width}"),
                                35.,
                            )
                        });
                    }
                }
            }
        }
    }
    cases
}

fn samples() -> Vec<Sample> {
    let mut samples = vec![
        Sample {
            label: "".into(),
            ..bar("default", 0.)
        },
        Sample {
            minimum: 10.,
            maximum: 30.,
            ..bar("bar-top", 15.)
        },
        Sample {
            side: true,
            ..bar("bar-side", 25.)
        },
        Sample {
            side: true,
            rtl: true,
            value_text: "25%".into(),
            ..bar("bar-side-rtl", 25.)
        },
        bar("bar-below", -4.),
        bar("bar-above", 115.),
        Sample {
            minimum: 8.,
            maximum: 8.,
            ..bar("bar-equal", 15.)
        },
        Sample {
            minimum: 8.,
            maximum: 4.,
            ..bar("bar-reversed", 6.)
        },
        Sample {
            indeterminate: true,
            ..bar("bar-moving", 0.)
        },
        Sample {
            indeterminate: true,
            side: true,
            ..bar("bar-moving-side", 0.)
        },
        Sample {
            indeterminate: true,
            rtl: true,
            ..bar("bar-moving-rtl", 0.)
        },
    ];
    for (size, name) in [
        (ControlSize::S, "bar-S"),
        (ControlSize::M, "bar-M"),
        (ControlSize::L, "bar-L"),
        (ControlSize::Xl, "bar-XL"),
    ] {
        samples.push(Sample {
            size,
            ..bar(name, 50.)
        });
    }
    samples.extend([
        meter("meter-informative", MeterVariant::Informative),
        meter("meter-positive", MeterVariant::Positive),
        meter("meter-notice", MeterVariant::Notice),
        meter("meter-negative", MeterVariant::Negative),
        Sample {
            rtl: true,
            value_text: "٣٥٪؜".into(),
            ..meter("meter-rtl", MeterVariant::Informative)
        },
    ]);
    for (size, tag) in [
        (ProgressCircleSize::S, "S"),
        (ProgressCircleSize::M, "M"),
        (ProgressCircleSize::L, "L"),
    ] {
        for value in [0., 50., 100.] {
            samples.push(circle(&format!("circle-{tag}-{value}"), size, value));
        }
    }
    samples.extend([
        circle("circle-rtl", ProgressCircleSize::M, 50.),
        Sample {
            indeterminate: true,
            ..circle("circle-moving", ProgressCircleSize::M, 0.)
        },
    ]);
    for (name, static_color, gray) in [
        ("black", StaticColor::Black, 0xee),
        ("white", StaticColor::White, 0x22),
        ("auto-dark", StaticColor::Auto, 0x22),
        ("auto-light", StaticColor::Auto, 0xee),
    ] {
        let backdrop = slint::Color::from_rgb_u8(gray, gray, gray);
        for sample in [
            bar(&format!("{name}-0"), 50.),
            circle(&format!("{name}-1"), ProgressCircleSize::M, 50.),
            Sample {
                value: 50.,
                value_text: "".into(),
                side: false,
                ..meter(&format!("{name}-2"), MeterVariant::Positive)
            },
        ] {
            samples.push(Sample {
                static_color,
                backdrop,
                ..sample
            });
        }
    }
    samples.extend([
        Sample {
            width: 163.,
            ..meter("meter-narrow", MeterVariant::Positive)
        },
        Sample {
            width: 176.,
            rtl: true,
            ..meter("meter-wrap-rtl", MeterVariant::Informative)
        },
        Sample {
            label: "Downloading archive files".into(),
            width: 156.,
            ..bar("bar-narrow-top", 35.)
        },
        Sample {
            label: "Downloading archive files".into(),
            value_text: "35%".into(),
            width: 206.,
            side: true,
            rtl: true,
            ..bar("bar-narrow-rtl", 35.)
        },
        Sample {
            label: "SynchronizingArchiveFiles".into(),
            width: 120.,
            ..bar("bar-long-token", 35.)
        },
        Sample {
            label: "Ready".into(),
            value_text: "35%".into(),
            width: 156.,
            rtl: true,
            ..bar("bar-single-rtl", 35.)
        },
        Sample {
            label: "Downloading archive files".into(),
            value_text: "35%".into(),
            width: 156.,
            rtl: true,
            ..bar("bar-wrap2-rtl", 35.)
        },
        Sample {
            label: "Archive backup Archive backup Archive backup".into(),
            width: 172.,
            ..bar("bar-wrap3-top", 35.)
        },
        Sample {
            label: "Archive backup Archive backup Archive backup".into(),
            value_text: "35%".into(),
            width: 172.,
            rtl: true,
            ..bar("bar-wrap3-rtl", 35.)
        },
    ]);
    samples
}

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let args: Vec<_> = std::env::args().skip(1).collect();
    #[cfg(feature = "comparison")]
    if let [command, folder] = args.as_slice() {
        if command == "--compare" {
            return comparison::capture(folder.as_ref());
        }
    }
    #[cfg(feature = "comparison")]
    if let [command, folder, profile, font, ambient @ ..] = args.as_slice() {
        if matches!(command.as_str(), "--compare-winit" | "--compare-winit-full") {
            let (ambient, palette) = match ambient {
                [] => (None, None),
                [family, size] => (Some((family.as_str(), size.parse()?)), None),
                [family, size, palette] => (
                    Some((family.as_str(), size.parse()?)),
                    Some(comparison::parse_palette(palette)?),
                ),
                _ => {
                    return Err(
                        "expected ambient font family, logical size and optional palette".into(),
                    )
                }
            };
            return comparison::capture_winit(
                folder.as_ref(),
                profile,
                font,
                ambient,
                command == "--compare-winit-full",
                palette,
            );
        }
    }
    slint::BackendSelector::new()
        .backend_name("winit".into())
        .renderer_name("software".into())
        .select()?;
    let window = IndicatorWindow::new()?;
    window
        .global::<ChrovelleafTheme>()
        .set_dark(args.iter().any(|arg| arg == "--dark"));
    window
        .global::<ChrovelleafTheme>()
        .set_coarse_input(args.iter().any(|arg| arg == "--coarse"));
    window.set_stationary(args.iter().any(|arg| arg == "--reduced-motion"));
    if args.iter().any(|arg| arg == "--wrapped-label-semantics") {
        window.set_frameless(true);
    }
    if args.iter().any(|arg| arg == "--forced-palette-semantics") {
        window.set_frameless(true);
        set_palette(&window, SystemForcedColorMode::Active, synthetic_palette());
    }
    let mut samples = if args.iter().any(|arg| arg == "--value-overflow-semantics") {
        window.set_frameless(true);
        value_overflow_samples()
    } else {
        samples()
    };
    if args.iter().any(|arg| arg == "--smoke") {
        window.set_compact(true);
        samples.retain(|sample| {
            matches!(
                sample.name.as_str(),
                "bar-top" | "meter-positive" | "circle-moving"
            )
        });
        slint::Timer::single_shot(Duration::from_secs(5), || {
            slint::quit_event_loop().expect("exit indicator example");
        });
    }
    if args.iter().any(|arg| arg == "--lifecycle-semantics") {
        window.set_row_matrix(true);
        window.set_lifecycle(true);
        let weak = window.as_weak();
        window.on_palette_lifecycle(move |stage| {
            let window = weak.unwrap();
            if matches!(stage, 1 | 6) {
                set_palette(&window, SystemForcedColorMode::Active, synthetic_palette());
            } else {
                set_palette(
                    &window,
                    SystemForcedColorMode::Inactive,
                    ChrovelleafSystemColors::default(),
                );
            }
        });
        samples.retain(|sample| {
            matches!(
                sample.name.as_str(),
                "bar-moving" | "bar-moving-rtl" | "circle-moving"
            )
        });
        for (sample, name) in
            samples
                .iter_mut()
                .zip(["Loading LTR", "Loading RTL", "Loading circle"])
        {
            sample.label = name.into();
            sample.value = 42.;
        }
    }
    window.set_samples(Rc::new(slint::VecModel::from(samples)).into());
    window.run()?;
    Ok(())
}
