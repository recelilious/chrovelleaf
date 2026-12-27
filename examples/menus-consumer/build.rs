fn main() {
    // The independent Windows capture probe adds this feature to its staged
    // manifest, where only the runtime dependency enables the combined host.
    println!("cargo:rustc-check-cfg=cfg(feature, values(\"windows-host-integration\"))");
    #[cfg(feature = "ime-wayland")]
    {
        let config = slint_build::CompilerConfiguration::new()
            .with_library_paths(chrovelleaf::library_paths());
        slint_build::compile_with_config("ui/wayland-ime.slint", config)
            .expect("compile the Wayland IME consumer");
    }
    let config =
        slint_build::CompilerConfiguration::new().with_library_paths(chrovelleaf::library_paths());
    slint_build::compile_with_config("ui/layout.slint", config.clone())
        .expect("compile the standalone layout consumer");
    slint_build::compile_with_config("ui/main.slint", config).expect("compile the menus consumer");
}
