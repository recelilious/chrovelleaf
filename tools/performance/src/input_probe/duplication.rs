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
    DXGI_FORMAT_B8G8R8A8_UNORM, DXGI_MODE_DESC, DXGI_MODE_ROTATION_IDENTITY, DXGI_SAMPLE_DESC,
};
use windows::Win32::Graphics::Dxgi::{
    CreateDXGIFactory1, IDXGIAdapter1, IDXGIFactory1, IDXGIOutput1, IDXGIOutputDuplication,
    IDXGIResource, DXGI_ERROR_NOT_FOUND, DXGI_ERROR_WAIT_TIMEOUT, DXGI_OUTDUPL_FRAME_INFO,
    DXGI_OUTPUT_DESC,
};
use windows::Win32::Graphics::Gdi::{
    ClientToScreen, MonitorFromWindow, HMONITOR, MONITOR_DEFAULTTONULL,
};
use windows::Win32::UI::WindowsAndMessaging::{IsChild, WindowFromPoint};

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

struct Surface {
    source: IDXGIOutputDuplication,
    context: ID3D11DeviceContext,
    pixel: ID3D11Texture2D,
    area: D3D11_BOX,
    window: HWND,
    client_point: POINT,
    screen_point: POINT,
    mode: DXGI_MODE_DESC,
}

pub(crate) struct Capture {
    surface: Surface,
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
        let point = POINT {
            x: sample_offset,
            y: sample_offset,
        };
        Ok(Self {
            surface: Surface::open(window, point, 1, 1)?,
            decode,
        })
    }
}

impl Surface {
    fn open(window: HWND, client_point: POINT, width: u32, height: u32) -> Result<Self, Error> {
        let screen_point = screen_point(window, client_point)?;
        // The fixture keeps this window open while capturing.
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
        if x + width > mode.Width
            || y + height > mode.Height
            || mode.Format != DXGI_FORMAT_B8G8R8A8_UNORM
        {
            return Err(
                "Desktop Duplication returned an unsupported surface or marker position".into(),
            );
        }
        let mut pixel = None;
        // Only the requested region is transferred to CPU memory.
        unsafe {
            device.CreateTexture2D(
                &D3D11_TEXTURE2D_DESC {
                    Width: width,
                    Height: height,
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
                right: x + width,
                bottom: y + height,
                back: 1,
            },
            window,
            client_point,
            screen_point,
            mode,
        })
    }

    fn collect(
        &self,
        deadline: Instant,
        done: impl Fn() -> bool,
        mut observe: impl FnMut(&DXGI_OUTDUPL_FRAME_INFO, Option<IDXGIResource>) -> Result<(), Error>,
    ) -> Result<(), Error> {
        while Instant::now() < deadline && !done() {
            let mut info = DXGI_OUTDUPL_FRAME_INFO::default();
            let mut resource = None;
            match unsafe { self.source.AcquireNextFrame(20, &mut info, &mut resource) } {
                Ok(()) => {
                    let observed = observe(&info, resource);
                    unsafe { self.source.ReleaseFrame() }?;
                    observed?;
                }
                Err(error) if error.code() == DXGI_ERROR_WAIT_TIMEOUT => {}
                Err(error) => return Err(format!("AcquireNextFrame: {error}").into()),
            }
        }
        Ok(())
    }

    fn visible(&self) -> Result<bool, Error> {
        let at_crop = unsafe { WindowFromPoint(self.screen_point) };
        Ok(
            (at_crop == self.window || unsafe { IsChild(self.window, at_crop) }.as_bool())
                && screen_point(self.window, self.client_point)? == self.screen_point,
        )
    }

    fn read_texture<T>(
        &self,
        desktop_texture: &ID3D11Texture2D,
        read: impl FnOnce(*const u8, usize) -> T,
    ) -> Result<T, Error> {
        let mut mapped = D3D11_MAPPED_SUBRESOURCE::default();
        // The collected frame stays alive through unmap. Readers either copy
        // the validated texture region or decode its first pixel.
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
            let result = read(mapped.pData.cast(), mapped.RowPitch as usize);
            self.context.Unmap(&self.pixel, 0);
            result
        };
        Ok(result)
    }
}

impl Capture {
    pub fn collect(&self, deadline: Instant) -> Result<Report, Error> {
        self.collect_matching(deadline, |prev, next| next > prev)
    }

    pub fn collect_changes(&self, deadline: Instant) -> Result<Report, Error> {
        self.collect_matching(deadline, |prev, next| next != prev)
    }

    fn collect_matching(
        &self,
        deadline: Instant,
        accept: fn(u16, u16) -> bool,
    ) -> Result<Report, Error> {
        let mut report = Report::default();
        self.surface.collect(
            deadline,
            || false,
            |info, resource| self.collect_frame(&mut report, info, resource, accept),
        )?;
        Ok(report)
    }

    fn collect_frame(
        &self,
        report: &mut Report,
        info: &DXGI_OUTDUPL_FRAME_INFO,
        resource: Option<IDXGIResource>,
        accept: fn(u16, u16) -> bool,
    ) -> Result<(), Error> {
        if info.LastPresentTime == 0 {
            report.pointer_only_updates += 1;
            return Ok(());
        }
        report.desktop_updates += 1;
        report.accumulated_extra_desktop_updates +=
            u64::from(info.AccumulatedFrames.saturating_sub(1));
        if !self.surface.visible()? {
            report.window_visibility_or_position_mismatch_updates += 1;
            return Ok(());
        }
        let resource = resource.ok_or("DXGI did not provide a desktop resource")?;
        let surface = resource.cast::<ID3D11Texture2D>()?;
        let sequence = self.surface.read_texture(&surface, |pixel, _| {
            (self.decode)(unsafe { [*pixel.add(2), *pixel.add(1), *pixel] })
        })?;
        if let Some(sequence) = sequence {
            if report
                .markers
                .last()
                .is_none_or(|last| accept(last.sequence, sequence))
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
}

fn screen_point(window: HWND, mut point: POINT) -> Result<POINT, Error> {
    if !unsafe { ClientToScreen(window, &mut point) }.as_bool() {
        return Err("ClientToScreen could not locate the marker".into());
    }
    Ok(point)
}

#[derive(Serialize)]
pub(crate) struct PopoverImage {
    pub phase: u16,
    pub opacity_code: u16,
    pub swatch: [u8; 3],
    pub qpc: i64,
    accumulated_frames: u32,
}

#[derive(Default, Serialize)]
pub(crate) struct PopoverCapture {
    pub images: Vec<PopoverImage>,
    pub mode: [u32; 4],
    desktop_updates: u64,
    pointer_only_updates: u64,
    pub extra_accumulated_updates: u64,
    pub unreadable_updates: u64,
    pub hidden_or_moved_updates: u64,
    pub inactive_updates: u64,
    pub repeated_images: u64,
}

pub(crate) fn marker_strip(
    window: HWND,
    [phase_x, progress_x, swatch_x]: [i32; 3],
    y: i32,
    ready: &std::sync::atomic::AtomicBool,
    stop: &std::sync::atomic::AtomicBool,
    deadline: Instant,
) -> Result<PopoverCapture, Error> {
    use std::sync::atomic::Ordering;
    use windows::Win32::UI::WindowsAndMessaging::GetForegroundWindow;

    let surface = Surface::open(
        window,
        POINT { x: phase_x, y },
        (swatch_x - phase_x + 1) as u32,
        1,
    )?;
    let destinations = [phase_x, progress_x, swatch_x]
        .map(|x| screen_point(window, POINT { x, y }))
        .into_iter()
        .collect::<Result<Vec<_>, _>>()?;
    let refresh = surface.mode.RefreshRate;
    let mut report = PopoverCapture {
        mode: [
            surface.mode.Width,
            surface.mode.Height,
            refresh.Numerator,
            refresh.Denominator,
        ],
        ..Default::default()
    };
    ready.store(true, Ordering::Release);
    surface.collect(
        deadline,
        || stop.load(Ordering::Acquire),
        |info, resource| {
            if info.LastPresentTime == 0 {
                report.pointer_only_updates += 1;
                return Ok(());
            }
            report.desktop_updates += 1;
            report.extra_accumulated_updates += u64::from(info.AccumulatedFrames.saturating_sub(1));
            if unsafe { GetForegroundWindow() } != window {
                report.inactive_updates += 1;
                return Ok(());
            }
            if !surface.visible()?
                || destinations
                    .iter()
                    .any(|&point| unsafe { WindowFromPoint(point) } != window)
            {
                report.hidden_or_moved_updates += 1;
                return Ok(());
            }
            let texture = resource
                .ok_or("DXGI did not include the desktop image")?
                .cast()?;
            let [phase, opacity, swatch] = surface.read_texture(&texture, |pixels, _| {
                [phase_x, progress_x, swatch_x].map(|x| {
                    // Each x lies within the one-row staging region.
                    let pixel = unsafe { pixels.add((x - phase_x) as usize * 4) };
                    unsafe { [*pixel.add(2), *pixel.add(1), *pixel] }
                })
            })?;
            let Some((phase, opacity_code)) = decode_frame(phase).zip(decode_frame(opacity)) else {
                report.unreadable_updates += 1;
                return Ok(());
            };
            if report.images.last().is_some_and(|last| {
                (last.phase, last.opacity_code, last.swatch) == (phase, opacity_code, swatch)
            }) {
                report.repeated_images += 1;
            } else {
                report.images.push(PopoverImage {
                    phase,
                    opacity_code,
                    swatch,
                    qpc: info.LastPresentTime,
                    accumulated_frames: info.AccumulatedFrames,
                });
            }
            Ok(())
        },
    )?;
    Ok(report)
}

pub(crate) fn switch_crops(
    directory: &std::path::Path,
    seconds: u64,
    projected: bool,
) -> Result<serde_json::Value, Error> {
    use std::fs::{self, File};
    use std::io::{BufWriter, Write};
    use std::thread::sleep;
    use std::time::Duration;
    use windows::core::w;
    use windows::Win32::Graphics::Gdi::{GetMonitorInfoW, MONITORINFO, MONITOR_DEFAULTTONEAREST};
    use windows::Win32::System::Performance::QueryPerformanceFrequency;
    use windows::Win32::UI::HiDpi::{
        GetDpiForWindow, SetThreadDpiAwarenessContext, DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        FindWindowW, GetClassNameW, GetClientRect, SetWindowPos, HWND_TOPMOST, SWP_NOACTIVATE,
        SWP_NOSIZE, SWP_SHOWWINDOW,
    };

    // This standalone capture command uses physical pixels throughout.
    unsafe { SetThreadDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2) };
    let started = Instant::now();
    let mut client = Default::default();
    let (window, viewport) = loop {
        let window = if projected {
            projected_switch_window()
        } else {
            unsafe { FindWindowW(None, w!("Chrovelleaf Switch live #202")) }.ok()
        };
        if let Some(window) = window {
            // Winit can create the HWND before applying Slint's declared client size.
            if unsafe { GetClientRect(window, &mut client) }.is_ok() {
                if let Some(viewport) = switch_viewport(client.right, client.bottom, projected) {
                    break (window, viewport);
                }
            }
        }
        if started.elapsed() >= Duration::from_secs(12) {
            return Err(format!(
                "could not find a 320x120 packaged Switch client (last size {}x{})",
                client.right, client.bottom
            )
            .into());
        }
        sleep(Duration::from_millis(40));
    };
    let dpi = unsafe { GetDpiForWindow(window) };
    let mut class = [0; 128];
    let class_len = unsafe { GetClassNameW(window, &mut class) }.max(0) as usize;
    let monitor = unsafe { MonitorFromWindow(window, MONITOR_DEFAULTTONEAREST) };
    let mut bounds = MONITORINFO {
        cbSize: std::mem::size_of::<MONITORINFO>() as u32,
        ..Default::default()
    };
    if !unsafe { GetMonitorInfoW(monitor, &mut bounds) }.as_bool() {
        return Err("could not locate the Switch capture display".into());
    }
    // Move only the dedicated fixture to a stable, visible point before
    // duplicating the output. It closes itself after the final sample.
    unsafe {
        SetWindowPos(
            window,
            Some(HWND_TOPMOST),
            bounds.rcWork.left + 48,
            bounds.rcWork.top + 80,
            0,
            0,
            SWP_NOSIZE | SWP_NOACTIVATE | SWP_SHOWWINDOW,
        )
    }?;
    let (left, top, width, height) = (128, 32, 64_u32, 52_u32);
    let origin = POINT {
        x: left + viewport.x,
        y: top + viewport.y,
    };
    let surface = Surface::open(window, origin, width, height)?;
    let show_deadline = Instant::now() + Duration::from_secs(2);
    while !surface.visible()? {
        if Instant::now() >= show_deadline {
            return Err("the Switch client crop is covered or moved before capture".into());
        }
        sleep(Duration::from_millis(20));
    }
    let mut frequency = 0;
    unsafe { QueryPerformanceFrequency(&mut frequency) }?;
    let mut rows = Vec::new();
    let mut missing = 0;
    let mut pointer_only = 0;
    let mut frames = BufWriter::new(File::create(directory.join("native-frames.bgra"))?);
    fs::write(directory.join("ready"), [])?;
    let mut crop = Vec::with_capacity((width * height * 4) as usize);
    let completion = directory.join("native-events.tsv");
    surface.collect(
        Instant::now() + Duration::from_secs(seconds),
        || completion.exists(),
        |info, resource| {
            if info.LastPresentTime == 0 {
                pointer_only += 1;
                return Ok(());
            }
            if !surface.visible()? {
                missing += 1;
                return Ok(());
            }
            let texture = resource
                .ok_or("DXGI did not provide a desktop resource")?
                .cast()?;
            crop.clear();
            surface.read_texture(&texture, |pixels, pitch| {
                for row in 0..height as usize {
                    // The GPU staging texture contains height rows of pitch bytes.
                    crop.extend_from_slice(unsafe {
                        std::slice::from_raw_parts(pixels.add(row * pitch), width as usize * 4)
                    });
                }
            })?;
            frames.write_all(&crop)?;
            rows.push([info.LastPresentTime, i64::from(info.AccumulatedFrames)]);
            Ok(())
        },
    )?;
    frames.flush()?;
    Ok(serde_json::json!({
        "source": "DXGI Desktop Duplication", "input": "Slint WindowEvent", "frequency": frequency,
        "window_class": String::from_utf16_lossy(&class[..class_len]),
        "dpi": dpi,
        "client_size": [client.right, client.bottom], "viewport_origin": [viewport.x, viewport.y],
        "rect": [left, top, width as i32, height as i32],
        "mode": [surface.mode.Width, surface.mode.Height, surface.mode.RefreshRate.Numerator, surface.mode.RefreshRate.Denominator],
        "frames": rows, "occluded_or_moved": missing, "pointer_only": pointer_only,
    }))
}

fn switch_viewport(width: i32, height: i32, projected: bool) -> Option<POINT> {
    let extra = width - 320;
    // XWayland can surround the guest surface with a transparent shadow margin.
    // The phase and thumb checks validate the crop against the guest coordinates.
    let supported = extra == 0 || (projected && (1..=128).contains(&extra) && extra % 2 == 0);
    (supported && height - 120 == extra).then_some(POINT {
        x: extra / 2,
        y: extra / 2,
    })
}

fn projected_switch_window() -> Option<HWND> {
    use windows::core::BOOL;
    use windows::Win32::Foundation::LPARAM;
    use windows::Win32::UI::WindowsAndMessaging::{EnumWindows, GetWindowTextW};

    unsafe extern "system" fn visit(window: HWND, result: LPARAM) -> BOOL {
        let mut title = [0; 256];
        let length = unsafe { GetWindowTextW(window, &mut title) }.max(0) as usize;
        // WSLg can append the distribution name to the projected title.
        if String::from_utf16_lossy(&title[..length]).starts_with("Chrovelleaf Switch live #202") {
            unsafe { *(result.0 as *mut Option<HWND>) = Some(window) };
            return false.into();
        }
        true.into()
    }

    let mut result = None;
    // EnumWindows invokes the callback synchronously. A deliberate early stop
    // can return an error, so use the selected handle as the result.
    let _ = unsafe {
        EnumWindows(
            Some(visit),
            LPARAM(&mut result as *mut Option<HWND> as isize),
        )
    };
    result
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
    use super::{decode_frame, frame_rgb, switch_viewport};

    #[test]
    fn changing_viewport_markers_round_trip_without_wrapping() {
        for sequence in 0..=4095 {
            assert_eq!(decode_frame(frame_rgb(sequence)), Some(sequence));
        }
        assert_eq!(decode_frame([229; 3]), None);
    }

    #[test]
    fn projected_viewport_allows_equal_shadow_margins() {
        let native = switch_viewport(320, 120, false).unwrap();
        assert_eq!((native.x, native.y), (0, 0));
        let projected = switch_viewport(384, 184, true).unwrap();
        assert_eq!((projected.x, projected.y), (32, 32));
        assert!(switch_viewport(384, 184, false).is_none());
        assert!(switch_viewport(384, 160, true).is_none());
    }
}
