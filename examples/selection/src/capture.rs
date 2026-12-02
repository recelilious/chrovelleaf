use slint::platform::{update_timers_and_animations, Key, PointerEventButton, WindowEvent};
use slint::{ComponentHandle, LogicalPosition, LogicalSize};
use std::fs;
use std::path::Path;
use std::time::{Duration, Instant};

use crate::{ControlSize, SelectionSample};

fn dispatch(sample: &SelectionSample, event: WindowEvent) {
    sample.window().dispatch_event(event);
    update_timers_and_animations();
}

fn save(sample: &SelectionSample, path: &Path) -> Result<(), slint::PlatformError> {
    let snapshot = sample.window().take_snapshot()?;
    assert_eq!((snapshot.width(), snapshot.height()), (320, 96));
    let mut crop = Vec::with_capacity(48 * 36 * 4);
    for y in 30..66 {
        let start = (y * 320 + 136) * 4;
        crop.extend_from_slice(&snapshot.as_bytes()[start..start + 48 * 4]);
    }
    fs::write(path, crop).unwrap();
    Ok(())
}

pub fn run(directory: &Path) -> Result<(), slint::PlatformError> {
    fs::create_dir_all(directory).unwrap();
    let sample = SelectionSample::new()?;
    sample.show()?;
    dispatch(
        &sample,
        WindowEvent::ScaleFactorChanged { scale_factor: 1.0 },
    );
    dispatch(
        &sample,
        WindowEvent::Resized {
            size: LogicalSize::new(320.0, 96.0),
        },
    );
    dispatch(&sample, WindowEvent::WindowActiveChanged(true));
    let start = LogicalPosition::new(1.0, 1.0);
    let exit = LogicalPosition::new(1.0, 94.0);

    let sizes = [
        ("S", ControlSize::S, 14.0, 12.0, 16.0),
        ("M", ControlSize::M, 16.0, 14.0, 18.0),
        ("L", ControlSize::L, 18.0, 16.0, 20.0),
        ("XL", ControlSize::Xl, 20.0, 18.0, 22.0),
    ];
    let resting = [
        "off",
        "on",
        "emphasized",
        "mixed",
        "invalid",
        "on-invalid",
        "disabled",
        "on-disabled",
    ];
    let interactive = ["focus", "hover", "on-hover", "pressed", "on-pressed"];
    for (theme, dark) in [("light", false), ("dark", true)] {
        sample.set_dark(dark);
        for (direction, rtl) in [("ltr", false), ("rtl", true)] {
            sample.set_right_to_left(rtl);
            let label = LogicalPosition::new(if rtl { 112.0 } else { 208.0 }, 48.0);
            for kind in ["checkbox", "switch", "radio"] {
                sample.set_kind(kind.into());
                for (size_name, size, mark, font, line) in sizes {
                    sample.set_size(size);
                    sample.set_mark_width(if kind == "switch" {
                        26.0 * font / 14.0
                    } else {
                        mark
                    });
                    sample.set_line_height(line);
                    let states = resting
                        .into_iter()
                        .chain(interactive.into_iter().filter(|_| size_name == "M"));
                    for state in states {
                        if state == "mixed" && kind != "checkbox" {
                            continue;
                        }
                        sample.set_state(state.into());
                        sample.invoke_start_focus();
                        dispatch(&sample, WindowEvent::PointerMoved { position: start });
                        if state == "focus" {
                            dispatch(
                                &sample,
                                WindowEvent::KeyPressed {
                                    text: Key::Tab.into(),
                                },
                            );
                        }
                        if state.ends_with("hover") || state.ends_with("pressed") {
                            dispatch(&sample, WindowEvent::PointerMoved { position: label });
                        }
                        if state.ends_with("pressed") {
                            dispatch(
                                &sample,
                                WindowEvent::PointerPressed {
                                    position: label,
                                    button: PointerEventButton::Left,
                                },
                            );
                        }
                        save(
                            &sample,
                            &directory.join(format!(
                                "{theme}-{direction}-{kind}-{size_name}-{state}.rgba"
                            )),
                        )?;
                        if state.ends_with("pressed") {
                            dispatch(&sample, WindowEvent::PointerMoved { position: exit });
                            dispatch(
                                &sample,
                                WindowEvent::PointerReleased {
                                    position: exit,
                                    button: PointerEventButton::Left,
                                },
                            );
                        }
                    }
                }
            }
        }
    }
    motion(&sample, directory)?;
    sample.hide()?;
    println!("Saved 48×36 RGBA indicator crops using winit and the software renderer.");
    Ok(())
}

fn motion(sample: &SelectionSample, directory: &Path) -> Result<(), slint::PlatformError> {
    sample.set_kind("switch".into());
    sample.set_size(ControlSize::M);
    sample.set_line_height(18.0);
    sample.set_mark_width(26.0);
    sample.set_state("off".into());
    sample.set_dark(false);
    sample.set_live(true);
    sample.invoke_start_focus();
    let mut timing = String::from("direction\tpreference\tstep\telapsed-ms\n");
    for (direction, rtl) in [("ltr", false), ("rtl", true)] {
        for (preference, reduce) in [("no-preference", false), ("reduce", true)] {
            sample.set_reduced_motion(reduce);
            sample.set_right_to_left(rtl);
            sample.set_live_checked(false);
            let file =
                |step| directory.join(format!("motion-{direction}-{preference}-{step}.rgba"));
            sample.window().take_snapshot()?;
            std::thread::sleep(Duration::from_millis(170));
            update_timers_and_animations();
            save(sample, &file("off"))?;
            sample.set_live_checked(true);
            let mut start = Instant::now();
            sample.window().take_snapshot()?;
            std::thread::sleep(Duration::from_millis(50));
            update_timers_and_animations();
            save(sample, &file("moving"))?;
            timing.push_str(&format!(
                "{direction}\t{preference}\tmoving\t{}\n",
                start.elapsed().as_millis()
            ));
            sample.set_live_checked(false);
            start = Instant::now();
            sample.window().take_snapshot()?;
            std::thread::sleep(Duration::from_millis(50));
            update_timers_and_animations();
            save(sample, &file("reversing"))?;
            timing.push_str(&format!(
                "{direction}\t{preference}\treversing\t{}\n",
                start.elapsed().as_millis()
            ));
            std::thread::sleep(Duration::from_millis(170));
            update_timers_and_animations();
            save(sample, &file("settled"))?;
            assert!(
                fs::read(file("off")).unwrap() == fs::read(file("settled")).unwrap(),
                "{direction} {preference} did not return to the starting frame"
            );
            if reduce {
                assert!(
                    fs::read(file("reversing")).unwrap() == fs::read(file("off")).unwrap(),
                    "{direction} still animated with reduced motion"
                );
            }
        }
    }
    fs::write(directory.join("motion.tsv"), timing).unwrap();
    Ok(())
}
