slint::include_modules!();

#[cfg(feature = "fixture")]
mod fixture;

fn main() -> Result<(), Box<dyn std::error::Error>> {
    #[cfg(feature = "fixture")]
    let mut args = std::env::args_os().skip(1);
    #[cfg(feature = "fixture")]
    let mode = args.next();
    #[cfg(feature = "fixture")]
    if mode.as_deref().is_some_and(|arg| arg == "--isolated") {
        let destination = args.next().expect("fixture output directory");
        i_slint_backend_testing::init_no_event_loop();
        return fixture::isolated(destination.into());
    }
    slint::BackendSelector::new()
        .backend_name("winit".into())
        .renderer_name("software".into())
        .select()?;
    #[cfg(feature = "fixture")]
    if mode.as_deref().is_some_and(|arg| arg == "--capture") {
        let destination = args.next().expect("fixture output directory");
        return fixture::windowed(destination.into());
    }
    use slint::ComponentHandle;
    NumbersExample::new()?.run()?;
    Ok(())
}
