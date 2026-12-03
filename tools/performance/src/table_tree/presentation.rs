use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant};

use serde_json::{json, Map, Value};
use slint::winit_030::winit::raw_window_handle::{HasWindowHandle, RawWindowHandle};
use slint::winit_030::WinitWindowAccessor;
use slint::{Color, ComponentHandle};
use windows::Win32::Foundation::HWND;
use windows::Win32::System::Performance::QueryPerformanceFrequency;

use super::{Action, Case, Config, TableTreeProbeWindow, CAPTURE_LEAD, CAPTURE_TAIL};
use crate::input_probe::duplication::{decode_frame, frame_rgb};
use crate::input_probe::{duplication, interval_ms};
use crate::metrics::summary;

pub(super) type CaptureJob = Result<JoinHandle<Result<duplication::Report, String>>, String>;

pub(super) fn paint_marker(window: &TableTreeProbeWindow, id: u16) {
    let [red, green, blue] = frame_rgb(id);
    window.set_marker_color(Color::from_rgb_u8(red, green, blue));
}

pub(super) fn frequency() -> windows::core::Result<i64> {
    let mut ticks = 0;
    // QPC and DXGI timestamps use this shared frequency.
    unsafe { QueryPerformanceFrequency(&mut ticks) }?;
    Ok(ticks)
}

pub(super) fn start(window: &TableTreeProbeWindow, config: &Config) -> CaptureJob {
    let (handle, marker_center) = window
        .window()
        .with_winit_window(|native| {
            let RawWindowHandle::Win32(win32) = native.window_handle().ok()?.as_raw() else {
                return None;
            };
            Some((
                win32.hwnd.get(),
                (44. * native.scale_factor()).round() as i32,
            ))
        })
        .flatten()
        .ok_or("winit did not provide a Win32 HWND")?;
    let duration = CAPTURE_LEAD
        + config.interval * u32::from(config.steps)
        + CAPTURE_TAIL
        + Duration::from_millis(150);
    Ok(thread::spawn(move || {
        let deadline = Instant::now() + duration;
        duplication::Capture::open_with_decoder(HWND(handle as *mut _), marker_center, decode_frame)
            .and_then(|capture| capture.collect(deadline))
            .map_err(|error| error.to_string())
    }))
}

pub(super) fn finish(job: CaptureJob, actions: &[Action], case: Case, frequency: i64) -> Value {
    let report =
        match job.and_then(|worker| worker.join().map_err(|_| "DXGI worker panicked".to_owned())) {
            Ok(Ok(report)) => report,
            Ok(Err(error)) | Err(error) => return json!({"status": "unavailable", "error": error}),
        };
    let marker_zero_seen = report
        .markers
        .first()
        .is_some_and(|frame| frame.sequence == 0);
    let paired: Vec<_> = report
        .markers
        .iter()
        .filter_map(|frame| {
            if !marker_zero_seen || frame.sequence == 0 {
                return None;
            }
            let action = actions.get(usize::from(frame.sequence - 1))?;
            (action.verified() && frame.desktop_image_qpc >= action.verified_ticks)
                .then_some((frame, action))
        })
        .collect();
    let adjacent = summary(paired.windows(2).filter_map(|pair| {
        if pair[0].0.sequence.checked_add(1) == Some(pair[1].0.sequence) {
            interval_ms(
                pair[0].0.desktop_image_qpc,
                pair[1].0.desktop_image_qpc,
                frequency,
            )
        } else {
            None
        }
    }));
    let observed = summary(paired.windows(2).filter_map(|pair| {
        interval_ms(
            pair[0].0.desktop_image_qpc,
            pair[1].0.desktop_image_qpc,
            frequency,
        )
    }));
    let mut phases = Map::new();
    for &phase in case.phases() {
        phases.insert(
            phase.into(),
            json!(summary(
                paired
                    .iter()
                    .filter(|(_, action)| action.phase == phase)
                    .filter_map(|(frame, action)| interval_ms(
                        action.dispatch_ticks,
                        frame.desktop_image_qpc,
                        frequency
                    ))
            )),
        );
    }
    json!({
        "status": if paired.is_empty() { "no matched images" } else { "ok" },
        "marker_zero_seen": marker_zero_seen,
        "matched_actions": paired.iter().map(|(frame, _)| frame.sequence).collect::<Vec<_>>(),
        "unmatched_actions": actions.len() - paired.len(),
        "dispatch_to_desktop_image_ms": phases,
        "adjacent_action_image_interval_ms": adjacent,
        "observed_action_image_interval_ms": observed,
        "capture": report,
    })
}
