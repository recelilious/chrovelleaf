// SPDX-License-Identifier: Apache-2.0

#[cfg(test)]
mod chrovelleaf_fast_paint_tests {
    use super::*;

    #[test]
    fn clipped_glyph_spans_match_general_sampling() {
        // A 1/256 increase per sample cannot change the source texel on
        // these short rows, but forces the general fixed-point sampler.
        let data: Vec<u8> = (0..57).map(|i| [0, 255, 1, 67, 142, 254][i % 6]).collect();
        for alpha in [0, 1, 104, 254, 255] {
            for left in [0, 1, 6, 10] {
                for y in [0, 1, 2] {
                    let draw = |step| {
                        let texture = SceneTexture {
                            data: &data,
                            format: i_slint_core::graphics::TexturePixelFormat::AlphaMap,
                            pixel_stride: 20,
                            extra: SceneTextureExtra {
                                dx: Fixed(step),
                                dy: Fixed::from_integer(1),
                                off_x: Fixed::from_integer(2),
                                off_y: Fixed::from_integer(0),
                                colorize: Color::from_argb_u8(alpha, 203, 51, 132),
                                alpha,
                                rotation: RenderingRotation::NoRotation,
                            },
                        };
                        let base = Color::from_argb_u8(174, 39, 83, 120);
                        let mut pixels =
                            alloc::vec![PremultipliedRgbaColor::from(base); 14 - left as usize];
                        draw_functions::draw_texture_line(
                            &euclid::rect(0, 0, 15, 3),
                            PhysicalLength::new(y),
                            &texture,
                            &mut pixels,
                            left,
                            1,
                        );
                        pixels
                            .iter()
                            .map(|p| [p.red, p.green, p.blue, p.alpha])
                            .collect::<Vec<_>>()
                    };
                    assert_eq!(draw(256), draw(257));
                }
            }
        }
    }

    fn draw(
        rect: PhysicalRect,
        shape: RoundedShape,
        width: i16,
        color: PremultipliedRgbaColor,
        region: &[PhysicalRect],
        clips: &[RoundedClip],
        fast: bool,
    ) -> Vec<PremultipliedRgbaColor> {
        let mut data = (0_u16..20 * 20)
            .map(|i| Color::from_argb_u8((i * 3) as _, i as _, (i * 5) as _, (i * 7) as _).into())
            .collect::<Vec<_>>();
        let mut buffer = TargetPixelSlice {
            data: &mut data,
            pixel_stride: 20,
        };
        let mut rectangles = [euclid::Box2D::default(); PHYSICAL_REGION_MAX_SIZE];
        for (src, dst) in region.iter().zip(rectangles.iter_mut()) {
            *dst = src.to_box2d();
        }
        let mut renderer = RenderToBuffer {
            buffer: &mut buffer,
            dirty_range_cache: Vec::new(),
            dirty_region: PhysicalRegion {
                rectangles,
                count: region.len(),
            },
            scale_factor: ScaleFactor::new(1.),
            clips: Vec::new(),
        };
        let rr = RoundedRectangle {
            shape,
            width: PhysicalLength::new(width),
            border_color: Color::from_argb_u8(255, 220, 12, 88).into(),
            inner_color: color,
        };
        if fast {
            renderer.process_rounded_rectangle(rect, rr, clips);
        } else {
            renderer.draw_clipped(rect, clips, None, &rr);
        }
        data
    }

    fn pixels(pixels: &[PremultipliedRgbaColor]) -> &[u8] {
        bytemuck::cast_slice(pixels)
    }

    #[test]
    fn fast_paint_matches_the_general_rasterizer() {
        let window = euclid::rect(0, 0, 20, 20);
        let geometry = [
            euclid::rect(2, 4, 12, 2),
            euclid::rect(7, 4, 2, 10),
            euclid::rect(4, 2, 2, 2),
            euclid::rect(3, 4, 1, 5),
            euclid::rect(2, 5, 12, 1),
        ];
        let regions = [
            window,
            euclid::rect(3, 2, 5, 11),
            euclid::rect(2, 4, 1, 2),
            euclid::rect(13, 5, 1, 1),
            euclid::rect(12, 12, 2, 2),
        ];
        let colors = [
            Color::from_argb_u8(255, 233, 27, 108),
            Color::from_argb_u8(255, 0, 255, 129),
            Color::from_argb_u8(17, 33, 44, 240),
        ];
        let uniform = PhysicalBorderRadius {
            top_left: 1,
            top_right: 1,
            bottom_left: 1,
            bottom_right: 1,
            _unit: Default::default(),
        };
        let asymmetric = PhysicalBorderRadius {
            top_left: 2,
            ..uniform
        };
        let masked = [RoundedClip {
            rect: window,
            radius: PhysicalBorderRadius {
                top_left: 8,
                top_right: 6,
                bottom_left: 4,
                bottom_right: 2,
                _unit: Default::default(),
            },
        }];
        for rect in geometry {
            for region in regions {
                // Splitting the same box into adjacent regions takes the general dirty iterator.
                let (head, tail) = (
                    euclid::rect(region.min_x(), region.min_y(), 1, region.size.height),
                    euclid::rect(
                        region.min_x() + 1,
                        region.min_y(),
                        region.size.width - 1,
                        region.size.height,
                    ),
                );
                for color in colors {
                    for (shape, width, clips) in [
                        (
                            RoundedShape {
                                radius: uniform,
                                ..Default::default()
                            },
                            0,
                            &[][..],
                        ),
                        (
                            RoundedShape {
                                radius: asymmetric,
                                ..Default::default()
                            },
                            0,
                            &[][..],
                        ),
                        (
                            RoundedShape {
                                radius: uniform,
                                ..Default::default()
                            },
                            1,
                            &[][..],
                        ),
                        (
                            RoundedShape {
                                radius: uniform,
                                top_clip: PhysicalLength::new(1),
                                right_clip: PhysicalLength::new(1),
                                ..Default::default()
                            },
                            0,
                            &[][..],
                        ),
                        (
                            RoundedShape {
                                radius: uniform,
                                ..Default::default()
                            },
                            0,
                            &masked[..],
                        ),
                    ] {
                        let fast = draw(rect, shape, width, color.into(), &[region], clips, true);
                        let stock = draw(
                            rect,
                            shape,
                            width,
                            color.into(),
                            &[head, tail],
                            clips,
                            false,
                        );
                        assert_eq!(
                            pixels(&fast),
                            pixels(&stock),
                            "{rect:?} {region:?} {shape:?} {width} {color:?}"
                        );
                        let split =
                            draw(rect, shape, width, color.into(), &[head, tail], clips, true);
                        assert_eq!(
                            pixels(&split),
                            pixels(&stock),
                            "split {rect:?} {region:?} {shape:?} {width} {color:?}"
                        );
                    }
                }
            }
        }
    }
}
