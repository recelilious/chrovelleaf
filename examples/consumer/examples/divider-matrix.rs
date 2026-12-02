use std::{
    error::Error,
    fs,
    path::{Path, PathBuf},
    time::Duration,
};

slint::include_modules!();

fn capture(window: &DividerMatrix, output: &Path) -> Result<(), Box<dyn Error>> {
    fs::create_dir_all(output)?;
    for (theme, dark) in [("light", false), ("dark", true)] {
        window.global::<ChrovelleafTheme>().set_dark(dark);
        let snapshot = window.window().take_snapshot()?;
        if (snapshot.width(), snapshot.height()) != (1800, 1360) {
            return Err(format!(
                "set SLINT_SCALE_FACTOR=2 (got {}x{})",
                snapshot.width(),
                snapshot.height()
            )
            .into());
        }
        fs::write(
            output.join(format!("divider-{theme}.rgba")),
            snapshot.as_bytes(),
        )?;
    }
    Ok(())
}

fn verify_tab_order(matrix: &DividerMatrix) -> Result<(), &'static str> {
    use slint::platform::{Key, WindowEvent};

    let window = matrix.window();
    matrix.invoke_focus_before();
    if !matrix.get_before_focused() {
        return Err("could not focus the first button");
    }

    window.dispatch_event(WindowEvent::KeyPressed {
        text: Key::Tab.into(),
    });
    window.dispatch_event(WindowEvent::KeyReleased {
        text: Key::Tab.into(),
    });
    if !matrix.get_after_focused() {
        return Err("Tab did not skip the Divider");
    }

    window.dispatch_event(WindowEvent::KeyPressed {
        text: Key::Shift.into(),
    });
    window.dispatch_event(WindowEvent::KeyPressed {
        text: Key::Tab.into(),
    });
    window.dispatch_event(WindowEvent::KeyReleased {
        text: Key::Tab.into(),
    });
    window.dispatch_event(WindowEvent::KeyReleased {
        text: Key::Shift.into(),
    });
    if !matrix.get_before_focused() {
        return Err("Shift+Tab did not skip the Divider");
    }
    Ok(())
}

fn main() -> Result<(), Box<dyn Error>> {
    slint::BackendSelector::new()
        .backend_name("winit".into())
        .renderer_name("software".into())
        .select()?;
    let mut args = std::env::args_os().skip(1);
    let output = args
        .next()
        .ok_or("pass an output directory, --smoke DIR, or --probe")?;
    let smoke = output == "--smoke";
    let output = if smoke {
        args.next()
            .ok_or("pass an output directory after --smoke")?
    } else {
        output
    };
    let matrix = DividerMatrix::new()?;
    if output == "--probe" || output == "--probe-frameless" {
        matrix.set_frameless(output == "--probe-frameless");
        slint::Timer::single_shot(Duration::from_secs(20), || {
            slint::quit_event_loop().expect("quit the accessibility probe")
        });
        matrix.run()?;
        return Ok(());
    }

    let output = PathBuf::from(output);
    let weak = matrix.as_weak();
    let (sender, receiver) = std::sync::mpsc::channel();
    slint::Timer::single_shot(Duration::from_millis(100), move || {
        let window = weak.unwrap();
        let result = capture(&window, &output).and_then(|()| Ok(verify_tab_order(&window)?));
        let captured = result.is_ok();
        sender.send(result).expect("send capture result");
        if smoke && captured {
            // Keep the rendered window mapped for the protocol probe.
            slint::Timer::single_shot(Duration::from_secs(3), || {
                slint::quit_event_loop().expect("quit the matrix smoke")
            });
        } else {
            slint::quit_event_loop().expect("quit the native capture");
        }
    });
    matrix.run()?;
    receiver.recv()?
}
