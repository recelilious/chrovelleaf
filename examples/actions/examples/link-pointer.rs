// SPDX-License-Identifier: Apache-2.0

use slint::platform::{Key, PointerEventButton, WindowEvent};
use slint::{ComponentHandle, LogicalPosition, LogicalSize, Window};
use std::{cell::RefCell, error::Error, rc::Rc, time::Duration};

slint::include_modules!();

struct Sample {
    name: &'static str,
    position: (f32, f32),
    target: Option<&'static str>,
    enabled: bool,
}

struct Gesture {
    name: &'static str,
    button: PointerEventButton,
    held: Option<Key>,
    released_early: bool,
    outside: bool,
    modifiers: &'static str,
}

fn key(window: &Window, key: Key, down: bool) {
    let text = char::from(key).into();
    window.dispatch_event(if down {
        WindowEvent::KeyPressed { text }
    } else {
        WindowEvent::KeyReleased { text }
    });
}

fn verify(ui: &LinkPointerWindow, events: &RefCell<Vec<String>>) {
    use PointerEventButton::{Left, Middle, Right};
    let samples = [
        Sample {
            name: "inline-route",
            position: (82., 34.),
            target: Some(""),
            enabled: true,
        },
        Sample {
            name: "standalone-route",
            position: (82., 74.),
            target: Some(""),
            enabled: true,
        },
        Sample {
            name: "inline-action",
            position: (82., 114.),
            target: None,
            enabled: true,
        },
        Sample {
            name: "standalone-action",
            position: (82., 154.),
            target: None,
            enabled: true,
        },
        Sample {
            name: "disabled-link",
            position: (82., 194.),
            target: Some(""),
            enabled: false,
        },
        Sample {
            name: "button",
            position: (82., 235.),
            target: Some("_blank"),
            enabled: true,
        },
        Sample {
            name: "disabled-button",
            position: (258., 235.),
            target: Some(""),
            enabled: false,
        },
        Sample {
            name: "current-button",
            position: (82., 275.),
            target: Some("_self"),
            enabled: true,
        },
    ];
    let gestures = [
        Gesture {
            name: "primary",
            button: Left,
            held: None,
            released_early: false,
            outside: false,
            modifiers: "",
        },
        Gesture {
            name: "control",
            button: Left,
            held: Some(Key::Control),
            released_early: false,
            outside: false,
            modifiers: "C",
        },
        Gesture {
            name: "shift",
            button: Left,
            held: Some(Key::Shift),
            released_early: false,
            outside: false,
            modifiers: "S",
        },
        Gesture {
            name: "alt",
            button: Left,
            held: Some(Key::Alt),
            released_early: false,
            outside: false,
            modifiers: "A",
        },
        Gesture {
            name: "meta",
            button: Left,
            held: Some(Key::Meta),
            released_early: false,
            outside: false,
            modifiers: "M",
        },
        Gesture {
            name: "control-released",
            button: Left,
            held: Some(Key::Control),
            released_early: true,
            outside: false,
            modifiers: "",
        },
        Gesture {
            name: "middle",
            button: Middle,
            held: None,
            released_early: false,
            outside: false,
            modifiers: "",
        },
        Gesture {
            name: "secondary",
            button: Right,
            held: None,
            released_early: false,
            outside: false,
            modifiers: "",
        },
        Gesture {
            name: "release-outside",
            button: Left,
            held: None,
            released_early: false,
            outside: true,
            modifiers: "",
        },
    ];
    let window = ui.window();
    window.dispatch_event(WindowEvent::WindowActiveChanged(true));
    for sample in samples {
        for gesture in &gestures {
            let position = LogicalPosition::new(sample.position.0, sample.position.1);
            window.dispatch_event(WindowEvent::PointerMoved { position });
            if let Some(held) = gesture.held {
                key(window, held, true);
            }
            let button = gesture.button;
            window.dispatch_event(WindowEvent::PointerPressed { position, button });
            assert!(
                events.borrow().is_empty(),
                "{}/{}: premature callback",
                sample.name,
                gesture.name
            );
            if gesture.released_early {
                key(window, gesture.held.unwrap(), false);
            }
            let position = if gesture.outside {
                let position = LogicalPosition::new(334., 14.);
                window.dispatch_event(WindowEvent::PointerMoved { position });
                position
            } else {
                position
            };
            window.dispatch_event(WindowEvent::PointerReleased { position, button });
            if let Some(held) = gesture.held.filter(|_| !gesture.released_early) {
                key(window, held, false);
            }

            let mut expected = Vec::new();
            if sample.enabled && !gesture.outside && button == Left {
                if let Some(target) = sample.target {
                    expected.push(format!(
                        "route|#{}|{target}|{}",
                        sample.name, gesture.modifiers
                    ));
                }
                expected.push(format!("activate|{}", sample.name));
            }
            let captured = events.take();
            println!("{}\t{}\t{}", sample.name, gesture.name, captured.join(";"));
            assert_eq!(captured, expected, "{}/{}", sample.name, gesture.name);
        }
    }
}

fn main() -> Result<(), Box<dyn Error>> {
    let report_panic = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        report_panic(info);
        std::process::exit(1);
    }));
    let ui = LinkPointerWindow::new()?;
    ui.set_frameless(cfg!(target_os = "linux"));
    ui.window().set_size(LogicalSize::new(360., 300.));
    let events = Rc::new(RefCell::new(Vec::new()));
    let routes = events.clone();
    ui.on_host_route(move |href, target, keys| {
        let modifiers = [
            (keys.control, "C"),
            (keys.shift, "S"),
            (keys.alt, "A"),
            (keys.meta, "M"),
        ]
        .into_iter()
        .filter_map(|(pressed, name)| pressed.then_some(name))
        .collect::<String>();
        routes
            .borrow_mut()
            .push(format!("route|{href}|{target}|{modifiers}"));
    });
    let activations = events.clone();
    ui.on_host_activate(move |name| activations.borrow_mut().push(format!("activate|{name}")));
    let weak = ui.as_weak();
    // Leave the window up long enough for the WSLg software-frame receipt.
    slint::Timer::single_shot(Duration::from_secs(4), move || {
        let ui = weak.unwrap();
        println!(
            "scale={} frameless={}",
            ui.window().scale_factor(),
            ui.get_frameless()
        );
        verify(&ui, &events);
        println!("all 72 native pointer cases passed");
        slint::quit_event_loop().unwrap();
    });
    ui.run()?;
    Ok(())
}
