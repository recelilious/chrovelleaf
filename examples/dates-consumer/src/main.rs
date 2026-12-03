slint::include_modules!();

#[cfg(feature = "fixture")]
mod fixture;

fn main() -> Result<(), slint::PlatformError> {
    #[cfg(feature = "fixture")]
    {
        let mut args = std::env::args_os().skip(1);
        let mode = args.next();
        match mode.as_deref().and_then(std::ffi::OsStr::to_str) {
            Some(mode @ ("--isolated" | "--popup-times-isolated")) => {
                let output = args.next().map(std::path::PathBuf::from);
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
                if mode == "--popup-times-isolated" {
                    fixture::popup_times::verify(&app, output.as_deref(), true);
                } else {
                    fixture::verify(&app, output.as_deref(), true);
                }
                return Ok(());
            }
            Some(mode @ ("--fixture" | "--popup-times")) => {
                let output = args.next().expect("output directory");
                let verify = if mode == "--popup-times" {
                    fixture::popup_times::verify
                } else {
                    fixture::verify
                };
                return fixture::run_windowed(DatesExample::new()?, output.into(), verify);
            }
            _ => {}
        }
    }
    DatesExample::new()?.run()
}
