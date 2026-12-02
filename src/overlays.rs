// SPDX-License-Identifier: Apache-2.0
//! Paint retention for interactive Slint overlays on a winit software window.

use slint::{ComponentHandle, Image, Rgba8Pixel, SharedPixelBuffer, Weak, Window};
use std::cell::RefCell;

/// Supplies the `OverlayExitCapture.sample` callback for one Slint window.
///
/// Register it on the window's global before opening its overlays. Each dismissal
/// uses two software frame snapshots and retains one cropped RGBA image. A
/// missing window or unreadable snapshot returns an empty image.
pub fn exit_paint_sampler<C: ComponentHandle + 'static>(
    component: Weak<C>,
) -> impl Fn(f32, f32, f32, f32, bool) -> Image {
    let black = RefCell::new(None);
    move |x, y, width, height, white_pass| {
        if !white_pass {
            black.replace(None);
        }
        let Some(sample) = component
            .upgrade()
            .and_then(|ui| sample_panel(ui.window(), [x, y, width, height]))
        else {
            black.replace(None);
            return Image::default();
        };
        if white_pass {
            black
                .take()
                .map_or_else(Image::default, |black| restore_alpha(black, sample))
        } else {
            black.replace(Some(sample.clone()));
            Image::from_rgba8(sample)
        }
    }
}

fn sample_panel(window: &Window, bounds: [f32; 4]) -> Option<SharedPixelBuffer<Rgba8Pixel>> {
    let frame = window.take_snapshot().ok()?;
    let [x, y, width, height] = bounds.map(|value| (value * window.scale_factor()).round() as i32);
    if width <= 0 || height <= 0 || width as u32 > frame.width() || height as u32 > frame.height() {
        return None;
    }
    let left = x.max(0);
    let right = x.saturating_add(width).min(frame.width() as i32);
    let top = y.max(0);
    let bottom = y.saturating_add(height).min(frame.height() as i32);
    if left >= right || top >= bottom {
        return None;
    }
    let mut panel = SharedPixelBuffer::<Rgba8Pixel>::new(width as u32, height as u32);
    let source = frame.as_slice();
    let target = panel.make_mut_slice();
    let row_width = (right - left) as usize;
    for row in top..bottom {
        let first = row as usize * frame.width() as usize + left as usize;
        let dest = (row - y) as usize * width as usize + (left - x) as usize;
        target[dest..dest + row_width].copy_from_slice(&source[first..first + row_width]);
    }
    Some(panel)
}

fn restore_alpha(
    mut black: SharedPixelBuffer<Rgba8Pixel>,
    white: SharedPixelBuffer<Rgba8Pixel>,
) -> Image {
    if (black.width(), black.height()) != (white.width(), white.height()) {
        return Image::default();
    }
    for (dark, light) in black.make_mut_slice().iter_mut().zip(white.as_slice()) {
        // The opaque backplates share geometry. Uncaptured pixels are transparent
        // in both buffers. On black, RGB is already premultiplied by content alpha.
        if dark.a != 255 || light.a != 255 {
            *dark = Rgba8Pixel::default();
            continue;
        }
        let mut differences = [
            light.r.saturating_sub(dark.r),
            light.g.saturating_sub(dark.g),
            light.b.saturating_sub(dark.b),
        ];
        differences.sort_unstable();
        dark.a = 255 - differences[1];
        dark.r = dark.r.min(dark.a);
        dark.g = dark.g.min(dark.a);
        dark.b = dark.b.min(dark.a);
    }
    Image::from_rgba8_premultiplied(black)
}
