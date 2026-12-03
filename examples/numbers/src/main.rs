slint::include_modules!();

#[cfg(feature = "fixture")]
mod fixture;
#[cfg(feature = "winit-repeat-probe")]
mod stepper_winit;

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let frameless = std::env::args_os().any(|flag| flag == "--frameless");
    #[cfg(feature = "fixture")]
    let mut args = std::env::args_os().skip(1);
    #[cfg(feature = "fixture")]
    let mode = args.next();
    #[cfg(feature = "fixture")]
    if mode.as_deref().is_some_and(|arg| arg == "--isolated") {
        let destination = args.next().expect("fixture output directory");
        let mut options = i_slint_backend_testing::TestingBackendOptions::default();
        options.mock_time = true;
        options.renderer_name = Some("software".into());
        slint::platform::set_platform(Box::new(i_slint_backend_testing::TestingBackend::new(
            options,
        )))?;
        return fixture::isolated(destination.into());
    }
    slint::BackendSelector::new()
        .backend_name("winit".into())
        .renderer_name("software".into())
        .select()?;
    #[cfg(feature = "winit-repeat-probe")]
    if mode
        .as_deref()
        .is_some_and(|arg| arg == "--stepper-repeat-winit")
    {
        let log = args.next().expect("winit repeat log");
        return stepper_winit::run(log.into());
    }
    #[cfg(feature = "fixture")]
    if mode.as_deref().is_some_and(|arg| arg == "--capture") {
        let destination = args.next().expect("fixture output directory");
        return fixture::windowed(destination.into(), frameless);
    }
    use slint::ComponentHandle;
    let app = NumbersExample::new()?;
    app.set_frameless(frameless);
    app.run()?;
    Ok(())
}
