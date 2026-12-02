fn main() {
    let configuration =
        slint_build::CompilerConfiguration::new().with_library_paths(chrovelleaf::library_paths());
    let configuration = if cfg!(feature = "fixture") {
        configuration.with_debug_info(true)
    } else {
        configuration
    };
    slint_build::compile_with_config("ui/main.slint", configuration)
        .expect("compile numeric example");
}
