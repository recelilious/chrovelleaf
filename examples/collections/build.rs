fn main() {
    let config = slint_build::CompilerConfiguration::new()
        .with_library_paths(chrovelleaf::library_paths())
        .with_debug_info(cfg!(feature = "fixture"));
    slint_build::compile_with_config("ui/collections.slint", config)
        .expect("compile the ListView example");
}
