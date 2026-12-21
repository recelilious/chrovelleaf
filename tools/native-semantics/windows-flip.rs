// SPDX-License-Identifier: Apache-2.0
//! Optional D3D11 presentation for an opaque software-rendered window.
//! The UI thread owns both the CPU buffer and the immediate device context.

use super::{RepaintBufferType, SoftBufferPixel, SoftwareRenderer};
use raw_window_handle::{HasWindowHandle, RawWindowHandle};
use windows::core::Interface;
use windows::Win32::Foundation::{HMODULE, HWND};
use windows::Win32::Graphics::Direct3D::D3D_DRIVER_TYPE_HARDWARE;
use windows::Win32::Graphics::Direct3D11::*;
use windows::Win32::Graphics::Dxgi::{Common::*, *};
use windows::Win32::UI::WindowsAndMessaging::{GetAncestor, GA_ROOTOWNER};
use winit::window::Window;

type Error = Box<dyn std::error::Error>;

pub(super) struct Flip {
    surface: Option<Surface>,
    pixels: Vec<SoftBufferPixel>,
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
        if !opaque
            || std::env::var("CHROVELLEAF_PRESENT").as_deref() != Ok("flip")
            || std::env::var_os("SLINT_LINE_BY_LINE").is_some()
        {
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
        match Surface::create(hwnd, size.width.max(1), size.height.max(1)) {
            Ok(presenter) => {
                if std::env::var_os("CHROVELLEAF_PRESENT_TRACE").is_some() {
                    eprintln!(
                        "Chrovelleaf: DXGI flip, D3D11, BGRA8, three buffers, maximum latency one"
                    );
                }
                Some(Self {
                    surface: Some(presenter),
                    pixels: Vec::new(),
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
    ) -> Result<(), Error> {
        let pitch = width.checked_mul(4).ok_or("invalid BGRA row size")?;
        let len = (width as usize)
            .checked_mul(height as usize)
            .ok_or("invalid surface area")?;
        self.pixels
            .try_reserve(len.saturating_sub(self.pixels.len()))?;
        self.pixels.resize(len, SoftBufferPixel(0));
        renderer.set_repaint_buffer_type(RepaintBufferType::NewBuffer);
        renderer.render(&mut self.pixels[..], width as usize);
        let surface = self.surface.as_mut().ok_or("missing DXGI surface")?;
        if let Err(error) = surface.present(window, width, height, &self.pixels, pitch) {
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
            let mut restored = Surface::create(HWND(handle.hwnd.get() as *mut _), width, height)?;
            restored.present(window, width, height, &self.pixels, pitch)?;
            self.surface = Some(restored);
            if let Some(trace) = &mut self.trace {
                trace.previous = None;
                trace.unknown += 1;
            }
        }
        if let Some(trace) = &mut self.trace {
            trace.sample(&self.surface.as_ref().unwrap().chain);
        }
        Ok(())
    }
}

impl Surface {
    fn create(hwnd: HWND, width: u32, height: u32) -> Result<Self, Error> {
        let mut device = None;
        let mut context = None;
        // SAFETY: use the default hardware adapter and valid output slots.
        unsafe {
            D3D11CreateDevice(
                None,
                D3D_DRIVER_TYPE_HARDWARE,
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
            BufferCount: 3,
            SwapEffect: DXGI_SWAP_EFFECT_FLIP_DISCARD,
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
    ) -> windows::core::Result<()> {
        if self.size != (width, height) {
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
        // SAFETY: back buffer zero is BGRA8 at exactly this extent. Slint's
        // 0xAARRGGBB pixels are BGRA in Windows memory. UpdateSubresource
        // consumes the CPU data during the call, including all rows.
        unsafe {
            let back: ID3D11Texture2D = self.chain.GetBuffer(0)?;
            self.context
                .UpdateSubresource(&back, 0, None, pixels.as_ptr().cast(), pitch, 0);
        }
        window.pre_present_notify();
        // SAFETY: present only the fully uploaded frame on the owning thread.
        unsafe {
            self.chain.Present(1, DXGI_PRESENT(0)).ok()?;
        }
        Ok(())
    }
}
