// SPDX-License-Identifier: Apache-2.0
//! Paint retention for interactive Slint overlays on a winit software window.

use slint::private_unstable_api::re_exports::WindowInner;
use slint::{ComponentHandle, Image, Rgba8Pixel, SharedPixelBuffer, Weak};
use std::{cell::RefCell, ops::Range};

/// Supplies `OverlayExitCapture.has-visible-focus` for one window.
///
/// The pinned Slint runtime can retain the last focus item briefly after hiding
/// a layer. Ignore a hidden item so the host can restore the origin, and leave
/// an independently focused visible item alone.
pub fn exit_focus_guard<C: ComponentHandle + 'static>(component: Weak<C>) -> impl Fn() -> bool {
    move || {
        component.upgrade().is_some_and(|ui| {
            WindowInner::from_pub(ui.window())
                .focus_item
                .borrow()
                .upgrade()
                .is_some_and(|item| item.is_visible())
        })
    }
}

/// Supplies the `OverlayExitCapture.sample` callback for one Slint window.
///
/// Register it on the window's global before opening its overlays. Each dismissal
/// uses two software frame snapshots and retains one cropped RGBA image. A
/// missing window or unreadable snapshot returns an empty image.
pub fn exit_paint_sampler<C: ComponentHandle + 'static>(
    component: Weak<C>,
) -> impl Fn(f32, f32, f32, f32, bool) -> Image {
    let black = RefCell::<Option<PanelCapture>>::new(None);
    move |x, y, width, height, white_pass| {
        if !white_pass {
            black.replace(None);
        }
        let Some(ui) = component.upgrade() else {
            black.replace(None);
            return Image::default();
        };
        let window = ui.window();
        let Ok(frame) = window.take_snapshot() else {
            black.replace(None);
            return Image::default();
        };
        let scale = window.scale_factor();
        let bounds = [x, y, width, height].map(|value| (value * scale).round() as i32);
        if white_pass {
            black
                .take()
                .map_or_else(Image::default, |sample| sample.finish(&frame, bounds))
        } else {
            let Some(sample) = PanelCapture::new(&frame, bounds) else {
                return Image::default();
            };
            let image = Image::from_rgba8(sample.pixels.clone());
            black.replace(Some(sample));
            image
        }
    }
}

struct PanelCapture {
    bounds: [i32; 4],
    frame_size: (u32, u32),
    pixels: SharedPixelBuffer<Rgba8Pixel>,
}

impl PanelCapture {
    fn new(frame: &SharedPixelBuffer<Rgba8Pixel>, bounds: [i32; 4]) -> Option<Self> {
        let rows = crop_rows(frame, bounds)?;
        let [_, _, width, height] = bounds;
        let mut pixels = SharedPixelBuffer::<Rgba8Pixel>::new(width as u32, height as u32);
        let target = pixels.make_mut_slice();
        for (range, row) in rows {
            target[range].copy_from_slice(row);
        }
        Some(Self {
            bounds,
            frame_size: (frame.width(), frame.height()),
            pixels,
        })
    }

    fn finish(mut self, white: &SharedPixelBuffer<Rgba8Pixel>, bounds: [i32; 4]) -> Image {
        if self.bounds != bounds || self.frame_size != (white.width(), white.height()) {
            return Image::default();
        }
        let Some(rows) = crop_rows(white, bounds) else {
            return Image::default();
        };
        // Read the white rows directly into the retained black crop. Off-window
        // pixels in the black crop were initialized to transparent.
        let target = self.pixels.make_mut_slice();
        for (range, row) in rows {
            for (dark, light) in target[range].iter_mut().zip(row) {
                restore_alpha(dark, *light);
            }
        }
        Image::from_rgba8_premultiplied(self.pixels)
    }
}

fn crop_rows(
    frame: &SharedPixelBuffer<Rgba8Pixel>,
    [x, y, width, height]: [i32; 4],
) -> Option<impl Iterator<Item = (Range<usize>, &[Rgba8Pixel])>> {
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
    let source = frame.as_slice();
    let stride = frame.width() as usize;
    let row_width = (right - left) as usize;
    Some((top..bottom).map(move |row| {
        let first = row as usize * stride + left as usize;
        let dest = (row - y) as usize * width as usize + (left - x) as usize;
        (dest..dest + row_width, &source[first..first + row_width])
    }))
}

fn restore_alpha(dark: &mut Rgba8Pixel, light: Rgba8Pixel) {
    // The opaque backplates share geometry. On black, RGB is already
    // premultiplied. The median channel difference tolerates channel rounding.
    if dark.a != 255 || light.a != 255 {
        *dark = Rgba8Pixel::default();
        return;
    }
    let red = light.r.saturating_sub(dark.r);
    let green = light.g.saturating_sub(dark.g);
    let blue = light.b.saturating_sub(dark.b);
    dark.a = 255 - red.max(green).min(blue).max(red.min(green));
    dark.r = dark.r.min(dark.a);
    dark.g = dark.g.min(dark.a);
    dark.b = dark.b.min(dark.a);
}

#[cfg(test)]
mod tests {
    use super::*;

    fn pixels(values: &[(u8, u8, u8, u8)]) -> SharedPixelBuffer<Rgba8Pixel> {
        let mut buffer = SharedPixelBuffer::new(values.len() as u32, 1);
        for (pixel, &(r, g, b, a)) in buffer.make_mut_slice().iter_mut().zip(values) {
            *pixel = Rgba8Pixel::new(r, g, b, a);
        }
        buffer
    }

    #[test]
    fn reconstructs_premultiplied_color_and_transparent_pixels() {
        let black = pixels(&[(64, 0, 0, 255), (0, 0, 0, 255), (0, 0, 0, 0)]);
        let white = pixels(&[(255, 191, 191, 255), (255, 255, 255, 255), (0, 0, 0, 0)]);
        let bounds = [0, 0, 3, 1];
        let alpha = PanelCapture::new(&black, bounds)
            .unwrap()
            .finish(&white, bounds)
            .to_rgba8_premultiplied()
            .unwrap();
        assert_eq!(
            alpha.as_slice(),
            &[
                Rgba8Pixel::new(64, 0, 0, 64),
                Rgba8Pixel::default(),
                Rgba8Pixel::default()
            ]
        );
    }

    #[test]
    fn crops_without_repositioning_viewport_overflow() {
        let frame = pixels(&[(255, 0, 0, 255), (0, 255, 0, 255)]);
        let bounds = [-1, 0, 2, 1];
        let left = PanelCapture::new(&frame, bounds)
            .unwrap()
            .finish(&frame, bounds)
            .to_rgba8_premultiplied()
            .unwrap();
        assert_eq!(
            left.as_slice(),
            &[Rgba8Pixel::default(), frame.as_slice()[0]]
        );
        assert!(PanelCapture::new(&frame, [3, 0, 1, 1]).is_none());
        assert!(PanelCapture::new(&frame, [0, 0, 0, 1]).is_none());
    }

    #[test]
    fn rejects_misaligned_or_resized_white_pass() {
        let black = pixels(&[(0, 0, 0, 255), (0, 0, 0, 255)]);
        let white = pixels(&[(255, 255, 255, 255), (255, 255, 255, 255)]);
        let bounds = [0, 0, 1, 1];
        let misaligned = PanelCapture::new(&black, bounds)
            .unwrap()
            .finish(&white, [1, 0, 1, 1]);
        assert_eq!(misaligned.size().width, 0);
        let smaller = pixels(&[(255, 255, 255, 255)]);
        let resized = PanelCapture::new(&black, bounds)
            .unwrap()
            .finish(&smaller, bounds);
        assert_eq!(resized.size().width, 0);
    }
}
