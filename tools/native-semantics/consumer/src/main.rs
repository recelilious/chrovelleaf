// SPDX-License-Identifier: Apache-2.0

slint::include_modules!();
mod form_validation;
mod tab_panel;

fn main() -> Result<(), slint::PlatformError> {
    let mut args = std::env::args().skip(1);
    match args.next().as_deref() {
        Some("--combined") => CombinedSemantics::new()?.run(),
        Some("--disclosure") => DisclosureSemantics::new()?.run(),
        Some("--form-validation") => form_validation::run(false),
        Some("--form-validation-reader") => form_validation::run(true),
        Some("--tab-panel") => tab_panel::run(
            &args.next().expect("choose live, single, or dual"),
            args.next().map(std::path::PathBuf::from),
        ),
        _ => NativeSemantics::new()?.run(),
    }
}
