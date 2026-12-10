// SPDX-License-Identifier: Apache-2.0
fn main() {
    let config =
        slint_build::CompilerConfiguration::new().with_library_paths(chrovelleaf::library_paths());
    slint_build::compile_with_config("main.slint", config)
        .expect("compile archived overlay motion fixture");
}
