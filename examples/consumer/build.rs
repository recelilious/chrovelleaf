fn main() {
    #[cfg(feature = "divider-caps")]
    {
        let config = slint_build::CompilerConfiguration::new()
            .with_library_paths(chrovelleaf::library_paths());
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
    #[cfg(feature = "indicator-portal")]
    {
        let config = slint_build::CompilerConfiguration::new()
            .with_library_paths(chrovelleaf::library_paths());
        slint_build::compile_with_config("ui/indicator-portal.slint", config)
            .expect("compile the portal indicator fixture");
    }
    let config = slint_build::CompilerConfiguration::new()
        .with_library_paths(chrovelleaf::library_paths())
        .with_debug_info(true);
    slint_build::compile_with_config("ui/main.slint", config).expect("compile the consumer UI");
}
