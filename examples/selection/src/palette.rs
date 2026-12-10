use slint::platform::{update_timers_and_animations, WindowEvent};
use slint::{ComponentHandle, LogicalSize, Rgba8Pixel, SharedPixelBuffer};
use std::{fs, path::Path, sync::mpsc, time::Duration};

use crate::{
    ChrovelleafSystemColors, ChrovelleafSystemPreferences, ChrovelleafTheme, ControlSize,
    SelectionPalette, SystemForcedColorMode,
};

const KINDS: [&str; 5] = [
    "checkbox",
    "checkbox-group",
    "switch",
    "radio",
    "radio-group",
];
pub(crate) const CANVAS: u32 = 0x23334d;
pub(crate) const CANVAS_TEXT: u32 = 0xf8efc0;
pub(crate) const BUTTON_BORDER: u32 = 0x16bd79;
pub(crate) const HIGHLIGHT: u32 = 0x0043d9;
pub(crate) const HIGHLIGHT_TEXT: u32 = 0xfff301;
pub(crate) const GRAY_TEXT: u32 = 0xd05e93;
pub(crate) const MARK: u32 = 0xed5809;
const BUTTON_TEXT: u32 = 0x702eee;

pub(crate) fn preferences(active: bool, missing: Option<u32>) -> ChrovelleafSystemPreferences {
    let color = |rgb| {
        if missing == Some(rgb) || missing == Some(0) {
            slint::Color::default()
        } else {
            slint::Color::from_argb_encoded(0xff000000 | rgb)
        }
    };
    ChrovelleafSystemPreferences {
        forced_color_mode: if active {
            SystemForcedColorMode::Active
        } else {
            SystemForcedColorMode::Inactive
        },
        colors: ChrovelleafSystemColors {
            canvas: color(CANVAS),
            canvas_text: color(CANVAS_TEXT),
            button_border: color(BUTTON_BORDER),
            highlight: color(HIGHLIGHT),
            highlight_text: color(HIGHLIGHT_TEXT),
            gray_text: color(GRAY_TEXT),
            mark: color(MARK),
            button_text: color(BUTTON_TEXT),
            ..Default::default()
        },
        ..Default::default()
    }
}

fn set_palette(view: &SelectionPalette, active: bool, missing: Option<u32>) {
    view.global::<ChrovelleafTheme>()
        .set_system_preferences(preferences(active, missing));
    update_timers_and_animations();
}

fn snapshot(
    view: &SelectionPalette,
) -> Result<SharedPixelBuffer<Rgba8Pixel>, slint::PlatformError> {
    let frame = view.window().take_snapshot()?;
    assert_eq!((frame.width(), frame.height()), (240, 360));
    assert!(view.get_content_height() <= 336.0, "fixture clipped");
    Ok(frame)
}

pub fn capture(directory: &Path, baseline: bool) -> Result<(), slint::PlatformError> {
    fs::create_dir_all(directory).expect("create system-palette evidence directory");
    let view = SelectionPalette::new()?;
    view.set_frameless(cfg!(target_os = "linux"));
    view.set_kind("checkbox".into());
    view.set_checked(true);
    set_palette(&view, !baseline, None);
    let weak = view.as_weak();
    let directory = directory.to_owned();
    let (sender, receiver) = mpsc::channel();
    // Let winit configure and paint the initial window before reading software snapshots.
    slint::Timer::single_shot(Duration::from_millis(400), move || {
        let view = weak.unwrap();
        sender
            .send(capture_frames(&view, &directory, baseline))
            .expect("send palette verification result");
        // The protocol probe also waits for Slint's periodic renderer report.
        slint::Timer::single_shot(Duration::from_secs(2), || {
            slint::quit_event_loop().expect("close palette fixture");
        });
    });
    view.run()?;
    receiver
        .try_recv()
        .expect("the palette capture finished before the window closed")
}

fn capture_frames(
    view: &SelectionPalette,
    directory: &Path,
    baseline: bool,
) -> Result<(), slint::PlatformError> {
    view.window()
        .dispatch_event(WindowEvent::ScaleFactorChanged { scale_factor: 1.0 });
    view.window().dispatch_event(WindowEvent::Resized {
        size: LogicalSize::new(240.0, 360.0),
    });
    if baseline {
        for kind in KINDS {
            view.set_kind(kind.into());
            view.set_checked(true);
            view.set_invalid(true);
            set_palette(view, false, None);
            let ordinary = snapshot(view)?;
            set_palette(view, true, None);
            let forced = snapshot(view)?;
            assert!(
                ordinary.as_bytes() == forced.as_bytes(),
                "{kind}: baseline already uses system paint"
            );
            for (mode, frame) in [("ordinary", ordinary), ("forced", forced)] {
                fs::write(
                    directory.join(format!("{kind}-{mode}.rgba")),
                    frame.as_bytes(),
                )
                .expect("save baseline frame");
            }
        }
        println!(
            "Five invalid checked controls ignored the injected palette in the baseline archive."
        );
    } else {
        verify_input(view)?;
        verify_matrix(view, directory)?;
    }
    Ok(())
}

fn verify_input(view: &SelectionPalette) -> Result<(), slint::PlatformError> {
    use slint::platform::{Key, PointerEventButton};
    use slint::LogicalPosition;

    view.set_dark(false);
    view.set_coarse(false);
    view.set_rtl(false);
    view.set_size(ControlSize::M);
    view.set_mixed(false);
    view.set_invalid(false);
    view.set_disabled(false);
    view.set_emphasized(false);
    let send = |event| view.window().dispatch_event(event);
    let key = |text: slint::SharedString| {
        send(WindowEvent::KeyPressed { text: text.clone() });
        send(WindowEvent::KeyReleased { text });
    };
    send(WindowEvent::WindowActiveChanged(true));
    let reset_selection = |kind: &str| -> Result<(), slint::PlatformError> {
        // Recreate the control so each input begins with an unselected value.
        // A committed Slint in-out property owns its value until the host writes it.
        view.set_kind("".into());
        snapshot(view)?;
        view.set_checked(false);
        view.set_kind(kind.into());
        Ok(())
    };
    for kind in KINDS {
        reset_selection(kind)?;
        view.set_read_only(false);
        view.set_changes(0);
        view.invoke_reset_focus();
        set_palette(view, false, None);
        let mark = geometry(&snapshot(view)?, kind, 14.0, 16.0, false, false, false);
        let ring = Rect {
            x0: mark.x0,
            x1: mark.x1,
            y0: mark.y0 - 4,
            y1: mark.y0,
        };
        key(Key::Tab.into());
        let ordinary_focus = snapshot(view)?;
        set_palette(view, true, None);
        ring.assert_paint(&snapshot(view)?, HIGHLIGHT, "keyboard focus", kind);
        set_palette(view, true, Some(HIGHLIGHT));
        ring.assert_equal(&snapshot(view)?, &ordinary_focus, "focus fallback", kind);
        set_palette(view, false, None);
        ring.assert_equal(&snapshot(view)?, &ordinary_focus, "focus restoration", kind);

        set_palette(view, true, None);
        key(" ".into());
        assert_eq!(
            (view.get_checked(), view.get_changes()),
            (true, 1),
            "{kind}: keyboard activation"
        );
        reset_selection(kind)?;
        let position = LogicalPosition::new(32.0, (mark.y0 + 6) as f32);
        let click = || {
            send(WindowEvent::PointerMoved { position });
            send(WindowEvent::PointerPressed {
                position,
                button: PointerEventButton::Left,
            });
            send(WindowEvent::PointerReleased {
                position,
                button: PointerEventButton::Left,
            });
        };
        click();
        assert_eq!(
            (view.get_checked(), view.get_changes()),
            (true, 2),
            "{kind}: pointer activation"
        );
        reset_selection(kind)?;
        view.set_read_only(true);
        click();
        key(" ".into());
        assert_eq!(
            (view.get_checked(), view.get_changes()),
            (false, 2),
            "{kind}: read-only input"
        );
        view.set_read_only(false);
        view.set_disabled(true);
        click();
        key(" ".into());
        assert_eq!(
            (view.get_checked(), view.get_changes()),
            (false, 2),
            "{kind}: disabled input"
        );
        view.set_disabled(false);
    }
    view.set_changes(0);
    view.invoke_reset_focus();
    send(WindowEvent::PointerMoved {
        position: LogicalPosition::new(1.0, 1.0),
    });
    println!("Verified keyboard focus and activation, pointer activation, read-only and disabled input for all five controls.");
    Ok(())
}
type Frame = SharedPixelBuffer<Rgba8Pixel>;

const CASES: [&str; 15] = [
    "off",
    "on",
    "invalid",
    "on-invalid",
    "disabled",
    "on-disabled",
    "invalid-disabled",
    "on-invalid-disabled",
    "emphasized",
    "on-read-only",
    "mixed",
    "mixed-on",
    "mixed-invalid",
    "mixed-disabled",
    "mixed-invalid-disabled",
];

#[derive(Clone, Copy)]
struct Rect {
    x0: usize,
    y0: usize,
    x1: usize,
    y1: usize,
}

impl Rect {
    fn rows(
        self,
        frame: &Frame,
    ) -> impl DoubleEndedIterator<Item = &[Rgba8Pixel]> + ExactSizeIterator {
        (self.y0..self.y1).map(move |y| {
            let stride = frame.width() as usize;
            &frame.as_slice()[y * stride + self.x0..y * stride + self.x1]
        })
    }

    fn count(self, frame: &Frame, color: u32) -> usize {
        self.rows(frame)
            .flatten()
            .filter(|pixel| rgb(pixel) == color)
            .count()
    }

    fn assert_paint(self, frame: &Frame, color: u32, part: &str, case: &str) {
        assert!(
            self.count(frame, color) >= 2,
            "{case}: missing {part} #{color:06x}"
        );
    }

    fn assert_text(self, frame: &Frame, color: u32, background: u32, part: &str, case: &str) {
        // A small font can produce no fully opaque pixels with the system font rasterizer.
        let channels = |rgb: u32| rgb.to_be_bytes().map(f32::from);
        let from = channels(background);
        let to = channels(color);
        let tint = std::array::from_fn::<_, 4, _>(|i| to[i] - from[i]);
        let length = tint.iter().map(|c| c * c).sum::<f32>();
        let matches = self
            .rows(frame)
            .flatten()
            .filter(|pixel| {
                let sample = channels(rgb(pixel));
                let offset = std::array::from_fn::<_, 4, _>(|i| sample[i] - from[i]);
                let coverage = offset.iter().zip(tint).map(|(a, b)| a * b).sum::<f32>() / length;
                coverage >= 0.4
                    && offset
                        .iter()
                        .zip(tint)
                        .all(|(a, b)| (a - coverage * b).abs() <= 3.0)
            })
            .count();
        assert!(matches >= 3, "{case}: missing {part} #{color:06x}");
    }
    fn assert_equal(self, first: &Frame, second: &Frame, part: &str, case: &str) {
        assert!(
            self.rows(first).eq(self.rows(second)),
            "{case}: changed {part}"
        );
    }
}

fn rgb(pixel: &Rgba8Pixel) -> u32 {
    u32::from_be_bytes([0, pixel.r, pixel.g, pixel.b])
}

fn geometry(
    frame: &Frame,
    kind: &str,
    font: f32,
    height: f32,
    coarse: bool,
    dark: bool,
    rtl: bool,
) -> Rect {
    let width = if kind == "switch" {
        26.0 * font / 14.0 * if coarse { 17.0 / 14.0 } else { 1.0 }
    } else {
        height * if coarse { 1.25 } else { 1.0 }
    }
    .ceil() as usize;
    let x0 = if rtl { 196 - width } else { 12 };
    let x1 = x0 + width;
    let center = (x0 + x1) / 2;
    let surface = if dark { 0x111111 } else { 0xffffff };
    let y = (12..240)
        .find(|y| {
            let index = y * frame.width() as usize + center;
            rgb(&frame.as_slice()[index]) == surface
        })
        .expect("locate solid surface inside the ordinary unselected mark");
    Rect {
        x0,
        x1,
        y0: y - 2,
        y1: y - 2 + (height * if coarse { 1.25 } else { 1.0 }).ceil() as usize,
    }
}

fn expected_shape(kind: &str, selected: bool, invalid: bool, disabled: bool) -> u32 {
    if disabled {
        GRAY_TEXT
    } else if invalid && kind != "switch" {
        MARK
    } else if selected {
        HIGHLIGHT
    } else {
        BUTTON_BORDER
    }
}

fn verify_matrix(view: &SelectionPalette, directory: &Path) -> Result<(), slint::PlatformError> {
    let mut report = String::from("scheme\tdirection\tpointer\tkind\tsize\tstate\tshape\tlabel\thelp\tcaption\tmissing-roles\n");
    for (scheme, dark) in [("light", false), ("dark", true)] {
        view.set_dark(dark);
        let surface = if dark { 0x111111 } else { 0xffffff };
        for (direction, rtl) in [("ltr", false), ("rtl", true)] {
            view.set_rtl(rtl);
            for (pointer, coarse) in [("fine", false), ("coarse", true)] {
                view.set_coarse(coarse);
                for kind in KINDS {
                    view.set_kind(kind.into());
                    let group = kind.ends_with("-group");
                    let checkbox = kind.starts_with("checkbox");
                    for (size, font, height) in [
                        (ControlSize::S, 12.0, 14.0),
                        (ControlSize::M, 14.0, 16.0),
                        (ControlSize::L, 16.0, 18.0),
                        (ControlSize::Xl, 18.0, 20.0),
                    ] {
                        view.set_size(size);
                        view.set_checked(false);
                        view.set_mixed(false);
                        view.set_invalid(false);
                        view.set_disabled(false);
                        view.set_read_only(false);
                        view.set_emphasized(false);
                        set_palette(view, false, None);
                        let shape =
                            geometry(&snapshot(view)?, kind, font, height, coarse, dark, rtl);
                        for state in CASES
                            .into_iter()
                            .filter(|state| checkbox || !state.starts_with("mixed"))
                        {
                            let checked = state.starts_with("on")
                                || matches!(state, "emphasized" | "mixed-on");
                            let mixed = state.starts_with("mixed");
                            let invalid = state.contains("invalid");
                            let disabled = state.contains("disabled");
                            let selected = checked || mixed;
                            let case =
                                format!("{scheme}-{direction}-{pointer}-{kind}-{size:?}-{state}");
                            view.set_checked(checked);
                            view.set_mixed(mixed);
                            view.set_invalid(invalid);
                            view.set_disabled(disabled);
                            view.set_read_only(state.contains("read-only"));
                            view.set_emphasized(state == "emphasized");
                            set_palette(view, false, None);
                            let ordinary = snapshot(view)?;
                            let preferred_height = view.get_content_height();
                            let bg = if dark { 0x202020 } else { 0xf1f1f1 };
                            let painted = Rect {
                                x0: 12,
                                y0: 12,
                                x1: 196,
                                y1: 348,
                            };
                            let end = painted
                                .rows(&ordinary)
                                .rposition(|row| row.iter().any(|pixel| rgb(pixel) != bg))
                                .expect("visible row")
                                + 13;
                            let label = Rect {
                                x0: if rtl { 12 } else { shape.x1 + 2 },
                                y0: shape.y0.saturating_sub(5),
                                x1: if rtl { shape.x0 - 2 } else { 196 },
                                y1: shape.y1 + 7,
                            };
                            let help = Rect {
                                x0: 12,
                                y0: end - 16,
                                x1: 196,
                                y1: end,
                            };
                            let caption = Rect {
                                x0: 12,
                                y0: 12,
                                x1: 196,
                                y1: shape.y0.saturating_sub(5),
                            };
                            set_palette(view, true, None);
                            let full = snapshot(view)?;
                            let edge_or_fill = expected_shape(kind, selected, invalid, disabled);
                            let label_color = if disabled { GRAY_TEXT } else { CANVAS_TEXT };
                            let help_color = if disabled {
                                GRAY_TEXT
                            } else if invalid {
                                MARK
                            } else {
                                CANVAS_TEXT
                            };
                            shape.assert_paint(&full, edge_or_fill, "indicator state", &case);
                            let contrasting_color = if checkbox {
                                if selected {
                                    HIGHLIGHT_TEXT
                                } else {
                                    CANVAS
                                }
                            } else {
                                surface
                            };
                            if checkbox && selected {
                                shape.assert_text(
                                    &full,
                                    contrasting_color,
                                    edge_or_fill,
                                    "checkbox glyph",
                                    &case,
                                );
                            } else {
                                shape.assert_paint(&full, contrasting_color, "surface", &case);
                            }
                            if kind == "switch" && !selected {
                                let thumb = if disabled {
                                    GRAY_TEXT
                                } else if dark {
                                    0xdbdbdb
                                } else {
                                    0x292929
                                };
                                shape.assert_paint(&full, thumb, "off thumb", &case);
                            }
                            for color in [
                                CANVAS,
                                CANVAS_TEXT,
                                BUTTON_BORDER,
                                HIGHLIGHT,
                                HIGHLIGHT_TEXT,
                                GRAY_TEXT,
                                MARK,
                                BUTTON_TEXT,
                            ] {
                                if color != edge_or_fill && color != contrasting_color {
                                    assert_eq!(
                                        shape.count(&full, color),
                                        0,
                                        "{case}: unexpected indicator role #{color:06x}"
                                    );
                                }
                            }
                            label.assert_text(&full, label_color, bg, "option label", &case);
                            help.assert_text(&full, help_color, bg, "help", &case);
                            if group {
                                caption.assert_text(&full, CANVAS_TEXT, bg, "group caption", &case);
                            }

                            set_palette(view, true, Some(0));
                            let empty = snapshot(view)?;
                            assert!(
                                ordinary.as_bytes() == empty.as_bytes(),
                                "{case}: empty palette changed the ordinary frame"
                            );
                            let mut missing_roles = vec![edge_or_fill, label_color, help_color];
                            if checkbox {
                                missing_roles.push(contrasting_color);
                            }
                            if group {
                                missing_roles.push(CANVAS_TEXT);
                            }
                            missing_roles.sort_unstable();
                            missing_roles.dedup();
                            for role in &missing_roles {
                                set_palette(view, true, Some(*role));
                                let partial = snapshot(view)?;
                                let missing_shape = *role == edge_or_fill
                                    || (checkbox && *role == contrasting_color);
                                for (region, missing, name) in [
                                    (shape, missing_shape, "indicator"),
                                    (label, *role == label_color, "label"),
                                    (help, *role == help_color, "help"),
                                ] {
                                    if missing {
                                        region.assert_equal(&partial, &ordinary, name, &case);
                                    } else {
                                        region.assert_equal(&partial, &full, name, &case);
                                    }
                                }
                                if group {
                                    caption.assert_equal(
                                        &partial,
                                        if *role == CANVAS_TEXT {
                                            &ordinary
                                        } else {
                                            &full
                                        },
                                        "caption",
                                        &case,
                                    );
                                }
                            }
                            set_palette(view, true, None);
                            let restored = snapshot(view)?;
                            assert!(
                                full.as_bytes() == restored.as_bytes(),
                                "{case}: palette did not restore"
                            );
                            set_palette(view, false, None);
                            let deactivated = snapshot(view)?;
                            assert!(
                                ordinary.as_bytes() == deactivated.as_bytes(),
                                "{case}: deactivation changed the ordinary frame"
                            );
                            assert_eq!(
                                (view.get_checked(), view.get_mixed(), view.get_changes()),
                                (checked, mixed, 0),
                                "{case}: paint mutated selection"
                            );
                            assert_eq!(
                                preferred_height,
                                view.get_content_height(),
                                "{case}: paint changed bounds"
                            );
                            report.push_str(&format!("{scheme}\t{direction}\t{pointer}\t{kind}\t{size:?}\t{state}\t{edge_or_fill:06x}\t{label_color:06x}\t{help_color:06x}\t{}\t{}\n",
                                if group { "f8efc0" } else { "-" }, missing_roles.len()));
                            if size == ControlSize::M && state == "on-invalid" {
                                for (mode, frame) in [("ordinary", ordinary), ("full", full)] {
                                    fs::write(
                                        directory.join(format!("{case}-{mode}.rgba")),
                                        frame.as_bytes(),
                                    )
                                    .expect("save example frame");
                                }
                            }
                        }
                    }
                }
            }
        }
    }
    fs::write(directory.join("system-palette.tsv"), report)
        .expect("save palette verification report");
    println!("Verified 1920 native system-palette states including single missing roles and restoration.");
    Ok(())
}
