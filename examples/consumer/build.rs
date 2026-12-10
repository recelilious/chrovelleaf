fn main() {
    #[cfg(feature = "incomplete-system-palette")]
    {
        let config = slint_build::CompilerConfiguration::new()
            .with_library_paths(chrovelleaf::library_paths())
            .with_debug_info(true);
        slint_build::compile_with_config("ui/incomplete-system-palette.slint", config)
            .expect("compile the incomplete system palette fixture");
    }
    #[cfg(feature = "divider-caps")]
    {
        let mut paths = chrovelleaf::library_paths();
        let tokens = paths["chrovelleaf"].with_file_name("generated/tokens.slint");
        paths.insert("chrovelleaf-tokens".into(), tokens);
        // Slint also reads this variable at compile time, which would freeze the sweep.
        let fixed_scale = std::env::var_os("SLINT_SCALE_FACTOR");
        std::env::remove_var("SLINT_SCALE_FACTOR");
        let config = slint_build::CompilerConfiguration::new().with_library_paths(paths);
        let compiled = slint_build::compile_with_config("ui/divider-caps.slint", config);
        if let Some(fixed_scale) = fixed_scale {
            std::env::set_var("SLINT_SCALE_FACTOR", fixed_scale);
        }
        compiled.expect("compile the divider cap fixture");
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
