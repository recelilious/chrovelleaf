use std::time::Duration;

slint::include_modules!();

fn main() -> Result<(), slint::PlatformError> {
    let window = ConsumerWindow::new()?;
    window.global::<ChrovelleafTheme>().set_dark(true);
    slint::Timer::single_shot(Duration::from_secs(8), || {
        slint::quit_event_loop().expect("quit the consumer event loop");
    });
    window.run()
}
