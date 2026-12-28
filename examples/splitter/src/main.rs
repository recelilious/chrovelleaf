// SPDX-License-Identifier: Apache-2.0
use slint::ComponentHandle;

slint::include_modules!();

fn main() -> Result<(), slint::PlatformError> {
    let app = SplitterExample::new()?;
    apply_forced_colors(&app);
    if std::env::args().any(|arg| arg == "--trace") {
        app.on_pane_moved(|size| println!("pane moved {size}"));
        app.on_pane_committed(|size| println!("pane committed {size}"));
        app.on_footer_moved(|size| println!("footer moved {size}"));
        app.on_footer_committed(|size| println!("footer committed {size}"));
    }
    app.run()
}

fn apply_forced_colors(app: &SplitterExample) {
    // A deterministic demonstration palette. A consumer can use the system snapshot.
    let theme = app.global::<ChrovelleafTheme>();
    theme.set_button_border(slint::Color::from_rgb_u8(255, 255, 255));
    theme.set_highlight(slint::Color::from_rgb_u8(255, 230, 0));
    theme.set_gray_text(slint::Color::from_rgb_u8(155, 155, 155));
}

#[cfg(test)]
mod regression;
