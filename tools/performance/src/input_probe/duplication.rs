use std::time::Instant;

use serde::Serialize;
use windows::core::Interface;
use windows::Win32::Foundation::{HMODULE, HWND, POINT};
use windows::Win32::Graphics::Direct3D::D3D_DRIVER_TYPE_UNKNOWN;
use windows::Win32::Graphics::Direct3D11::{
    D3D11CreateDevice, ID3D11DeviceContext, ID3D11Texture2D, D3D11_BOX, D3D11_CPU_ACCESS_READ,
    D3D11_CREATE_DEVICE_BGRA_SUPPORT, D3D11_MAPPED_SUBRESOURCE, D3D11_MAP_READ, D3D11_SDK_VERSION,
    D3D11_TEXTURE2D_DESC, D3D11_USAGE_STAGING,
};
use windows::Win32::Graphics::Dxgi::Common::{
    DXGI_FORMAT_B8G8R8A8_UNORM, DXGI_MODE_ROTATION_IDENTITY, DXGI_SAMPLE_DESC,
};
use windows::Win32::Graphics::Dxgi::{
    CreateDXGIFactory1, IDXGIAdapter1, IDXGIFactory1, IDXGIOutput1, IDXGIOutputDuplication,
    IDXGIResource, DXGI_ERROR_NOT_FOUND, DXGI_ERROR_WAIT_TIMEOUT, DXGI_OUTDUPL_FRAME_INFO,
    DXGI_OUTPUT_DESC,
};
use windows::Win32::Graphics::Gdi::{
    ClientToScreen, MonitorFromWindow, HMONITOR, MONITOR_DEFAULTTONULL,
};
use windows::Win32::UI::WindowsAndMessaging::WindowFromPoint;

use super::decode_marker;

type Error = Box<dyn std::error::Error>;

pub(crate) fn frame_rgb(id: u16) -> [u8; 3] {
    [0, 4, 8].map(|shift| 12 + (((id >> shift) & 0x0f) as u8) * 16)
}

pub(crate) fn decode_frame(rgb: [u8; 3]) -> Option<u16> {
    let [lo, middle, hi] = rgb.map(|channel| u16::from(channel / 16));
    let id = lo | (middle << 4) | (hi << 8);
    let expected = frame_rgb(id);
    rgb.into_iter()
        .zip(expected)
        .all(|(actual, reference)| actual.abs_diff(reference) <= 2)
        .then_some(id)
}

#[derive(Serialize)]
pub(crate) struct MarkerFrame {
    pub sequence: u16,
    pub desktop_image_qpc: i64,
    accumulated_frames: u32,
}

#[derive(Default, Serialize)]
pub(crate) struct Report {
    pub markers: Vec<MarkerFrame>,
    desktop_updates: u64,
    pointer_only_updates: u64,
    accumulated_extra_desktop_updates: u64,
    unreadable_marker_updates: u64,
    window_visibility_or_position_mismatch_updates: u64,
}

pub(crate) struct Capture {
    source: IDXGIOutputDuplication,
    context: ID3D11DeviceContext,
    pixel: ID3D11Texture2D,
    area: D3D11_BOX,
    window: HWND,
    sample_offset: i32,
    screen_point: POINT,
    decode: fn([u8; 3]) -> Option<u16>,
}

impl Capture {
    pub fn open(window: HWND, sample_offset: i32) -> Result<Self, Error> {
        Self::open_with_decoder(window, sample_offset, |rgb| {
            decode_marker(rgb).map(u16::from)
        })
    }

    pub fn open_with_decoder(
        window: HWND,
        sample_offset: i32,
        decode: fn([u8; 3]) -> Option<u16>,
    ) -> Result<Self, Error> {
        let screen_point = marker_point(window, sample_offset)?;
        // The window was created in this process and stays open while capturing.
        let monitor = unsafe { MonitorFromWindow(window, MONITOR_DEFAULTTONULL) };
        let (adapter, output, desc) = find_output(monitor)?;
        if desc.Rotation != DXGI_MODE_ROTATION_IDENTITY {
            return Err("Desktop Duplication probe requires a landscape, unrotated output".into());
        }
        let bounds = desc.DesktopCoordinates;
        if !(bounds.left..bounds.right).contains(&screen_point.x)
            || !(bounds.top..bounds.bottom).contains(&screen_point.y)
        {
            return Err("benchmark marker is outside the selected display".into());
        }
        let x = (screen_point.x - bounds.left) as u32;
        let y = (screen_point.y - bounds.top) as u32;
        let mut device = None;
        let mut context = None;
        // DXGI requires the device to be created on the adapter driving this output.
        unsafe {
            D3D11CreateDevice(
                &adapter,
                D3D_DRIVER_TYPE_UNKNOWN,
                HMODULE::default(),
                D3D11_CREATE_DEVICE_BGRA_SUPPORT,
                None,
                D3D11_SDK_VERSION,
                Some(&mut device),
                None,
                Some(&mut context),
            )
        }
        .map_err(|error| format!("D3D11CreateDevice: {error}"))?;
        let device = device.ok_or("D3D11 did not provide a device")?;
        let context = context.ok_or("D3D11 did not provide an immediate context")?;
        let source = unsafe { output.DuplicateOutput(&device) }
            .map_err(|error| format!("IDXGIOutput1::DuplicateOutput: {error}"))?;
        let mode = unsafe { source.GetDesc() }.ModeDesc;
        if x >= mode.Width || y >= mode.Height || mode.Format != DXGI_FORMAT_B8G8R8A8_UNORM {
            return Err(
                "Desktop Duplication returned an unsupported surface or marker position".into(),
            );
        }
        let mut pixel = None;
        // Only the center pixel of the benchmark marker is transferred to CPU memory.
        unsafe {
            device.CreateTexture2D(
                &D3D11_TEXTURE2D_DESC {
                    Width: 1,
                    Height: 1,
                    MipLevels: 1,
                    ArraySize: 1,
                    Format: DXGI_FORMAT_B8G8R8A8_UNORM,
                    SampleDesc: DXGI_SAMPLE_DESC {
                        Count: 1,
                        Quality: 0,
                    },
                    Usage: D3D11_USAGE_STAGING,
                    CPUAccessFlags: D3D11_CPU_ACCESS_READ.0 as u32,
                    ..Default::default()
                },
                None,
                Some(&mut pixel),
            )
        }?;
        Ok(Self {
            source,
            context,
            pixel: pixel.ok_or("D3D11 did not provide a staging texture")?,
            area: D3D11_BOX {
                left: x,
                top: y,
                front: 0,
                right: x + 1,
                bottom: y + 1,
                back: 1,
            },
            window,
            sample_offset,
            screen_point,
            decode,
        })
    }

    pub fn collect(&self, deadline: Instant) -> Result<Report, Error> {
        let mut report = Report::default();
        while Instant::now() < deadline {
            let mut info = DXGI_OUTDUPL_FRAME_INFO::default();
            let mut resource = None;
            // A finite timeout lets the sampler finish even when the desktop is static.
            match unsafe { self.source.AcquireNextFrame(20, &mut info, &mut resource) } {
                Ok(()) => {
                    let collected = self.collect_frame(&mut report, &info, resource);
                    unsafe { self.source.ReleaseFrame() }?;
                    collected?;
                }
                Err(error) if error.code() == DXGI_ERROR_WAIT_TIMEOUT => {}
                Err(error) => return Err(format!("AcquireNextFrame: {error}").into()),
            }
        }
        Ok(report)
    }

    fn collect_frame(
        &self,
        report: &mut Report,
        info: &DXGI_OUTDUPL_FRAME_INFO,
        resource: Option<IDXGIResource>,
    ) -> Result<(), Error> {
        if info.LastPresentTime == 0 {
            report.pointer_only_updates += 1;
            return Ok(());
        }
        report.desktop_updates += 1;
        report.accumulated_extra_desktop_updates +=
            u64::from(info.AccumulatedFrames.saturating_sub(1));
        if unsafe { WindowFromPoint(self.screen_point) } != self.window
            || marker_point(self.window, self.sample_offset)? != self.screen_point
        {
            report.window_visibility_or_position_mismatch_updates += 1;
            return Ok(());
        }
        let resource = resource.ok_or("DXGI did not provide a desktop resource")?;
        let surface = resource.cast::<ID3D11Texture2D>()?;
        let sequence = self.decode_texture(&surface)?;
        if let Some(sequence) = sequence {
            if report
                .markers
                .last()
                .is_none_or(|last| sequence > last.sequence)
            {
                report.markers.push(MarkerFrame {
                    sequence,
                    desktop_image_qpc: info.LastPresentTime,
                    accumulated_frames: info.AccumulatedFrames,
                });
            }
        } else {
            report.unreadable_marker_updates += 1;
        }
        Ok(())
    }

    fn decode_texture(&self, desktop_texture: &ID3D11Texture2D) -> Result<Option<u16>, Error> {
        let mut mapped = D3D11_MAPPED_SUBRESOURCE::default();
        // The source area was checked against the output bounds. The acquired frame
        // stays alive until after unmapping the initialized one-pixel staging texture.
        let result = unsafe {
            self.context.CopySubresourceRegion(
                &self.pixel,
                0,
                0,
                0,
                0,
                desktop_texture,
                0,
                Some(&self.area),
            );
            self.context
                .Map(&self.pixel, 0, D3D11_MAP_READ, 0, Some(&mut mapped))?;
            let pixel = mapped.pData.cast::<u8>();
            let rgb = [*pixel.add(2), *pixel.add(1), *pixel];
            self.context.Unmap(&self.pixel, 0);
            (self.decode)(rgb)
        };
        Ok(result)
    }
}

fn marker_point(window: HWND, offset: i32) -> Result<POINT, Error> {
    let mut point = POINT {
        x: offset,
        y: offset,
    };
    if !unsafe { ClientToScreen(window, &mut point) }.as_bool() {
        return Err("ClientToScreen could not locate the marker".into());
    }
    Ok(point)
}

fn find_output(
    monitor: HMONITOR,
) -> Result<(IDXGIAdapter1, IDXGIOutput1, DXGI_OUTPUT_DESC), Error> {
    let factory: IDXGIFactory1 = unsafe { CreateDXGIFactory1() }?;
    for adapter_index in 0.. {
        let adapter = match unsafe { factory.EnumAdapters1(adapter_index) } {
            Ok(adapter) => adapter,
            Err(error) if error.code() == DXGI_ERROR_NOT_FOUND => break,
            Err(error) => return Err(error.into()),
        };
        for output_index in 0.. {
            let output = match unsafe { adapter.EnumOutputs(output_index) } {
                Ok(output) => output,
                Err(error) if error.code() == DXGI_ERROR_NOT_FOUND => break,
                Err(error) => return Err(error.into()),
            };
            let desc = unsafe { output.GetDesc() }?;
            if desc.AttachedToDesktop.as_bool() && desc.Monitor == monitor {
                return Ok((adapter, output.cast()?, desc));
            }
        }
    }
    Err("DXGI could not find the benchmark window's attached display".into())
}

#[cfg(test)]
mod tests {
    use super::{decode_frame, frame_rgb};

    #[test]
    fn changing_viewport_markers_round_trip_without_wrapping() {
        for sequence in 0..=4095 {
            assert_eq!(decode_frame(frame_rgb(sequence)), Some(sequence));
        }
        assert_eq!(decode_frame([229; 3]), None);
    }
}
