slint::include_modules!();

fn main() -> Result<(), slint::PlatformError> {
    DatesExample::new()?.run()
}
