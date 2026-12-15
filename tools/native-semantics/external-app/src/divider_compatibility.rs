// SPDX-License-Identifier: Apache-2.0
use crate::{DividerCompatibilityWindow, DividerStockDefaultsWindow};
use slint::platform::{
    software_renderer::{MinimalSoftwareWindow, RepaintBufferType},
    Platform, WindowAdapter,
};
use slint::{ComponentHandle, Model, PhysicalSize, PlatformError};
use std::path::PathBuf;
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
    fixture.window().set_size(PhysicalSize::new(420, 250));
    let output = std::env::var_os("CHROVELLEAF_DIVIDER_RASTER_DIR").map(PathBuf::from);
    if let Some(output) = &output {
        std::fs::create_dir(output).expect("create the Divider raster directory");
    }

    for (phase, (vertical, larger)) in [
        (false, false),
        (true, false),
        (true, true),
        (false, true),
        (false, false),
    ]
    .into_iter()
    .enumerate()
    {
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

        let placed = fixture.get_placed_bounds().iter().collect::<Vec<_>>();
        let width_px = width as f32;
        let height_px = height as f32;
        let expected = if vertical {
            [
                0.,
                0.,
                2.,
                height_px,
                (width_px - 2.) / 2.,
                0.,
                2.,
                height_px,
                0.,
                0.,
                2.,
                42.,
            ]
        } else {
            [
                0.,
                0.,
                width_px,
                2.,
                0.,
                (height_px - 2.) / 2.,
                width_px,
                2.,
                0.,
                0.,
                42.,
                2.,
            ]
        };
        assert_eq!(placed, expected);

        let image = fixture.window().take_snapshot()?;
        assert_eq!((image.width(), image.height()), (420, 250));
        let pixel =
            |x: usize, y: usize| &image.as_bytes()[(y * 420 + x) * 4..(y * 420 + x) * 4 + 4];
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
            assert_eq!(pixel(280, 40), gray);
            assert_eq!(pixel(280 + width / 2 - 1, 124), gray);
            assert_eq!(pixel(280, 200), gray);
            assert_eq!(pixel(280, 223), white);
        } else {
            let y = if stock { 20 + height / 2 - 1 } else { 20 };
            assert_eq!(pixel(40, y), gray);
            assert_eq!(pixel(201, 31), gray);
            assert_eq!(pixel(304, 20), gray);
            assert_eq!(pixel(304, 100 + height / 2 - 1), gray);
            assert_eq!(pixel(304, 180), gray);
            assert_eq!(pixel(323, 180), white);
        }
        let comparison_y = if stock { 100 } else { 20 };
        for y in 0..height {
            for x in 0..width {
                assert_eq!(pixel(15 + x, 20 + y), pixel(280 + x, comparison_y + y));
            }
        }
        if let Some(output) = &output {
            for (name, top) in [("leading", 20), ("centered", 100), ("fixed", 180)] {
                let mut pixels = Vec::with_capacity(width * height * 4);
                for y in top..top + height {
                    let first = (y * 420 + 280) * 4;
                    pixels.extend_from_slice(&image.as_bytes()[first..first + width * 4]);
                }
                let file = output.join(format!("{phase}-{name}-{width}x{height}.rgba"));
                std::fs::write(file, pixels).expect("write Divider raster");
            }
        }
        println!("fixture: stock={stock} vertical={vertical} larger={larger} placed={placed:?}");
        println!("fixture: vertical={vertical} larger={larger} sizes={measured:?}");
    }

    fixture.hide()?;
    if stock {
        verify_stock_defaults()?;
    }
    Ok(())
}

fn verify_stock_defaults() -> Result<(), PlatformError> {
    let controls = DividerStockDefaultsWindow::new()?;
    controls.show()?;
    controls.window().set_size(PhysicalSize::new(400, 120));
    for vertical in [false, true] {
        controls.set_vertical(vertical);
        let measured = controls.get_measured().iter().collect::<Vec<_>>();
        let intrinsic = if vertical { [2., 0.] } else { [0., 2.] };
        assert_eq!(
            measured,
            [
                110.,
                50.,
                intrinsic[0],
                intrinsic[1],
                110.,
                50.,
                150.,
                150.,
                30.
            ]
        );
        println!("fixture: stock-defaults vertical={vertical} sizes={measured:?}");
    }
    controls.hide()
}
