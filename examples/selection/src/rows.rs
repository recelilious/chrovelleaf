use slint::platform::{update_timers_and_animations, WindowEvent};
use slint::{ComponentHandle, LogicalSize};
use std::{fs, path::Path};

use crate::{palette, ChrovelleafTheme, SelectionRows};

pub fn provider(forced: bool) -> Result<(), slint::PlatformError> {
    let view = SelectionRows::new()?;
    view.set_frameless(cfg!(target_os = "linux"));
    view.set_profile("provider".into());
    if forced {
        view.global::<ChrovelleafTheme>()
            .set_system_preferences(palette::preferences(true, None));
    }
    view.run()
}

pub fn capture(directory: &Path) -> Result<(), slint::PlatformError> {
    fs::create_dir_all(directory).expect("create capture directory");
    let view = SelectionRows::new()?;
    view.set_frameless(cfg!(target_os = "linux"));
    view.show()?;
    for scale in [1_u32, 2] {
        view.window()
            .dispatch_event(WindowEvent::ScaleFactorChanged {
                scale_factor: scale as f32,
            });
        view.window().dispatch_event(WindowEvent::Resized {
            size: LogicalSize::new(240.0, 540.0),
        });
        for (density, coarse) in [("fine", false), ("coarse", true)] {
            view.set_coarse(coarse);
            for (theme, dark) in [("light", false), ("dark", true)] {
                view.set_dark(dark);
                for (direction, rtl) in [("ltr", false), ("rtl", true)] {
                    view.set_rtl(rtl);
                    for column in [144_u32, 208] {
                        view.set_column_width(column as f32);
                        for kind in [
                            "checkbox",
                            "switch",
                            "radio",
                            "checkbox-group",
                            "radio-group",
                        ] {
                            view.set_profile(kind.into());
                            update_timers_and_animations();
                            let snapshot = view.window().take_snapshot()?;
                            let width = (column + 16) * scale;
                            let height = (view.get_row_height() * scale as f32).ceil() as u32;
                            assert_eq!(
                                (snapshot.width(), snapshot.height()),
                                (240 * scale, 540 * scale)
                            );
                            assert!(height <= snapshot.height());
                            let bytes = snapshot.as_bytes();
                            let mut crop = Vec::with_capacity((width * height * 4) as usize);
                            for y in 0..height {
                                let start = (y * snapshot.width() * 4) as usize;
                                crop.extend_from_slice(&bytes[start..start + width as usize * 4]);
                            }
                            let key =
                                format!("{scale}-{density}-{theme}-{direction}-{column}-{kind}");
                            fs::write(directory.join(format!("{key}.{width}x{height}.rgba")), crop)
                                .expect("write full row capture");
                        }
                    }
                }
            }
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use i_slint_backend_testing::{init_no_event_loop, mock_elapsed_time, ElementHandle};
    use slint::{platform::PointerEventButton, LogicalPosition};
    use std::time::Duration;

    #[test]
    fn wrapped_label_keeps_the_mark_at_the_first_line_and_activates_on_later_lines() {
        init_no_event_loop();
        for rtl in [false, true] {
            let view = SelectionRows::new().unwrap();
            view.set_profile("checkbox".into());
            view.set_rtl(rtl);
            view.show().unwrap();
            mock_elapsed_time(Duration::ZERO);
            let label = ElementHandle::find_by_element_id(&view, "SelectionControl::label-text")
                .next()
                .unwrap();
            let mark = ElementHandle::find_by_element_id(&view, "SelectionControl::face")
                .next()
                .unwrap();
            let height = label.size().height;
            assert!(height >= 34.0);
            assert!((label.size().width - 108.0).abs() < 0.1);
            assert!((mark.absolute_position().y - label.absolute_position().y).abs() <= 2.0);
            assert_eq!(
                mark.absolute_position().x > label.absolute_position().x,
                rtl
            );
            let source = label.absolute_position();
            let click = |position| {
                let window = view.window();
                window.dispatch_event(WindowEvent::PointerPressed {
                    position,
                    button: PointerEventButton::Left,
                });
                window.dispatch_event(WindowEvent::PointerReleased {
                    position,
                    button: PointerEventButton::Left,
                });
                mock_elapsed_time(Duration::ZERO);
            };
            click(LogicalPosition::new(
                source.x + 20.0,
                source.y + height - 5.0,
            ));
            assert!(!view.get_checkbox_value());
            click(LogicalPosition::new(
                source.x + 20.0,
                source.y + height + 20.0,
            ));
            assert!(
                !view.get_checkbox_value(),
                "help must be outside the activating row"
            );
        }
    }
}
