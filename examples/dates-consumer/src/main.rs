slint::include_modules!();

#[cfg(feature = "fixture")]
mod fixture;

fn main() -> Result<(), slint::PlatformError> {
    #[cfg(feature = "fixture")]
    {
        let mut args = std::env::args_os().skip(1);
        let mode = args.next();
        if let Some(mode) = mode.as_deref().and_then(std::ffi::OsStr::to_str) {
            if mode == "--picker-clock-feedback" {
                let output = args
                    .next()
                    .map(std::path::PathBuf::from)
                    .expect("output directory");
                let profile = args.next().unwrap().into_string().unwrap();
                return fixture::picker_clock_feedback::run(output, &profile);
            }
            if matches!(
                mode,
                "--picker-clock-viewport" | "--picker-clock-viewport-isolated"
            ) {
                let output = args
                    .next()
                    .map(std::path::PathBuf::from)
                    .expect("output directory");
                let profile = args
                    .next()
                    .map(|value| value.into_string().expect("viewport profile"));
                return fixture::picker_clock_viewport::run(
                    output,
                    mode.ends_with("isolated"),
                    profile.as_deref(),
                );
            }
            let verify: Option<fn(&DatesExample, Option<&std::path::Path>, bool)> = match mode {
                "--fixture" | "--isolated" => Some(fixture::verify),
                "--popup-times" | "--popup-times-isolated" => Some(fixture::popup_times::verify),
                "--picker-bounds" | "--picker-bounds-isolated" => {
                    Some(fixture::picker_bounds::verify)
                }
                "--picker-validation-timing" | "--picker-validation-timing-isolated" => {
                    Some(fixture::picker_validation_timing::verify)
                }
                _ => None,
            };
            if let Some(verify) = verify {
                let output = args.next().map(std::path::PathBuf::from);
                if mode.ends_with("isolated") {
                    let options = i_slint_backend_testing::TestingBackendOptions {
                        mock_time: true,
                        renderer_name: output.as_ref().map(|_| "software".into()),
                        ..Default::default()
                    };
                    slint::platform::set_platform(Box::new(
                        i_slint_backend_testing::TestingBackend::new(options),
                    ))
                    .expect("initialize the isolated fixture backend");
                    let app = DatesExample::new()?;
                    app.show()?;
                    verify(&app, output.as_deref(), true);
                    return Ok(());
                }
                return fixture::run_windowed(
                    DatesExample::new()?,
                    output.expect("output directory"),
                    verify,
                );
            }
        }
    }
    DatesExample::new()?.run()
}
