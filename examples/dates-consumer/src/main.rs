slint::include_modules!();

#[cfg(feature = "fixture")]
mod fixture;

fn main() -> Result<(), slint::PlatformError> {
    #[cfg(feature = "fixture")]
    {
        let mut args = std::env::args_os().skip(1);
        match args.next().as_deref().and_then(std::ffi::OsStr::to_str) {
            Some("--isolated") => {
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
                fixture::verify(&app, output.as_deref(), true);
                return Ok(());
            }
            Some("--fixture") => {
                let output = args.next().expect("output directory");
                return fixture::run_windowed(DatesExample::new()?, output.into());
            }
            _ => {}
        }
    }
    DatesExample::new()?.run()
}
