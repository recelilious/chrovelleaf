fn main() {
    let config = slint_build::CompilerConfiguration::new()
        .with_library_paths(chrovelleaf::library_paths())
        .with_debug_info(true);
    slint_build::compile_with_config("ui/notifications.slint", config)
        .expect("compile the notification example");
}
