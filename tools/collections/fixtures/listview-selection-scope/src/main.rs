// SPDX-License-Identifier: Apache-2.0
use slint::ComponentHandle;

slint::include_modules!();

fn main() -> Result<(), slint::PlatformError> {
    ScopeWindow::new()?.run()
}
