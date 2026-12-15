// SPDX-License-Identifier: Apache-2.0
use slint::ComponentHandle;
use std::time::Duration;

slint::include_modules!();

fn main() -> Result<(), slint::PlatformError> {
    slint::BackendSelector::new()
        .backend_name("winit".into())
        .renderer_name("software".into())
        .select()?;
    assert!(chrovelleaf::library_paths().contains_key("chrovelleaf"));
    slint::Timer::single_shot(Duration::from_secs(45), || {
        let _ = slint::quit_event_loop();
    });
    if std::env::args().any(|arg| arg == "--divider-geometry") {
        return DividerGeometryWindow::new()?.run();
    }
    let app = ExternalWindow::new()?;
    app.set_frameless(std::env::args().any(|arg| arg == "--frameless"));
    app.run()
}
