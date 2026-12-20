use std::io;
use std::mem::size_of;
use std::ptr::null_mut;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant};

use serde::Serialize;
use serde_json::{json, Value};
use windows_sys::Win32::Foundation::FILETIME;
use windows_sys::Win32::Graphics::Dwm::{DwmGetCompositionTimingInfo, DWM_TIMING_INFO};
use windows_sys::Win32::System::Performance::QueryPerformanceFrequency;
use windows_sys::Win32::System::ProcessStatus::{
    GetProcessMemoryInfo, PROCESS_MEMORY_COUNTERS, PROCESS_MEMORY_COUNTERS_EX,
};
use windows_sys::Win32::System::Threading::{GetCurrentProcess, GetProcessTimes};

use crate::metrics::summary;

/// Observe the first Divider's interior on the composed desktop at 1x.
/// A repeated color cannot establish whether any intermediate updates were shown.
pub fn sample_divider(
    window: &slint::Window,
    deadline: Instant,
) -> JoinHandle<Result<Value, String>> {
    use crate::input_probe::duplication::Capture;
    use ::windows::Win32::Foundation::HWND;
    use ::windows::Win32::System::Performance::QueryPerformanceFrequency;
    use slint::winit_030::winit::raw_window_handle::{HasWindowHandle, RawWindowHandle};
    use slint::winit_030::WinitWindowAccessor;

    let handle = window
        .with_winit_window(|native| {
            let RawWindowHandle::Win32(win) = native.window_handle().ok()?.as_raw() else {
                return None;
            };
            (window.scale_factor() == 1.).then_some(win.hwnd.get())
        })
        .flatten();
    thread::spawn(move || {
        let hwnd = handle.ok_or("pixel sampling requires a Win32 window at Slint scale 1")?;
        let mut frequency = 0;
        // SAFETY: the out parameter points to live, writable storage.
        unsafe { QueryPerformanceFrequency(&mut frequency) }.map_err(|e| e.to_string())?;
        let capture = Capture::open_with_decoder(HWND(hwnd as *mut _), 24, |rgb| match rgb {
            [225, 225, 225] => Some(0),
            [50, 50, 50] => Some(1),
            _ => None,
        })
        .map_err(|e| e.to_string())?;
        let report = capture
            .collect_changes(deadline)
            .map_err(|e| e.to_string())?;
        let intervals = report.markers.windows(2).map(|pair| {
            (pair[1].desktop_image_qpc - pair[0].desktop_image_qpc) as f64 * 1000.
                / frequency as f64
        });
        Ok(json!({
            "over_120hz_budget": intervals.clone().filter(|&ms| ms > 1000. / 120.).count(),
            "change_interval_ms": summary(intervals),
            "qpc_frequency": frequency,
            "capture": report,
        }))
    })
}

#[derive(Serialize)]
pub struct ProcessSnapshot {
    cpu_100ns: u64,
    working_set_bytes: usize,
    private_commit_bytes: usize,
}

impl ProcessSnapshot {
    pub fn read() -> io::Result<Self> {
        let mut created = FILETIME::default();
        let mut exited = FILETIME::default();
        let mut kernel = FILETIME::default();
        let mut user = FILETIME::default();
        let size = size_of::<PROCESS_MEMORY_COUNTERS_EX>() as u32;
        let mut memory = PROCESS_MEMORY_COUNTERS_EX {
            cb: size,
            ..Default::default()
        };
        // The handle is a pseudo-handle. Each output points to initialized storage
        // with the layout and size requested by its API.
        unsafe {
            let process = GetCurrentProcess();
            if GetProcessTimes(process, &mut created, &mut exited, &mut kernel, &mut user) == 0
                || GetProcessMemoryInfo(
                    process,
                    (&mut memory as *mut PROCESS_MEMORY_COUNTERS_EX)
                        .cast::<PROCESS_MEMORY_COUNTERS>(),
                    size,
                ) == 0
            {
                return Err(io::Error::last_os_error());
            }
        }
        let ticks = |filetime: FILETIME| {
            (u64::from(filetime.dwHighDateTime) << 32) | u64::from(filetime.dwLowDateTime)
        };
        Ok(Self {
            cpu_100ns: ticks(kernel) + ticks(user),
            working_set_bytes: memory.WorkingSetSize,
            private_commit_bytes: memory.PrivateUsage,
        })
    }

    pub fn report(self, elapsed: Duration) -> io::Result<Value> {
        let end = Self::read()?;
        let cpu_seconds = (end.cpu_100ns - self.cpu_100ns) as f64 / 10_000_000.0;
        Ok(json!({
            "status": "ok",
            "start": self,
            "end": end,
            "cpu_seconds": cpu_seconds,
            "cpu_percent_of_one_logical_cpu": 100.0 * cpu_seconds / elapsed.as_secs_f64(),
        }))
    }
}

#[derive(Serialize)]
struct DesktopMark {
    sampled_ms_since_measurement_start: f64,
    dwm_refresh_counter: u64,
    vblank_qpc: u64,
    displayed_frame: u64,
    displayed_qpc: u64,
}

type DesktopSamples = Result<(i64, Vec<DesktopMark>), String>;

pub struct DesktopSampler {
    stop: Arc<AtomicBool>,
    worker: Option<JoinHandle<DesktopSamples>>,
}

impl DesktopSampler {
    pub fn start(start: Instant) -> Self {
        let stop = Arc::new(AtomicBool::new(false));
        let worker_stop = stop.clone();
        let worker = thread::spawn(move || {
            let mut frequency = 0_i64;
            // The output pointer is valid and points to an i64.
            if unsafe { QueryPerformanceFrequency(&mut frequency) } == 0 || frequency <= 0 {
                return Err("QueryPerformanceFrequency failed".into());
            }
            let mut marks: Vec<DesktopMark> = Vec::new();
            while !worker_stop.load(Ordering::Relaxed) {
                let mut timing = DWM_TIMING_INFO {
                    cbSize: size_of::<DWM_TIMING_INFO>() as u32,
                    ..Default::default()
                };
                // Windows 8.1+ requires a NULL window. DWM fills timing for the desktop.
                let result = unsafe { DwmGetCompositionTimingInfo(null_mut(), &mut timing) };
                if result < 0 {
                    return Err(format!(
                        "DwmGetCompositionTimingInfo HRESULT 0x{result:08x}"
                    ));
                }
                if marks.last().is_none_or(|last| {
                    last.vblank_qpc != timing.qpcVBlank
                        || last.displayed_qpc != timing.qpcFrameDisplayed
                        || last.displayed_frame != timing.cFrameDisplayed
                }) {
                    marks.push(DesktopMark {
                        sampled_ms_since_measurement_start: start.elapsed().as_secs_f64() * 1000.0,
                        dwm_refresh_counter: timing.cRefresh,
                        vblank_qpc: timing.qpcVBlank,
                        displayed_frame: timing.cFrameDisplayed,
                        displayed_qpc: timing.qpcFrameDisplayed,
                    });
                }
                thread::sleep(Duration::from_millis(2));
            }
            Ok((frequency, marks))
        });
        Self {
            stop,
            worker: Some(worker),
        }
    }

    pub fn finish(mut self, elapsed: Duration) -> Value {
        self.stop.store(true, Ordering::Relaxed);
        match self.worker.take().unwrap().join() {
            Ok(Ok((frequency, mut marks))) => {
                let elapsed_ms = elapsed.as_secs_f64() * 1000.0;
                marks.retain(|mark| mark.sampled_ms_since_measurement_start <= elapsed_ms);
                let pair_ms = |before: u64, after: u64| {
                    after
                        .checked_sub(before)
                        .filter(|&ticks| before > 0 && ticks > 0)
                        .map(|ticks| ticks as f64 * 1000.0 / frequency as f64)
                };
                let vblank_intervals = marks
                    .windows(2)
                    .filter_map(|pair| pair_ms(pair[0].vblank_qpc, pair[1].vblank_qpc));
                let composition_intervals = marks.windows(2).filter_map(|pair| {
                    (pair[1].displayed_frame > pair[0].displayed_frame)
                        .then(|| pair_ms(pair[0].displayed_qpc, pair[1].displayed_qpc))
                        .flatten()
                });
                let vblank_summary = summary(vblank_intervals);
                let composition_summary = summary(composition_intervals);
                json!({
                    "status": "ok",
                    "qpc_frequency_hz": frequency,
                    "marks": marks,
                    "observed_vblank_interval_ms": vblank_summary,
                    "observed_composition_display_interval_ms": composition_summary,
                })
            }
            Ok(Err(error)) => json!({ "status": "error", "error": error }),
            Err(_) => json!({ "status": "error", "error": "DWM sampler thread panicked" }),
        }
    }
}

impl Drop for DesktopSampler {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::Relaxed);
        if let Some(worker) = self.worker.take() {
            let _ = worker.join();
        }
    }
}
