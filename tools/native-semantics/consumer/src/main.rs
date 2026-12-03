// SPDX-License-Identifier: Apache-2.0

slint::include_modules!();

fn main() -> Result<(), slint::PlatformError> {
    if std::env::args_os().nth(1).as_deref() == Some(std::ffi::OsStr::new("--disclosure")) {
        DisclosureSemantics::new()?.run()
    } else {
        NativeSemantics::new()?.run()
    }
}
