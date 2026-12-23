// SPDX-License-Identifier: Apache-2.0
//! Optional D3D11 presentation for an opaque software-rendered window.
//! The UI thread owns both the CPU buffer and the immediate device context.

use super::{RepaintBufferType, SoftBufferPixel, SoftwareRenderer};
use raw_window_handle::{HasWindowHandle, RawWindowHandle};
use windows::Win32::Foundation::{HMODULE, HWND, RECT};
use windows::Win32::Graphics::Direct3D::{D3D_DRIVER_TYPE_HARDWARE, D3D_DRIVER_TYPE_WARP};
use windows::Win32::Graphics::Direct3D11::*;
use windows::Win32::Graphics::Dxgi::{Common::*, *};
use windows::Win32::UI::WindowsAndMessaging::{GA_ROOTOWNER, GetAncestor};
use windows::core::Interface;
use winit::window::Window;

type Error = Box<dyn std::error::Error>;

#[derive(Clone, Copy, PartialEq)]
enum Mode {
    Full,
    Dirty,
    Warp,
}

pub(super) struct Flip {
    surface: Option<Surface>,
    pixels: Vec<SoftBufferPixel>,
    mode: Mode,
    valid: Option<(u32, u32, u32)>,
    rects: Vec<RECT>,
    text_damage: Option<TextDamage>,
    trace: Option<RefreshTrace>,
}

struct Surface {
    chain: IDXGISwapChain1,
    context: ID3D11DeviceContext,
    size: (u32, u32),
}

// Optional, bounded diagnostics for the desktop benchmark. Count only pairs
// where both counters advance exactly once. Do not infer a smooth interval
// across disjoint statistics, duplicate observations or a skipped present ID.
#[derive(Default)]
struct RefreshTrace {
    after: Option<std::time::Instant>,
    previous: Option<(u32, u32)>,
    consecutive: u64,
    gaps: u64,
    unknown: u64,
}

impl RefreshTrace {
    fn sample(&mut self, chain: &IDXGISwapChain1) {
        let now = std::time::Instant::now();
        if now
            < *self
                .after
                .get_or_insert(now + std::time::Duration::from_secs(2))
        {
            return;
        }
        let mut data = DXGI_FRAME_STATISTICS::default();
        // SAFETY: a live swap chain and writable storage for the result.
        if unsafe { chain.GetFrameStatistics(&mut data) }.is_err() || data.PresentRefreshCount == 0
        {
            if self.previous.take().is_some() {
                self.unknown += 1;
            }
            return;
        }
        let point = (data.PresentCount, data.PresentRefreshCount);
        if let Some((present, refresh)) = self.previous.replace(point) {
            match (point.0.wrapping_sub(present), point.1.wrapping_sub(refresh)) {
                (1, 1) => self.consecutive += 1,
                (1, 2..) => self.gaps += 1,
                _ => self.unknown += 1,
            }
        }
    }
}

impl Drop for RefreshTrace {
    fn drop(&mut self) {
        eprintln!(
            "Chrovelleaf: DXGI refresh pairs after 2 s: consecutive={}, gaps={}, unknown={}",
            self.consecutive, self.gaps, self.unknown
        );
    }
}

impl Flip {
    // Called once on resume, before the first softbuffer present. Never mix
    // GDI and flip-model presentation on the same HWND.
    pub(super) fn open(window: &Window, opaque: bool) -> Option<Self> {
        let mode = match std::env::var("CHROVELLEAF_PRESENT").as_deref() {
            Ok("flip") => Mode::Full,
            Ok("flip-dirty") => Mode::Dirty,
            Ok("flip-warp") => Mode::Warp,
            _ => return None,
        };
        if !opaque || std::env::var_os("SLINT_LINE_BY_LINE").is_some() {
            return None;
        }
        let RawWindowHandle::Win32(handle) = window.window_handle().ok()?.as_raw() else {
            return None;
        };
        let hwnd = HWND(handle.hwnd.get() as *mut _);
        // SAFETY: this is the live handle borrowed from the window on its owning thread.
        if unsafe { GetAncestor(hwnd, GA_ROOTOWNER) } != hwnd {
            return None;
        }
        let size = window.inner_size();
        match Surface::create(hwnd, size.width.max(1), size.height.max(1), mode) {
            Ok(presenter) => {
                if std::env::var_os("CHROVELLEAF_PRESENT_TRACE").is_some() {
                    eprintln!(
                        "Chrovelleaf: DXGI flip, D3D11, BGRA8, {}, maximum latency one",
                        match mode {
                            Mode::Full => "three buffers",
                            Mode::Dirty => "two buffers, dirty",
                            Mode::Warp => "two buffers, dirty, WARP",
                        }
                    );
                }
                Some(Self {
                    surface: Some(presenter),
                    pixels: Vec::new(),
                    mode,
                    valid: None,
                    rects: Vec::new(),
                    text_damage: (mode != Mode::Full
                        && std::env::var("CHROVELLEAF_TIGHT_DAMAGE").as_deref() == Ok("1"))
                    .then(TextDamage::default),
                    trace: (std::env::var("CHROVELLEAF_PRESENT_TRACE").as_deref() == Ok("frames"))
                        .then(RefreshTrace::default),
                })
            }
            Err(error) => {
                eprintln!("Chrovelleaf: DXGI unavailable, keeping softbuffer ({error})");
                None
            }
        }
    }

    pub(super) fn draw(
        &mut self,
        renderer: &SoftwareRenderer,
        window: &Window,
        width: u32,
        height: u32,
        scale: f32,
    ) -> Result<(), Error> {
        let pitch = width.checked_mul(4).ok_or("invalid BGRA row size")?;
        let len = (width as usize)
            .checked_mul(height as usize)
            .ok_or("invalid surface area")?;
        self.pixels
            .try_reserve(len.saturating_sub(self.pixels.len()))?;
        self.pixels.resize(len, SoftBufferPixel(0));
        // Only the CPU image persists across flips. The two DXGI buffers
        // rotate independently. Equal areas can still have different strides.
        let key = (width, height, scale.to_bits());
        let reuse = self.mode != Mode::Full
            && self.valid.take() == Some(key)
            && std::env::var_os("CHROVELLEAF_FULL_REDRAW").as_deref()
                != Some(std::ffi::OsStr::new("1"));
        // The upstream occlusion hook sets NewBuffer. Switching back to
        // ReusedBuffer clears the partial cache, as does taking a snapshot.
        let partial = reuse && renderer.repaint_buffer_type() == RepaintBufferType::ReusedBuffer;
        renderer.set_repaint_buffer_type(if reuse {
            RepaintBufferType::ReusedBuffer
        } else {
            RepaintBufferType::NewBuffer
        });
        let region = renderer.render(&mut self.pixels[..], width as usize);
        self.rects.clear();
        if partial {
            for (pos, size) in region.iter() {
                let Some(rect) = checked_rect(pos.x, pos.y, size.width, size.height, width, height)
                else {
                    self.rects.clear();
                    break;
                };
                self.rects.push(rect);
            }
        }
        if let Some(history) = &mut self.text_damage {
            history.refine(
                &mut self.rects,
                bytemuck::cast_slice(&self.pixels),
                width as usize,
            );
        }
        let surface = self.surface.as_mut().ok_or("missing DXGI surface")?;
        let visible =
            match surface.present(window, width, height, &self.pixels, pitch, &mut self.rects) {
                Ok(visible) => visible,
                Err(error) => {
                    if !matches!(
                        error.code(),
                        DXGI_ERROR_DEVICE_REMOVED | DXGI_ERROR_DEVICE_RESET
                    ) {
                        return Err(error.into());
                    }
                    // A display change can invalidate the D3D device. Release the
                    // single chain allowed on this HWND, then retry the same pixels
                    // once. Do not run Slint bindings or application callbacks twice.
                    let Surface { chain, context, .. } = self.surface.take().unwrap();
                    drop(chain);
                    // SAFETY: the immediate context is ours, with no live back-buffer
                    // references. Drain deferred destruction before replacing the chain.
                    unsafe {
                        context.ClearState();
                        context.Flush();
                    }
                    drop(context);
                    let RawWindowHandle::Win32(handle) = window.window_handle()?.as_raw() else {
                        return Err("lost the Win32 window".into());
                    };
                    let mut restored = Surface::create(
                        HWND(handle.hwnd.get() as *mut _),
                        width,
                        height,
                        self.mode,
                    )?;
                    let visible =
                        restored.present(window, width, height, &self.pixels, pitch, &mut [])?;
                    self.surface = Some(restored);
                    if let Some(trace) = &mut self.trace {
                        trace.previous = None;
                        trace.unknown += 1;
                    }
                    visible
                }
            };
        if self.mode != Mode::Full && visible {
            self.valid = Some(key);
        }
        if let Some(trace) = &mut self.trace {
            trace.sample(&self.surface.as_ref().unwrap().chain);
        }
        Ok(())
    }
}

// Reject an entire partial update on invalid damage or full coverage. Empty
// damage also presents a complete image, including on exposure redraws.
fn checked_rect(left: i32, top: i32, w: u32, h: u32, width: u32, height: u32) -> Option<RECT> {
    let right = left.checked_add_unsigned(w)?;
    let bottom = top.checked_add_unsigned(h)?;
    if left < 0
        || top < 0
        || w == 0
        || h == 0
        || right as u32 > width
        || bottom as u32 > height
        || (w, h) == (width, height)
    {
        return None;
    }
    Some(RECT {
        left,
        top,
        right,
        bottom,
    })
}

// Slint invalidates the visible input rectangle even for a one-character
// edit. Compare the largest stable box with the last frame before upload.
// Never infer ink extents from byte positions or font metrics.
#[derive(Default)]
struct TextDamage {
    last: Option<RECT>,
    rows: Vec<u32>,
}

impl TextDamage {
    fn refine(&mut self, rects: &mut Vec<RECT>, pixels: &[u32], stride: usize) {
        let previous = self.last.take();
        let area = |r: &RECT| (r.right - r.left) as usize * (r.bottom - r.top) as usize;
        let Some((index, &rect)) = rects.iter().enumerate().max_by_key(|(_, r)| area(r)) else {
            return;
        };
        // Bound retained storage to 512 KiB. Avoid adding work to tiny
        // updates and dense animations. A gap invalidates the whole history.
        let len = area(&rect);
        if !(4096..=131072).contains(&len) || len > pixels.len() / 4 * 3 {
            return;
        }
        let width = (rect.right - rect.left) as usize;
        let source = |y: i32| {
            let offset = y as usize * stride + rect.left as usize;
            &pixels[offset..offset + width]
        };
        self.last = Some(rect);
        if previous != Some(rect) {
            self.rows.clear();
            self.rows.reserve_exact(len);
            for y in rect.top..rect.bottom {
                self.rows.extend_from_slice(source(y));
            }
            return;
        }
        let mut changed = RECT {
            left: rect.right,
            top: rect.bottom,
            right: rect.left,
            bottom: rect.top,
        };
        for (y, old) in (rect.top..rect.bottom).zip(self.rows.chunks_exact_mut(width)) {
            let row = source(y);
            if row == old {
                continue;
            }
            let first = row
                .iter()
                .zip(old.iter())
                .position(|(a, b)| a != b)
                .unwrap();
            let last = row
                .iter()
                .zip(old.iter())
                .rposition(|(a, b)| a != b)
                .unwrap();
            changed.left = changed.left.min(rect.left + first as i32);
            changed.right = changed.right.max(rect.left + last as i32 + 1);
            changed.top = changed.top.min(y);
            changed.bottom = y + 1;
            old[first..=last].copy_from_slice(&row[first..=last]);
        }
        if changed.top < changed.bottom {
            rects[index] = changed;
        } else if rects.len() > 1 {
            rects.remove(index);
        }
    }
}

impl Surface {
    fn create(hwnd: HWND, width: u32, height: u32, mode: Mode) -> Result<Self, Error> {
        let dirty = mode != Mode::Full;
        let driver = if mode == Mode::Warp {
            D3D_DRIVER_TYPE_WARP
        } else {
            D3D_DRIVER_TYPE_HARDWARE
        };
        let mut device = None;
        let mut context = None;
        // SAFETY: both driver types take a null adapter and valid output slots.
        unsafe {
            D3D11CreateDevice(
                None,
                driver,
                HMODULE::default(),
                D3D11_CREATE_DEVICE_BGRA_SUPPORT,
                None,
                D3D11_SDK_VERSION,
                Some(&mut device),
                None,
                Some(&mut context),
            )?;
        }
        let device = device.ok_or("missing D3D11 device")?;
        let context = context.ok_or("missing D3D11 context")?;
        let dxgi: IDXGIDevice1 = device.cast()?;
        let desc = DXGI_SWAP_CHAIN_DESC1 {
            Width: width,
            Height: height,
            Format: DXGI_FORMAT_B8G8R8A8_UNORM,
            SampleDesc: DXGI_SAMPLE_DESC {
                Count: 1,
                Quality: 0,
            },
            BufferUsage: DXGI_USAGE_RENDER_TARGET_OUTPUT,
            BufferCount: if dirty { 2 } else { 3 },
            SwapEffect: if dirty {
                DXGI_SWAP_EFFECT_FLIP_SEQUENTIAL
            } else {
                DXGI_SWAP_EFFECT_FLIP_DISCARD
            },
            AlphaMode: DXGI_ALPHA_MODE_IGNORE,
            ..Default::default()
        };
        // SAFETY: the factory belongs to the device's adapter, the descriptor
        // outlives the call and winit retains the window until suspend.
        let chain = unsafe {
            let factory: IDXGIFactory2 = dxgi.GetAdapter()?.GetParent()?;
            dxgi.SetMaximumFrameLatency(1)?;
            factory
                .MakeWindowAssociation(hwnd, DXGI_MWA_NO_ALT_ENTER | DXGI_MWA_NO_WINDOW_CHANGES)?;
            factory.CreateSwapChainForHwnd(&device, hwnd, &desc, None, None)?
        };
        Ok(Self {
            chain,
            context,
            size: (width, height),
        })
    }

    fn present(
        &mut self,
        window: &Window,
        width: u32,
        height: u32,
        pixels: &[SoftBufferPixel],
        pitch: u32,
        rects: &mut [RECT],
    ) -> windows::core::Result<bool> {
        let resized = self.size != (width, height);
        if resized {
            // SAFETY: no previous back buffer is retained across frames.
            unsafe {
                self.chain.ResizeBuffers(
                    0,
                    width,
                    height,
                    DXGI_FORMAT_UNKNOWN,
                    DXGI_SWAP_CHAIN_FLAG(0),
                )?;
            }
            self.size = (width, height);
        }
        let full = resized || rects.is_empty();
        // SAFETY: back buffer zero is BGRA8 at exactly this extent. Slint's
        // 0xAARRGGBB pixels are BGRA in Windows memory. UpdateSubresource
        // consumes the CPU data during the call, including all rows.
        unsafe {
            let back: ID3D11Texture2D = self.chain.GetBuffer(0)?;
            if full {
                self.context
                    .UpdateSubresource(&back, 0, None, pixels.as_ptr().cast(), pitch, 0);
            } else {
                // checked_rect bounds every row against this CPU image. Keep
                // the full source pitch even when copying a narrow strip.
                for rect in rects.iter() {
                    let area = D3D11_BOX {
                        left: rect.left as u32,
                        top: rect.top as u32,
                        right: rect.right as u32,
                        bottom: rect.bottom as u32,
                        front: 0,
                        back: 1,
                    };
                    let offset = rect.top as usize * width as usize + rect.left as usize;
                    self.context.UpdateSubresource(
                        &back,
                        0,
                        Some(&area),
                        pixels[offset..].as_ptr().cast(),
                        pitch,
                        0,
                    );
                }
            }
        }
        window.pre_present_notify();
        // SAFETY: the sequential chain receives exactly the non-overlapping
        // rectangles just overwritten from the authoritative CPU image. DXGI
        // consumes the array synchronously. Never reuse a status-only frame.
        let status = unsafe {
            if full {
                self.chain.Present(1, DXGI_PRESENT(0))
            } else {
                self.chain.Present1(
                    1,
                    DXGI_PRESENT(0),
                    &DXGI_PRESENT_PARAMETERS {
                        DirtyRectsCount: rects.len() as u32,
                        pDirtyRects: rects.as_mut_ptr(),
                        ..Default::default()
                    },
                )
            }
        };
        status.ok()?;
        Ok(status.0 == 0)
    }
}
