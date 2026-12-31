fn main() {
    let config = || {
        slint_build::CompilerConfiguration::new().with_library_paths(chrovelleaf::library_paths())
    };
    if std::env::var_os("CARGO_FEATURE_EDITOR_LAB").is_some() {
        slint_build::compile_with_config("ui/lab.slint", config()).expect("compile the editor lab");
    }
    // Keep include_modules! pointed at the default application in both configurations.
    slint_build::compile_with_config("ui/main.slint", config())
        .expect("compile the two-file editor");
}
