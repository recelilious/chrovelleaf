use std::error::Error;
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant};

use serde_json::{json, Value};
use slint::winit_030::winit::event::{ElementState, MouseScrollDelta, WindowEvent};
use slint::winit_030::winit::keyboard::{KeyCode, PhysicalKey};
use slint::winit_030::winit::raw_window_handle::{HasWindowHandle, RawWindowHandle};
use slint::winit_030::WinitWindowAccessor;
use slint::ComponentHandle;
use windows::Win32::Foundation::{HWND, LPARAM, POINT, WPARAM};
use windows::Win32::Graphics::Gdi::ClientToScreen;
use windows::Win32::System::Performance::QueryPerformanceFrequency;
use windows::Win32::UI::Input::KeyboardAndMouse::{
    MapVirtualKeyW, MAPVK_VK_TO_VSC, VK_END, VK_HOME,
};
use windows::Win32::UI::WindowsAndMessaging::{
    PostMessageW, WM_KEYDOWN, WM_KEYUP, WM_MOUSEMOVE, WM_MOUSEWHEEL,
};

use crate::input_probe::{duplication, interval_ms, qpc};
use crate::metrics::summary;

use super::{stimulus, Config, InputEvent, ListViewProbeWindow, Run, Stimulus, Workload};

const CAPTURE_LEAD: Duration = Duration::from_millis(250);
const CAPTURE_TAIL: Duration = Duration::from_millis(400);

fn frame_rgb(id: u16) -> [u8; 3] {
    [0, 4, 8].map(|shift| 12 + (((id >> shift) & 0x0f) as u8) * 16)
}

fn decode_frame(rgb: [u8; 3]) -> Option<u16> {
    let [lo, middle, hi] = rgb.map(|channel| u16::from(channel / 16));
    let id = lo | (middle << 4) | (hi << 8);
    let expected = frame_rgb(id);
    rgb.into_iter()
        .zip(expected)
        .all(|(actual, reference)| actual.abs_diff(reference) <= 2)
        .then_some(id)
}

pub(super) fn paint_marker(window: &ListViewProbeWindow, frame_id: u16) {
    let [r, g, b] = frame_rgb(frame_id);
    window.set_marker_color(slint::Color::from_rgb_u8(r, g, b));
}

pub(super) struct Sample {
    posted: Vec<InputEvent>,
    post_error: Option<String>,
    desktop: Result<duplication::Report, String>,
}

pub(super) fn frequency() -> windows::core::Result<i64> {
    let mut ticks = 0;
    unsafe { QueryPerformanceFrequency(&mut ticks) }?;
    Ok(ticks)
}

pub(super) fn event_stimulus(workload: Workload, event: &WindowEvent) -> Option<Stimulus> {
    match (workload, event) {
        (Workload::Scroll, WindowEvent::MouseWheel { delta, .. }) => {
            let delta_y = match delta {
                MouseScrollDelta::LineDelta(_, y) => f64::from(*y),
                MouseScrollDelta::PixelDelta(point) => point.y,
            };
            if delta_y < 0. {
                Some(Stimulus::WheelDown)
            } else if delta_y > 0. {
                Some(Stimulus::WheelUp)
            } else {
                None
            }
        }
        (
            Workload::End,
            WindowEvent::KeyboardInput {
                event,
                is_synthetic: false,
                ..
            },
        ) if event.state == ElementState::Pressed && !event.repeat => match event.physical_key {
            PhysicalKey::Code(KeyCode::End) => Some(Stimulus::End),
            PhysicalKey::Code(KeyCode::Home) => Some(Stimulus::Home),
            _ => None,
        },
        _ => None,
    }
}

fn point_param(point: POINT) -> LPARAM {
    LPARAM(usize::from(point.x as u16) as isize | ((usize::from(point.y as u16) << 16) as isize))
}

fn send_inputs(
    window: HWND,
    pointer_client: i32,
    config: Config,
    posted: &mut Vec<InputEvent>,
) -> Result<(), Box<dyn Error>> {
    let client = POINT {
        x: pointer_client,
        y: pointer_client,
    };
    let mut screen = client;
    if config.workload == Workload::Scroll {
        if !unsafe { ClientToScreen(window, &mut screen) }.as_bool() {
            return Err("ClientToScreen could not locate the scroll point".into());
        }
        // Set this window's winit cursor point without moving the OS cursor.
        unsafe { PostMessageW(Some(window), WM_MOUSEMOVE, WPARAM(0), point_param(client)) }?;
    }
    thread::sleep(CAPTURE_LEAD);
    let mut next = Instant::now();
    for sequence in 1..=config.samples {
        thread::sleep(next.saturating_duration_since(Instant::now()));
        let stimulus = stimulus(config.workload, sequence);
        let ticks = qpc()?;
        match stimulus {
            Stimulus::WheelDown | Stimulus::WheelUp => {
                let delta: i16 = if stimulus == Stimulus::WheelDown {
                    -120
                } else {
                    120
                };
                let wp = WPARAM(usize::from(delta.cast_unsigned()) << 16);
                unsafe { PostMessageW(Some(window), WM_MOUSEWHEEL, wp, point_param(screen)) }?;
            }
            Stimulus::End | Stimulus::Home => {
                let key = if stimulus == Stimulus::End {
                    VK_END
                } else {
                    VK_HOME
                }
                .0;
                let scan = unsafe { MapVirtualKeyW(u32::from(key), MAPVK_VK_TO_VSC) };
                // End and Home use the extended scan-code bit.
                let down = 1 | ((scan as isize) << 16) | (1 << 24);
                unsafe {
                    PostMessageW(Some(window), WM_KEYDOWN, WPARAM(key.into()), LPARAM(down))?;
                    PostMessageW(
                        Some(window),
                        WM_KEYUP,
                        WPARAM(key.into()),
                        LPARAM(down | (3_u32 << 30) as isize),
                    )?;
                }
            }
        }
        posted.push(InputEvent {
            sequence,
            stimulus,
            ticks,
        });
        next = Instant::now() + config.interval;
    }
    Ok(())
}

pub(super) fn start(
    window: &ListViewProbeWindow,
    config: Config,
) -> Result<JoinHandle<Sample>, Box<dyn Error>> {
    let (hwnd, marker, pointer) = window
        .window()
        .with_winit_window(|native| {
            let RawWindowHandle::Win32(win32) = native.window_handle().ok()?.as_raw() else {
                return None;
            };
            let scale = native.scale_factor();
            Some((
                win32.hwnd.get(),
                (44. * scale).round() as i32,
                (200. * scale).round() as i32,
            ))
        })
        .flatten()
        .ok_or("winit did not provide a Win32 HWND")?;
    Ok(thread::spawn(move || {
        let capture =
            duplication::Capture::open_with_decoder(HWND(hwnd as *mut _), marker, decode_frame);
        let deadline = Instant::now()
            + CAPTURE_LEAD
            + config.interval * u32::from(config.samples)
            + CAPTURE_TAIL;
        let output = thread::scope(|scope| {
            let sender = scope.spawn(move || {
                let mut sent = Vec::with_capacity(config.samples.into());
                let error = send_inputs(HWND(hwnd as *mut _), pointer, config, &mut sent)
                    .err()
                    .map(|failure| failure.to_string());
                (sent, error)
            });
            let desktop = capture
                .and_then(|capture| capture.collect(deadline))
                .map_err(|error| error.to_string());
            let (posted, post_error) = sender.join().expect("send directed Windows input");
            Sample {
                posted,
                post_error,
                desktop,
            }
        });
        let _ = slint::quit_event_loop();
        output
    }))
}

pub(super) fn finish(
    worker: JoinHandle<Sample>,
    run: &Run,
    config: Config,
    frequency: i64,
) -> Result<Value, Box<dyn Error>> {
    let result = worker
        .join()
        .map_err(|_| "the DXGI probe worker panicked")?;
    let matched = result.posted.len() == usize::from(config.samples)
        && result.posted.len() == run.inputs.len()
        && result
            .posted
            .iter()
            .zip(&run.inputs)
            .all(|(post, received)| {
                post.sequence == received.sequence
                    && post.stimulus == received.stimulus
                    && post.ticks <= received.ticks
            });
    let post_intervals = summary(
        result
            .posted
            .windows(2)
            .filter_map(|pair| interval_ms(pair[0].ticks, pair[1].ticks, frequency)),
    );
    let dispatch = summary(
        result
            .posted
            .iter()
            .zip(&run.inputs)
            .filter_map(|(post, input)| {
                matched
                    .then(|| interval_ms(post.ticks, input.ticks, frequency))
                    .flatten()
            }),
    );
    let end_redraw = summary(run.marked.iter().filter_map(|redraw| {
        let post = result.posted.get(usize::from(redraw.latest_input - 1))?;
        (matched && post.stimulus == Stimulus::End)
            .then(|| interval_ms(post.ticks, redraw.redraw_ticks, frequency))
            .flatten()
    }));
    let desktop = match result.desktop {
        Ok(report) => {
            let zero_seen = report
                .markers
                .first()
                .is_some_and(|marker| marker.sequence == 0);
            let frames: Vec<_> = report
                .markers
                .iter()
                .filter_map(|frame| {
                    if !zero_seen || frame.sequence == 0 {
                        return None;
                    }
                    let redraw = run.marked.get(usize::from(frame.sequence - 1))?;
                    (redraw.redraw_ticks <= frame.desktop_image_qpc).then_some((frame, redraw))
                })
                .collect();
            let observed = summary(frames.windows(2).filter_map(|pair| {
                interval_ms(
                    pair[0].0.desktop_image_qpc,
                    pair[1].0.desktop_image_qpc,
                    frequency,
                )
            }));
            let adjacent = summary(frames.windows(2).filter_map(|pair| {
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
            let end_latency = summary(frames.iter().filter_map(|(frame, redraw)| {
                let post = result.posted.get(usize::from(redraw.latest_input - 1))?;
                (matched && post.stimulus == Stimulus::End)
                    .then(|| interval_ms(post.ticks, frame.desktop_image_qpc, frequency))
                    .flatten()
            }));
            json!({
                "status": if frames.is_empty() { "no matched images" } else { "ok" },
                "marker_zero_seen": zero_seen,
                "matched_frame_ids": frames.iter().map(|entry| entry.0.sequence).collect::<Vec<_>>(),
                "unobserved_marked_redraws": run.marked.len() - frames.len(),
                "end_post_to_image_ms": end_latency,
                "observed_marked_image_interval_ms": observed,
                "adjacent_marked_image_interval_ms": adjacent,
                "capture": report,
            })
        }
        Err(error) => json!({ "status": "unavailable", "error": error }),
    };
    Ok(json!({
        "stream_matched": matched,
        "post_error": result.post_error,
        "posted": result.posted,
        "post_interval_ms": post_intervals,
        "post_to_winit_ms": dispatch,
        "end_post_to_redraw_ms": end_redraw,
        "image_timing": desktop,
    }))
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
