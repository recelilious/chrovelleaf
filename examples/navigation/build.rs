fn main() {
    let config =
        slint_build::CompilerConfiguration::new().with_library_paths(chrovelleaf::library_paths());
    slint_build::compile_with_config("ui/panel-motion.slint", config.clone())
        .expect("compile the independent SideNav panel motion example");
    let breadcrumbs_config = config
        .clone()
        .with_debug_info(cfg!(feature = "mount-font-probe"));
    if cfg!(feature = "mount-font-probe") {
        slint_build::compile_with_config("ui/breadcrumb-caption.slint", breadcrumbs_config.clone())
            .expect("compile the current-caption and host clipping example");
    }
    slint_build::compile_with_config("ui/breadcrumb-intrinsic.slint", breadcrumbs_config)
        .expect("compile the independent Breadcrumbs overflow example");
    slint_build::compile_with_config("ui/printable-keys.slint", config.clone())
        .expect("compile the independent navigation printable-key example");
    slint_build::compile_with_config("ui/main.slint", config)
        .expect("compile the navigation example");
}
