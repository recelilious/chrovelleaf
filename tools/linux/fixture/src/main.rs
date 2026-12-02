use slint::ComponentHandle;

slint::slint! {
    #[edition = "1.19"]
    export component ProbeWindow inherits Window {
        title: "Chrovelleaf WSLg protocol smoke";
        preferred-width: 320px;
        preferred-height: 160px;
        background: #203c4b;
        default-font-family: "DejaVu Sans";

        Text {
            text: "Chrovelleaf WSLg smoke";
            color: white;
            horizontal-alignment: center;
            vertical-alignment: center;
            font-size: 20px;
        }
    }
}

fn main() -> Result<(), slint::PlatformError> {
    slint::BackendSelector::new()
        .backend_name("winit".into())
        .renderer_name("software".into())
        .select()?;
    let window = ProbeWindow::new()?;
    let probe = window.as_weak();
    slint::Timer::single_shot(std::time::Duration::from_millis(500), move || {
        let window = probe.unwrap();
        let size = window.window().size();
        println!(
            "fixture: scale_factor={} physical_size={}x{}",
            window.window().scale_factor(),
            size.width,
            size.height,
        );
    });
    window.run()
}
