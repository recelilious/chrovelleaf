use std::time::Duration;

mod button;

slint::include_modules!();

fn main() -> Result<(), slint::PlatformError> {
    match std::env::args().nth(1).as_deref() {
        Some("--button") => return button::show(),
        Some("--button-trace") => return button::trace(),
        Some("--button-matrix") => return button::matrix(),
        Some("--interactive") => return button::show_uia_probe(),
        _ => {}
    }
    let window = ConsumerWindow::new()?;
    window.global::<ChrovelleafTheme>().set_dark(true);
    slint::Timer::single_shot(Duration::from_secs(8), || {
        slint::quit_event_loop().expect("quit the consumer event loop");
    });
    window.run()
}
