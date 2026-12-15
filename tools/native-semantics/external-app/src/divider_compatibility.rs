// SPDX-License-Identifier: Apache-2.0
use crate::DividerCompatibilityWindow;
use slint::platform::{
    software_renderer::{MinimalSoftwareWindow, RepaintBufferType},
    Platform, WindowAdapter,
};
use slint::{ComponentHandle, Model, PhysicalSize, PlatformError};
use std::rc::Rc;

struct Offscreen;

impl Platform for Offscreen {
    fn create_window_adapter(&self) -> Result<Rc<dyn WindowAdapter>, PlatformError> {
        Ok(MinimalSoftwareWindow::new(RepaintBufferType::NewBuffer))
    }
}

pub fn verify(stock: bool) -> Result<(), PlatformError> {
    slint::platform::set_platform(Box::new(Offscreen)).expect("set the software platform");
    let fixture = DividerCompatibilityWindow::new()?;
    fixture.show()?;
    fixture.window().set_size(PhysicalSize::new(360, 230));

    for (vertical, larger) in [
        (false, false),
        (true, false),
        (true, true),
        (false, true),
        (false, false),
    ] {
        fixture.set_rotated(vertical);
        fixture.set_larger(larger);
        assert!(fixture.get_inherited_values());

        let (width, height) = if larger { (130, 64) } else { (110, 50) };
        let direct = if stock {
            [width as f32, height as f32]
        } else if vertical {
            [2., height as f32]
        } else {
            [width as f32, 2.]
        };
        let layout = if vertical {
            [2., 30., 2., 40.]
        } else {
            [100., 2., 120., 2.]
        };
        let measured = fixture.get_measured().iter().collect::<Vec<_>>();
        assert_eq!(
            measured,
            [
                direct[0], direct[1], 84., 24., layout[0], layout[1], layout[2], layout[3], 70.,
                50.,
            ]
        );

        let image = fixture.window().take_snapshot()?;
        assert_eq!((image.width(), image.height()), (360, 230));
        let pixel =
            |x: usize, y: usize| &image.as_bytes()[(y * 360 + x) * 4..(y * 360 + x) * 4 + 4];
        let white = [255, 255, 255, 255];
        let gray = [225, 225, 225, 255];
        let ink = [41, 41, 41, 255];
        let (fill, border) = if larger {
            ([56, 96, 80, 255], [128, 32, 208, 255])
        } else {
            ([32, 80, 128, 255], [208, 32, 48, 255])
        };
        for (x, y, expected) in [
            (160, 20, white),
            (190, 20, border),
            (170, 30, fill),
            (210, 99, if larger { ink } else { white }),
            (210, 100, ink),
            (210, 102, if larger { ink } else { white }),
            (247, 30, if larger { [0, 255, 0, 255] } else { white }),
            (240, 175, [101, 67, 33, 255]),
        ] {
            assert_eq!(pixel(x, y), expected, "client pixel {x},{y}");
        }

        if vertical {
            let x = if stock { 15 + width / 2 - 1 } else { 15 };
            assert_eq!(pixel(x, 40), gray);
            assert_eq!(pixel(201, 26), gray);
        } else {
            let y = if stock { 20 + height / 2 - 1 } else { 20 };
            assert_eq!(pixel(40, y), gray);
            assert_eq!(pixel(201, 31), gray);
        }
        println!("fixture: vertical={vertical} larger={larger} sizes={measured:?}");
    }

    fixture.hide()?;
    Ok(())
}
