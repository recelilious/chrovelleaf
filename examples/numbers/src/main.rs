slint::include_modules!();

#[cfg(feature = "fixture")]
mod currency;
#[cfg(feature = "fixture")]
mod fixture;
#[cfg(feature = "fixture")]
mod grouping;
#[cfg(feature = "fixture")]
mod locale;
#[cfg(feature = "winit-repeat-probe")]
mod mixed_winit;
#[cfg(feature = "fixture")]
mod range_track;
#[cfg(feature = "fixture")]
mod stepper_provider;
#[cfg(feature = "winit-repeat-probe")]
mod stepper_winit;
#[cfg(feature = "fixture")]
mod wide_integers;
#[cfg(feature = "window-input")]
mod window_input;
#[cfg(feature = "fixture")]
mod windows_focus;

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let frameless = std::env::args_os().any(|flag| flag == "--frameless");
    #[cfg(feature = "fixture")]
    let mut args = std::env::args_os().skip(1);
    #[cfg(feature = "fixture")]
    let mode = args.next();
    #[cfg(feature = "fixture")]
    if mode.as_deref().is_some_and(|arg| {
        arg == "--isolated"
            || arg == "--reentrant-outside-focus-isolated"
            || arg == "--currency-isolated"
            || arg == "--locale-isolated"
            || arg == "--locale-inventory"
            || arg == "--numeric-regressions"
            || arg == "--range-track-isolated"
    }) {
        let destination = args.next().map(Into::into);
        let mut options = i_slint_backend_testing::TestingBackendOptions::default();
        options.mock_time = true;
        options.renderer_name = Some("software".into());
        slint::platform::set_platform(Box::new(i_slint_backend_testing::TestingBackend::new(
            options,
        )))?;
        if mode
            .as_deref()
            .is_some_and(|arg| arg == "--range-track-isolated")
        {
            return range_track::run(destination, frameless, true);
        }
        if mode
            .as_deref()
            .is_some_and(|arg| arg == "--locale-inventory")
        {
            let cases: std::path::PathBuf = destination.expect("numeric locale inventory cases");
            let output = args.next().expect("numeric locale inventory receipt");
            return locale::inventory(&cases, std::path::Path::new(&output));
        }
        let destination = destination.expect("fixture output directory");
        if mode
            .as_deref()
            .is_some_and(|arg| arg == "--locale-isolated")
        {
            return locale::run(destination, frameless, true);
        }
        if mode
            .as_deref()
            .is_some_and(|arg| arg == "--numeric-regressions")
        {
            range_track::run(Some(destination.join("range-track")), frameless, true)?;
            locale::run(destination.join("numeric-locales"), frameless, true)?;
            fixture::verify_editor_key_paint()?;
            fixture::verify_numeric_sibling_paint()?;
            return currency::run(destination.join("number-field"), frameless, true);
        }
        return if mode
            .as_deref()
            .is_some_and(|arg| arg == "--currency-isolated")
        {
            currency::run(destination, frameless, true)
        } else if mode.as_deref().is_some_and(|arg| arg == "--isolated") {
            fixture::isolated(destination)
        } else {
            fixture::reentrant_outside_focus(destination, frameless, true)
        };
    }
    slint::BackendSelector::new()
        .backend_name("winit".into())
        .renderer_name("software".into())
        .select()?;
    #[cfg(feature = "fixture")]
    if mode
        .as_deref()
        .is_some_and(|arg| arg == "--desktop-system-focus" || arg == "--windows-system-focus")
    {
        let output = args.next().expect("desktop focus output directory");
        let options: Vec<_> = args.collect();
        return windows_focus::run(
            output.into(),
            options.iter().any(|arg| arg == "--dark"),
            options.iter().any(|arg| arg == "--window-input"),
            options.iter().any(|arg| arg == "--tab-blur"),
            frameless,
            options.iter().any(|arg| arg == "--opaque-blank-surface"),
        );
    }
    #[cfg(feature = "fixture")]
    if mode
        .as_deref()
        .is_some_and(|arg| arg == "--grouping-capture")
    {
        let cases = args.next().expect("numeric grouping cases");
        let destination = args.next().expect("numeric grouping output directory");
        return grouping::run(cases.into(), destination.into(), frameless);
    }
    #[cfg(feature = "fixture")]
    if mode.as_deref().is_some_and(|arg| arg == "--locale-capture") {
        let destination = args.next().expect("numeric locale output directory");
        return locale::run(destination.into(), frameless, false);
    }
    #[cfg(feature = "fixture")]
    if mode.as_deref().is_some_and(|arg| arg == "--wide-integers") {
        let cases = args.next().expect("wide integer cases");
        let destination = args.next().expect("wide integer receipt");
        return wide_integers::run(
            std::path::Path::new(&cases),
            std::path::Path::new(&destination),
        );
    }
    #[cfg(feature = "fixture")]
    if mode
        .as_deref()
        .is_some_and(|arg| arg == "--range-track-capture")
    {
        let destination = args.next().expect("range-track output directory");
        return range_track::run(Some(destination.into()), frameless, false);
    }
    #[cfg(feature = "fixture")]
    if mode
        .as_deref()
        .is_some_and(|arg| arg == "--currency-capture")
    {
        let destination = args.next().expect("currency fixture output directory");
        return currency::run(destination.into(), frameless, false);
    }
    #[cfg(feature = "fixture")]
    if mode
        .as_deref()
        .is_some_and(|arg| arg == "--stepper-provider")
    {
        let destination = args.next().expect("stepper provider exchange directory");
        let guard_modal_background = args.any(|flag| flag == "--guard-modal-background");
        return stepper_provider::run(destination.into(), frameless, guard_modal_background);
    }
    #[cfg(feature = "winit-repeat-probe")]
    if mode
        .as_deref()
        .is_some_and(|arg| arg == "--mixed-focus-winit" || arg == "--retained-siblings-winit")
    {
        let output = args.next().expect("winit mixed focus output");
        let retained = mode
            .as_deref()
            .is_some_and(|arg| arg == "--retained-siblings-winit");
        return mixed_winit::run(
            output.into(),
            frameless,
            retained,
            args.any(|arg| arg == "--dark"),
        );
    }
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
    #[cfg(feature = "fixture")]
    if mode
        .as_deref()
        .is_some_and(|arg| arg == "--reentrant-outside-focus")
    {
        let destination = args.next().expect("fixture output directory");
        return fixture::reentrant_outside_focus(destination.into(), frameless, false);
    }
    use slint::ComponentHandle;
    let app = NumbersExample::new()?;
    app.set_frameless(frameless);
    #[cfg(feature = "window-input")]
    window_input::watch_example(&app);
    app.run()?;
    Ok(())
}
