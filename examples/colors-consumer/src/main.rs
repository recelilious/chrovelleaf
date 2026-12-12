use slint::ComponentHandle;
use std::{env, path::PathBuf, time::Duration};

mod area_gradients;
mod fixture;
mod swatch_names;
mod swatch_picker;
mod wheel_ramp;

slint::include_modules!();

fn main() -> Result<(), slint::PlatformError> {
    let mut arguments = env::args().skip(1).peekable();
    let frameless = arguments.peek().is_some_and(|arg| arg == "--frameless");
    if frameless {
        arguments.next();
    }
    if env::var_os("SLINT_BACKEND").is_none() {
        env::set_var("SLINT_BACKEND", "winit-software");
    }
    if arguments.peek().is_some_and(|arg| arg == "--swatch-names") {
        arguments.next();
        let plan = PathBuf::from(arguments.next().expect("swatch name case plan"));
        let request = PathBuf::from(arguments.next().expect("swatch name stage file"));
        return swatch_names::run(&plan, &request, frameless);
    }
    if arguments.peek().is_some_and(|arg| arg == "--swatch-picker") {
        arguments.next();
        let plan = PathBuf::from(arguments.next().expect("swatch keyboard case plan"));
        let output = PathBuf::from(arguments.next().expect("swatch keyboard output"));
        return swatch_picker::run(&plan, &output, frameless);
    }
    if arguments
        .peek()
        .is_some_and(|arg| arg.starts_with("--area-gradient-"))
    {
        return area_gradients::run(arguments, frameless);
    }
    if arguments
        .peek()
        .is_some_and(|arg| arg == "--wheel-ramp-matrix")
    {
        arguments.next();
        let directory = PathBuf::from(arguments.next().expect("wheel ramp output directory"));
        wheel_ramp::matrix(&directory, frameless);
        return Ok(());
    }
    if arguments.peek().is_some_and(|arg| arg == "--wheel-ramp") {
        arguments.next();
        let directory = PathBuf::from(arguments.next().expect("wheel ramp output directory"));
        let theme = arguments.next().expect("light or dark wheel ramp");
        assert!(matches!(theme.as_str(), "light" | "dark"));
        return wheel_ramp::run(&directory, theme == "dark", frameless);
    }
    let capture = match arguments.next().as_deref() {
        Some("--capture") => Some((
            PathBuf::from(arguments.next().expect("capture output directory")),
            arguments
                .next()
                .expect("light, dark, rtl or disabled profile"),
        )),
        None => None,
        Some(other) => panic!("unknown option {other}"),
    };
    let window = ColorsWindow::new()?;
    window.set_frameless(frameless);
    if let Some((directory, profile)) = capture {
        assert!(matches!(
            profile.as_str(),
            "light" | "dark" | "rtl" | "disabled"
        ));
        std::fs::create_dir_all(&directory).unwrap();
        window.set_dark(profile == "dark");
        window.set_rtl(profile == "rtl");
        window.set_controls_enabled(profile != "disabled");
        window.set_reduced_motion(true);
        let handle = window.as_weak();
        slint::Timer::single_shot(Duration::from_millis(360), move || {
            let window = handle.upgrade().unwrap();
            fixture::verify(&window, &directory, &profile);
            if profile == "disabled" {
                slint::quit_event_loop().unwrap();
            } else {
                let next = window.as_weak();
                slint::Timer::single_shot(Duration::from_millis(40), move || {
                    let window = next.upgrade().unwrap();
                    fixture::verify_field_host_update(&window);
                    fixture::prepare_fractional_regressions(&window);
                    let fractional = window.as_weak();
                    slint::Timer::single_shot(Duration::from_millis(40), move || {
                        fixture::verify_fractional_regressions(&fractional.upgrade().unwrap());
                        println!("fixture: color fractional regressions passed");
                        slint::quit_event_loop().unwrap();
                    });
                });
            }
        });
    }
    window.run()
}
