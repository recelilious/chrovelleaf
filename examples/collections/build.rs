fn main() {
    let config =
        slint_build::CompilerConfiguration::new().with_library_paths(chrovelleaf::library_paths());
    slint_build::compile_with_config("ui/collections.slint", config)
        .expect("compile the ListView example");
}
