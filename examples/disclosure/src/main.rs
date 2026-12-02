use slint::{ComponentHandle, Timer};
use std::path::PathBuf;
use std::time::Duration;

slint::include_modules!();
mod accordion_parts;
mod trace;

fn main() -> Result<(), slint::PlatformError> {
    let mut args = std::env::args_os().skip(1);
    let Some(mode) = args.next() else {
        return Example::new()?.run();
    };
    if mode == "--headless" {
        i_slint_backend_testing::init_no_event_loop();
        trace::run(true, None);
        return Ok(());
    }
    if mode == "--accordion-parts" {
        let output = args
            .next()
            .map(PathBuf::from)
            .expect("supply an output directory");
        return accordion_parts::run(output);
    }
    assert_eq!(
        mode, "--trace",
        "use --headless, --trace [output-directory], or --accordion-parts <output-directory>"
    );
    let output = args.next().map(PathBuf::from);
    let app = Example::new()?;
    app.show()?;
    let weak = app.as_weak();
    Timer::single_shot(Duration::from_millis(550), move || {
        slint::invoke_from_event_loop(move || {
            trace::run(false, output.as_deref());
            weak.unwrap().hide().unwrap();
            slint::quit_event_loop().unwrap();
        })
        .unwrap();
    });
    slint::run_event_loop()
}
