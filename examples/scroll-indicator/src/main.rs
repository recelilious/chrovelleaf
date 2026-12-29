slint::include_modules!();

fn main() -> Result<(), slint::PlatformError> {
    slint::BackendSelector::new()
        .backend_name("winit".into())
        .renderer_name("software".into())
        .select()?;
    let window = ScrollIndicatorWindow::new()?;
    for arg in std::env::args().skip(1) {
        if arg == "--rtl" {
            window.set_right_to_left(true);
        } else if arg == "--dark" {
            window.global::<ChrovelleafTheme>().set_dark(true);
        }
    }
    window.run()
}

#[cfg(test)]
mod tests {
    use super::*;
    use slint::platform::{PointerEventButton, WindowEvent};
    use slint::LogicalPosition;

    #[test]
    fn overlay_tracks_viewport_without_intercepting_pointer_input() {
        i_slint_backend_testing::init_no_event_loop();
        let window = ScrollIndicatorWindow::new().unwrap();
        window.show().unwrap();
        let nearly = |actual: f32, expected: f32| {
            assert!((actual - expected).abs() < 0.001, "{actual} != {expected}");
        };
        let thumb_height = 92. * 100. / 193.;
        nearly(window.get_thumb_height(), thumb_height);
        nearly(window.get_thumb_x(), 192.);
        nearly(window.get_thumb_width(), 4.);
        nearly(window.get_thumb_y(), 4.);

        // Click the painted thumb itself. The content still receives the click.
        let position = LogicalPosition::new(24. + 194., 24. + 6.);
        let button = PointerEventButton::Left;
        window
            .window()
            .dispatch_event(WindowEvent::PointerPressed { position, button });
        window
            .window()
            .dispatch_event(WindowEvent::PointerReleased { position, button });
        assert_eq!(window.get_clicks(), 1);
        window
            .window()
            .dispatch_event(WindowEvent::PointerScrolled {
                position,
                delta_x: 0.,
                delta_y: -20.,
            });
        assert!(window.get_viewport_y() < 0.);
        assert!(window.get_thumb_y() > 4.);

        window.set_right_to_left(true);
        nearly(window.get_thumb_x(), 4.);
        window.set_viewport_y(-46.5);
        nearly(window.get_thumb_y(), 4. + (92. - thumb_height) / 2.);
        window.set_viewport_y(-93.);
        nearly(window.get_thumb_y() + window.get_thumb_height(), 96.);
        window.set_viewport_y(-150.);
        nearly(window.get_thumb_y() + window.get_thumb_height(), 96.);
        window.set_viewport_y(3.);
        nearly(window.get_thumb_y(), 4.);

        // Appending and removing a real loading extent updates the same viewport.
        window.set_viewport_y(-93.);
        window.set_content_height(233.);
        nearly(window.get_thumb_height(), 92. * 100. / 233.);
        assert!(window.get_thumb_y() + window.get_thumb_height() < 96.);
        window.set_content_height(160.);
        nearly(window.get_thumb_y() + window.get_thumb_height(), 96.);
        window.set_content_height(100.);
        nearly(window.get_thumb_height(), 0.);
        window.set_content_height(0.);
        nearly(window.get_thumb_height(), 0.);

        window.set_content_height(4000.);
        nearly(window.get_thumb_height(), 16.);
        window.set_sample_height(10.);
        window.set_sample_width(2.);
        nearly(window.get_thumb_y(), 0.);
        nearly(window.get_thumb_x(), 0.);
        nearly(window.get_thumb_height(), 10.);
        nearly(window.get_thumb_width(), 2.);
        window.set_sample_height(0.);
        nearly(window.get_thumb_height(), 0.);
    }
}
