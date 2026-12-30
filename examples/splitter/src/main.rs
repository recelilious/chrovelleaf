// SPDX-License-Identifier: Apache-2.0
use slint::ComponentHandle;

slint::include_modules!();

fn main() -> Result<(), slint::PlatformError> {
    let app = SplitterExample::new()?;
    apply_forced_colors(&app);
    if std::env::args().any(|arg| arg == "--trace") {
        #[cfg(windows)]
        let interrupt = std::cell::Cell::new(std::env::args().any(|arg| arg == "--interrupt"));
        app.on_pane_moved(move |size| {
            println!("pane moved {size}");
            #[cfg(windows)]
            if interrupt.replace(false) {
                // Release our own capture after this move returns, while the button is held.
                slint::Timer::single_shot(std::time::Duration::ZERO, || {
                    #[link(name = "user32")]
                    extern "system" {
                        fn ReleaseCapture() -> i32;
                    }
                    // SAFETY: The timer runs on the capturing window's UI thread.
                    let released = unsafe { ReleaseCapture() };
                    println!("capture released {released}");
                });
            }
        });
        app.on_pane_committed(|size| println!("pane committed {size}"));
        app.on_footer_moved(|size| println!("footer moved {size}"));
        app.on_footer_committed(|size| println!("footer committed {size}"));
    }
    #[cfg(windows)]
    {
        chrovelleaf::menus::WindowsMenuCapture::run(&app)
    }
    #[cfg(not(windows))]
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
