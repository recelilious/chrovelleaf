use slint::ComponentHandle;

mod accessibility;
mod async_loading;
mod coarse_popover;
mod command_menu_loading;
#[cfg(feature = "ime-probe")]
mod ime_probe;
mod menu_escape_focus;
mod menu_locale_filter;
mod menu_motion_routing;
mod menu_tab_cycle;
mod model_work;
mod nested_menus;
mod picker_paging;
mod pointer_trajectory;
mod reopen_focus;
mod trigger_modes;
mod verify;
mod virtual_rows;

slint::include_modules!();

fn install_menu_logic(logic: MenuLogic<'_>) {
    chrovelleaf::install_menu_logic!(logic);
}

fn main() -> Result<(), slint::PlatformError> {
    let mut options = std::env::args_os().skip(1);
    let directory = options.next();
    #[cfg(feature = "ime-probe")]
    if directory.as_deref() == Some(std::ffi::OsStr::new("--ime-observe")) {
        let state = options.next().expect("IME probe state file");
        return ime_probe::run(state.into(), options.any(|option| option == "--frameless"));
    }
    let flags: Vec<_> = options.collect();
    if directory.as_deref() == Some(std::ffi::OsStr::new("--accessibility")) {
        let path = flags
            .first()
            .expect("command file for the accessibility fixture");
        return accessibility::run(path.into());
    }
    if flags
        .iter()
        .any(|argument| argument == "--virtual-baseline-offscreen")
    {
        return virtual_rows::baseline_offscreen(directory.expect("artifact directory").into());
    }
    if flags
        .iter()
        .any(|argument| argument == "--virtual-offscreen")
    {
        return virtual_rows::verify_offscreen(directory.expect("artifact directory").into());
    }
    if flags
        .iter()
        .any(|arg| arg == "--command-menu-loading-motion-clock")
    {
        return command_menu_loading::motion::run_clock(
            directory.expect("artifact directory").into(),
        );
    }
    if flags.iter().any(|argument| argument == "--offscreen") {
        return verify::run_offscreen(directory.expect("artifact directory").into());
    }
    if flags
        .iter()
        .any(|argument| argument == "--child-release-hit-test")
    {
        return menu_escape_focus::check_release_hits(
            directory.expect("artifact directory").into(),
        );
    }
    slint::BackendSelector::new()
        .backend_name("winit".into())
        .renderer_name("software".into())
        .select()?;
    if flags
        .iter()
        .any(|arg| arg == "--command-menu-loading-motion")
    {
        return command_menu_loading::motion::run_live(
            directory.expect("artifact directory").into(),
            flags.iter().any(|arg| arg == "--frameless"),
        );
    }
    if flags
        .iter()
        .any(|argument| argument == "--command-menu-loading")
    {
        return command_menu_loading::run(
            directory.expect("artifact directory").into(),
            flags.iter().any(|arg| arg == "--frameless"),
            flags
                .iter()
                .any(|arg| arg == "--command-menu-loading-provider"),
        );
    }
    if directory.as_deref() == Some(std::ffi::OsStr::new("--inline-refocus")) {
        return model_work::inline_refocus();
    }
    if flags.iter().any(|argument| argument == "--model-work") {
        return model_work::run(
            directory.expect("artifact directory").into(),
            flags.iter().any(|argument| argument == "--frameless"),
        );
    }
    if flags.iter().any(|argument| argument == "--trigger-modes") {
        return trigger_modes::run(
            directory.expect("artifact directory").into(),
            flags.iter().any(|argument| argument == "--frameless"),
        );
    }
    if flags
        .iter()
        .any(|argument| argument == "--intrinsic-pointer")
    {
        return coarse_popover::intrinsic_width::run_pointer(
            directory.expect("artifact directory").into(),
            flags.iter().any(|argument| argument == "--system-touch"),
        );
    }
    if flags.iter().any(|argument| argument == "--intrinsic-width") {
        return coarse_popover::intrinsic_width::run(
            directory.expect("artifact directory").into(),
            flags.iter().any(|argument| argument == "--system-touch"),
        );
    }
    if flags.iter().any(|argument| argument == "--coarse-popover") {
        return coarse_popover::run(
            directory.expect("artifact directory").into(),
            flags.iter().any(|argument| argument == "--system-touch"),
        );
    }
    if flags
        .iter()
        .any(|argument| argument == "--menu-depth-reader")
    {
        return nested_menus::run_reader(directory.expect("reader directory").into());
    }
    if flags.iter().any(|argument| argument == "--nested") {
        return nested_menus::run(
            directory.expect("artifact directory").into(),
            flags.iter().any(|argument| argument == "--frameless"),
        );
    }
    if flags
        .iter()
        .any(|argument| argument == "--pointer-trajectory")
    {
        return pointer_trajectory::run(
            directory.expect("artifact directory").into(),
            flags.iter().any(|argument| argument == "--frameless"),
        );
    }
    if flags.iter().any(|argument| argument == "--motion-routing") {
        return menu_motion_routing::run(
            directory.expect("artifact directory").into(),
            flags.iter().any(|argument| argument == "--frameless"),
        );
    }
    if flags.iter().any(|argument| argument == "--reopen-focus") {
        return reopen_focus::run(
            directory.expect("artifact directory").into(),
            flags.iter().any(|argument| argument == "--frameless"),
        );
    }
    if flags.iter().any(|argument| argument == "--tab-cycle") {
        return menu_tab_cycle::run(
            directory.expect("artifact directory").into(),
            flags.iter().any(|argument| argument == "--frameless"),
        );
    }
    let startup = flags.iter().any(|argument| argument == "--escape-startup");
    #[cfg(all(target_os = "windows", feature = "windows-capture-observer"))]
    if flags
        .iter()
        .any(|argument| argument == "--windows-capture-peer")
    {
        return menu_escape_focus::run_windows_capture_peer(
            directory.expect("peer directory").into(),
        );
    }
    #[cfg(all(target_os = "windows", feature = "windows-capture-observer"))]
    if flags
        .iter()
        .any(|argument| argument == "--windows-held-capture")
    {
        return menu_escape_focus::run_windows_capture(
            directory.expect("artifact directory").into(),
            flags
                .iter()
                .any(|argument| argument == "--bridge-capture-loss"),
            flags.iter().any(|argument| argument == "--cross-process"),
        );
    }
    let outside = flags.iter().any(|argument| argument == "--outside");
    let child_release = flags.iter().any(|argument| argument == "--child-release");
    let deep_drag = if flags
        .iter()
        .any(|argument| argument == "--deep-drag-reduced")
    {
        Some(true)
    } else if flags.iter().any(|argument| argument == "--deep-drag") {
        Some(false)
    } else {
        None
    };
    if startup
        || outside
        || child_release
        || deep_drag.is_some()
        || flags.iter().any(|argument| argument == "--escape-focus")
    {
        return menu_escape_focus::run(
            directory.expect("artifact directory").into(),
            flags.iter().any(|argument| argument == "--frameless"),
            startup,
            outside,
            child_release,
            deep_drag,
        );
    }
    if flags.iter().any(|argument| argument == "--locale-filter") {
        return menu_locale_filter::run(
            directory.expect("artifact directory").into(),
            flags.iter().any(|argument| argument == "--frameless"),
        );
    }
    if flags
        .iter()
        .any(|argument| argument == "--picker-async-pagination")
    {
        return picker_paging::run(
            directory.expect("artifact directory").into(),
            flags.iter().any(|argument| argument == "--frameless"),
            flags
                .iter()
                .any(|argument| argument == "--picker-pagination-stock"),
            flags
                .iter()
                .any(|argument| argument == "--picker-pagination-provider"),
        );
    }
    if flags.iter().any(|argument| argument == "--async-loading") {
        return async_loading::run(
            directory.expect("artifact directory").into(),
            flags.iter().any(|argument| argument == "--frameless"),
            flags.iter().any(|argument| argument == "--async-ax"),
        );
    }
    if flags.iter().any(|argument| argument == "--virtual-rows") {
        return virtual_rows::run(
            directory.expect("artifact directory").into(),
            flags.iter().any(|argument| argument == "--frameless"),
            flags.iter().any(|argument| argument == "--baseline"),
        );
    }
    if flags
        .iter()
        .any(|argument| argument == "--virtual-provider")
    {
        return virtual_rows::provider(directory.expect("probe directory").into());
    }
    let window = MenuWindow::new()?;
    install_menu_logic(window.global::<MenuLogic>());
    if let Some(directory) = directory {
        window.set_frameless(flags.iter().any(|argument| argument == "--frameless"));
        verify::run(&window, directory.into());
    }
    window.run()
}
