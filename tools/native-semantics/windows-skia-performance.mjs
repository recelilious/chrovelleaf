// SPDX-License-Identifier: Apache-2.0
// Slint 1.19.1 solid-color shaders use sRGB and hold no surface or context state.
const original = String.raw`pub(crate) fn color_shader(color: &i_slint_core::Color) -> skia_safe::Shader {
    skia_safe::shaders::color(itemrenderer::to_skia_color(color))
}`;

const cached = String.raw`#[cfg(not(target_os = "windows"))]
pub(crate) fn color_shader(color: &i_slint_core::Color) -> skia_safe::Shader {
    skia_safe::shaders::color(itemrenderer::to_skia_color(color))
}

/// Builds and reuses a Skia solid-color shader on the render thread.
#[cfg(target_os = "windows")]
pub(crate) fn color_shader(color: &i_slint_core::Color) -> skia_safe::Shader {
    const CACHE_SIZE: usize = 32;
    std::thread_local! {
        // Solid-color shaders contain only an sRGB color and can be shared across surfaces.
        static CACHE: RefCell<[Option<(skia_safe::Color, skia_safe::Shader)>; CACHE_SIZE]> =
            const { RefCell::new([const { None }; CACHE_SIZE]) };
    }

    let color = itemrenderer::to_skia_color(color);
    let argb = u32::from_be_bytes([color.a(), color.r(), color.g(), color.b()]);
    let slot = (argb ^ (argb >> 15) ^ (argb >> 22)) as usize & (CACHE_SIZE - 1);
    CACHE
        .try_with(|cache| {
            let mut cache = cache.borrow_mut();
            if let Some((cached_color, shader)) = &cache[slot]
                && *cached_color == color
            {
                return shader.clone();
            }

            let shader = skia_safe::shaders::color(color);
            cache[slot] = Some((color, shader.clone()));
            shader
        })
        .unwrap_or_else(|_| skia_safe::shaders::color(color))
}

#[cfg(all(test, target_os = "windows"))]
#[test]
fn cached_color_shader_preserves_alpha_on_cache_hits_and_collisions() {
    fn raster_pixel(shader: skia_safe::Shader, color_space: &skia_safe::ColorSpace) -> [u8; 4] {
        let info = skia_safe::ImageInfo::new(
            (1, 1),
            skia_safe::ColorType::RGBA8888,
            skia_safe::AlphaType::Premul,
            color_space.clone(),
        );
        let mut surface = skia_safe::surfaces::raster(&info, None, None).unwrap();
        surface.canvas().clear(skia_safe::Color::TRANSPARENT);
        let mut paint = skia_safe::Paint::default();
        paint.set_alpha(193).set_shader(shader);
        surface.canvas().draw_paint(&paint);
        let mut pixels = [0; 4];
        assert!(surface.read_pixels(&info, &mut pixels, 4, (0, 0)));
        pixels
    }

    // Only the high bit of alpha differs, so these two colors address the same cache slot.
    let first = i_slint_core::Color::from_argb_u8(0xb3, 71, 126, 203);
    let second = i_slint_core::Color::from_argb_u8(0x33, 71, 126, 203);
    let first_shader = color_shader(&first);
    let hit_shader = color_shader(&first);
    let second_shader = color_shader(&second);
    let reloaded_shader = color_shader(&first);

    for color_space in [srgb_color_space(), linear_srgb_color_space()] {
        let first_reference = raster_pixel(
            skia_safe::shaders::color(itemrenderer::to_skia_color(&first)),
            &color_space,
        );
        let second_reference = raster_pixel(
            skia_safe::shaders::color(itemrenderer::to_skia_color(&second)),
            &color_space,
        );
        assert_ne!(first_reference, second_reference);
        assert_eq!(raster_pixel(first_shader.clone(), &color_space), first_reference);
        assert_eq!(raster_pixel(hit_shader.clone(), &color_space), first_reference);
        assert_eq!(raster_pixel(second_shader.clone(), &color_space), second_reference);
        assert_eq!(raster_pixel(reloaded_shader.clone(), &color_space), first_reference);
    }
}`;

export const windowsSkiaPerformance = [['lib.rs', original, cached]];
