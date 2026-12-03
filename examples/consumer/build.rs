fn main() {
    #[cfg(feature = "divider-caps")]
    {
        let mut paths = chrovelleaf::library_paths();
        let tokens = paths["chrovelleaf"].with_file_name("generated/tokens.slint");
        paths.insert("chrovelleaf-tokens".into(), tokens);
        let config = slint_build::CompilerConfiguration::new().with_library_paths(paths);
        slint_build::compile_with_config("ui/divider-caps.slint", config)
            .expect("compile the divider cap fixture");
    }
    #[cfg(feature = "public-api")]
    {
        let config = slint_build::CompilerConfiguration::new()
            .with_library_paths(chrovelleaf::library_paths());
        slint_build::compile_with_config("ui/public-api.slint", config)
            .expect("compile the public API consumer");
    }
    #[cfg(feature = "native-preferences")]
    {
        let config = slint_build::CompilerConfiguration::new()
            .with_library_paths(chrovelleaf::library_paths());
        slint_build::compile_with_config("ui/native-preferences.slint", config)
            .expect("compile the native preferences example");
    }
    let config = slint_build::CompilerConfiguration::new()
        .with_library_paths(chrovelleaf::library_paths())
        .with_debug_info(true);
    slint_build::compile_with_config("ui/main.slint", config).expect("compile the consumer UI");
}
