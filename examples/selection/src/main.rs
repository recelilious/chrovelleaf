use slint::ComponentHandle;

mod behavior;
mod capture;
mod live;
#[cfg(test)]
mod motion_tests;
mod palette;
mod rows;

slint::include_modules!();

fn main() -> Result<(), slint::PlatformError> {
    slint::BackendSelector::new()
        .backend_name("winit".into())
        .renderer_name("software".into())
        .select()?;
    let mut arguments = std::env::args_os().skip(1);
    match arguments
        .next()
        .as_deref()
        .and_then(std::ffi::OsStr::to_str)
    {
        Some("--verify") => behavior::run(arguments.next().as_deref().map(std::path::Path::new)),
        Some("--capture") => {
            let directory = arguments.next().expect("output directory");
            capture::run(std::path::Path::new(&directory))
        }
        Some("--live-switch") => {
            let directory = arguments.next().expect("live trace directory");
            live::run(std::path::Path::new(&directory))
        }
        Some("--capture-rows") => {
            let directory = arguments.next().expect("row capture directory");
            rows::capture(std::path::Path::new(&directory))
        }
        Some("--row-provider") => rows::provider(
            arguments.next().as_deref() == Some(std::ffi::OsStr::new("--system-palette")),
        ),
        Some("--capture-system-palette") => {
            let directory = arguments.next().expect("system-palette capture directory");
            palette::capture(
                std::path::Path::new(&directory),
                arguments.next().as_deref() == Some(std::ffi::OsStr::new("--baseline")),
            )
        }
        _ => SelectionExample::new()?.run(),
    }
}
