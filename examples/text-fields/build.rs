fn main() {
    let config =
        slint_build::CompilerConfiguration::new().with_library_paths(chrovelleaf::library_paths());
    let config = if cfg!(feature = "fixture") {
        config.with_debug_info(true)
    } else {
        config
    };
    slint_build::compile_with_config("ui/main.slint", config).expect("compile the field example");
}
