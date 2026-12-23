use std::cell::RefCell;
use std::error::Error;
use std::rc::Rc;
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant};

use serde::Serialize;
use serde_json::{json, Value};
use slint::winit_030::winit::event::{ElementState, WindowEvent};
use slint::winit_030::winit::keyboard::{KeyCode, PhysicalKey};
use slint::winit_030::winit::raw_window_handle::{HasWindowHandle, RawWindowHandle};
use slint::winit_030::winit::window::WindowLevel;
use slint::winit_030::{EventResult, WinitWindowAccessor};
use slint::{Color, ComponentHandle, Timer};
use windows::Win32::Foundation::{HWND, LPARAM, WPARAM};
use windows::Win32::System::Performance::{QueryPerformanceCounter, QueryPerformanceFrequency};
use windows::Win32::UI::Input::KeyboardAndMouse::{MapVirtualKeyW, MAPVK_VK_TO_VSC, VK_F8, VK_F9};
use windows::Win32::UI::WindowsAndMessaging::{PostMessageW, WM_KEYDOWN, WM_KEYUP};

use crate::metrics::summary;
use crate::{InputProbeWindow, WARMUP};

pub(crate) mod duplication;

const MARKER_CENTER: f64 = 44.0;
const CAPTURE_LEAD: Duration = Duration::from_millis(250);
const CAPTURE_TAIL: Duration = Duration::from_millis(800);

#[derive(Serialize)]
struct KeyPost {
    sequence: u8,
    f9: bool,
    post_qpc: i64,
}

#[derive(Serialize)]
struct KeyHandled {
    sequence: u8,
    f9: bool,
    winit_qpc: i64,
    model_updated_qpc: i64,
}

struct WorkerOutput {
    desktop: Result<duplication::Report, String>,
    posted: Vec<KeyPost>,
    post_error: Option<String>,
}

fn marker_rgb(sequence: u8) -> [u8; 3] {
    [
        16 + (sequence & 0x0f) * 14,
        16 + (sequence >> 4) * 14,
        if sequence.is_multiple_of(2) { 32 } else { 221 },
    ]
}

fn decode_marker(rgb: [u8; 3]) -> Option<u8> {
    let nibble = |channel: u8| {
        let nearest = ((i16::from(channel) - 16 + 7) / 14).clamp(0, 15) as u8;
        (channel.abs_diff(16 + 14 * nearest) <= 3).then_some(nearest)
    };
    let sequence = nibble(rgb[0])? | (nibble(rgb[1])? << 4);
    (rgb[2].abs_diff(marker_rgb(sequence)[2]) <= 6).then_some(sequence)
}

fn update_marker(window: &InputProbeWindow, sequence: u8) {
    let [r, g, b] = marker_rgb(sequence);
    window.set_marker_color(Color::from_rgb_u8(r, g, b));
    window.set_phase(!sequence.is_multiple_of(2));
}

pub(crate) fn qpc() -> windows::core::Result<i64> {
    let mut counter = 0;
    // The pointer points to an initialized 64-bit counter.
    unsafe { QueryPerformanceCounter(&mut counter) }?;
    Ok(counter)
}

fn send_key_stream(
    window: HWND,
    keys: u8,
    interval: Duration,
    posted: &mut Vec<KeyPost>,
) -> windows::core::Result<()> {
    thread::sleep(CAPTURE_LEAD);
    let mut next = Instant::now();
    for sequence in 1..=keys {
        thread::sleep(next.saturating_duration_since(Instant::now()));
        let f9 = !sequence.is_multiple_of(2);
        let vk = if f9 { VK_F9 } else { VK_F8 }.0;
        let scan = unsafe { MapVirtualKeyW(u32::from(vk), MAPVK_VK_TO_VSC) };
        let down_bits = 1 | ((scan as isize) << 16);
        let post_qpc = qpc()?;
        // HWND-directed key messages exercise native dispatch without global input.
        unsafe {
            PostMessageW(
                Some(window),
                WM_KEYDOWN,
                WPARAM(vk.into()),
                LPARAM(down_bits),
            )?;
        }
        posted.push(KeyPost {
            sequence,
            f9,
            post_qpc,
        });
        unsafe {
            PostMessageW(
                Some(window),
                WM_KEYUP,
                WPARAM(vk.into()),
                LPARAM(down_bits | (3_u32 << 30) as isize),
            )?;
        }
        // A slow wake-up delays the remaining inputs rather than posting a burst.
        next = Instant::now() + interval;
    }
    Ok(())
}

fn measure(window: isize, marker_center: i32, keys: u8, interval: Duration) -> WorkerOutput {
    let desktop = duplication::Capture::open(HWND(window as *mut _), marker_center);
    let deadline = Instant::now() + CAPTURE_LEAD + interval * u32::from(keys) + CAPTURE_TAIL;
    let (desktop, (posted, post_error)) = thread::scope(|scope| {
        let worker = scope.spawn(move || {
            let mut posted = Vec::with_capacity(keys.into());
            let error = send_key_stream(HWND(window as *mut _), keys, interval, &mut posted)
                .err()
                .map(|error| error.to_string());
            (posted, error)
        });
        let desktop = desktop
            .and_then(|capture| capture.collect(deadline))
            .map_err(|error| error.to_string());
        (desktop, worker.join().unwrap())
    });
    let _ = slint::quit_event_loop();
    WorkerOutput {
        desktop,
        posted,
        post_error,
    }
}

pub(crate) fn interval_ms(start: i64, end: i64, frequency: i64) -> Option<f64> {
    end.checked_sub(start)
        .filter(|&delta| delta >= 0)
        .map(|delta| delta as f64 * 1000.0 / frequency as f64)
}

pub fn run(mut args: impl Iterator<Item = String>) -> Result<Value, Box<dyn Error>> {
    let keys = args.next().map_or(Ok(180), |arg| arg.parse::<u8>())?;
    let interval_ms_requested = args.next().map_or(Ok(8), |arg| arg.parse())?;
    if !(1..=240).contains(&keys)
        || !(3..=40).contains(&interval_ms_requested)
        || args.next().is_some()
    {
        return Err("expected KEYS in 1..=240 and INTERVAL_MS in 3..=40".into());
    }
    let interval = Duration::from_millis(interval_ms_requested);
    let mut frequency = 0;
    unsafe { QueryPerformanceFrequency(&mut frequency) }?;
    slint::BackendSelector::new()
        .backend_name("winit".into())
        .renderer_name("software".into())
        .with_winit_window_attributes_hook(|attributes| {
            attributes
                .with_transparent(false)
                .with_resizable(false)
                .with_active(false)
                .with_window_level(WindowLevel::AlwaysOnTop)
        })
        .select()?;
    let window = InputProbeWindow::new()?;
    let document = std::env::var("CHROVELLEAF_INPUT_DOCUMENT").as_deref() == Ok("1");
    let seed = document.then(crate::interactive::document);
    if let Some(text) = &seed {
        window.set_document(text.as_str().into());
    }
    update_marker(&window, 0);

    let handled = Rc::new(RefCell::new(Vec::with_capacity(keys.into())));
    let captured_events = handled.clone();
    let weak = window.as_weak();
    window.window().on_winit_window_event(move |_, event| {
        let WindowEvent::KeyboardInput {
            event,
            is_synthetic,
            ..
        } = event
        else {
            return EventResult::Propagate;
        };
        let f9 = match event.physical_key {
            PhysicalKey::Code(KeyCode::F8) => false,
            PhysicalKey::Code(KeyCode::F9) => true,
            _ => return EventResult::Propagate,
        };
        let mut captured = captured_events.borrow_mut();
        if event.state == ElementState::Pressed
            && !event.repeat
            && !is_synthetic
            && captured.len() < usize::from(keys)
        {
            let sequence = captured.len() as u8 + 1;
            let winit_qpc = qpc().expect("timestamp the winit key event");
            let window = weak.unwrap();
            if let Some(text) = &seed {
                window.set_document(format!("{sequence:03} {text}").into());
            }
            update_marker(&window, sequence);
            captured.push(KeyHandled {
                sequence,
                f9,
                winit_qpc,
                model_updated_qpc: qpc().expect("timestamp the updated Slint properties"),
            });
        }
        EventResult::PreventDefault
    });

    let worker = Rc::new(RefCell::new(None::<JoinHandle<WorkerOutput>>));
    let startup_error = Rc::new(RefCell::new(None));
    let held_worker = worker.clone();
    let held_error = startup_error.clone();
    let weak = window.as_weak();
    Timer::single_shot(WARMUP, move || {
        let target = weak
            .unwrap()
            .window()
            .with_winit_window(|native| {
                let raw = native.window_handle().ok()?.as_raw();
                let RawWindowHandle::Win32(win32) = raw else {
                    return None;
                };
                // Use the actual client scale to find the center of the drawn marker.
                let center = (MARKER_CENTER * native.scale_factor()).round() as i32;
                Some((
                    win32.hwnd.get(),
                    center,
                    native
                        .current_monitor()
                        .and_then(|display| display.refresh_rate_millihertz()),
                ))
            })
            .flatten();
        if let Some((hwnd, center, refresh_rate)) = target {
            let warm_memory = crate::windows::ProcessSnapshot::read().ok();
            *held_worker.borrow_mut() =
                Some(thread::spawn(move || measure(hwnd, center, keys, interval)));
            *held_error.borrow_mut() = Some(Ok((refresh_rate, warm_memory)));
        } else {
            *held_error.borrow_mut() = Some(Err("winit did not expose the Win32 benchmark window"));
            let _ = slint::quit_event_loop();
        }
    });
    window.run()?;
    let (monitor_refresh, warm_memory) = startup_error
        .take()
        .ok_or("the input window closed during warm-up")??;
    let output = worker
        .take()
        .unwrap()
        .join()
        .map_err(|_| "the input probe worker panicked")?;
    let handled = handled.take();
    let mut result = report(
        keys,
        interval_ms_requested,
        frequency,
        monitor_refresh,
        &handled,
        output,
    );
    result["document"] = json!(document);
    result["before_desktop_capture"] = json!(warm_memory);
    Ok(result)
}

fn report(
    keys: u8,
    interval_ms_requested: u64,
    frequency: i64,
    monitor_refresh: Option<u32>,
    handled: &[KeyHandled],
    output: WorkerOutput,
) -> Value {
    // Posted key messages reach this HWND in queue order. Require equal counts,
    // matching alternating keys and nonnegative intervals before joining by index.
    let key_stream_matched = !handled.is_empty()
        && handled.len() == output.posted.len()
        && handled.iter().zip(&output.posted).all(|(event, post)| {
            event.sequence == post.sequence
                && event.f9 == post.f9
                && event.winit_qpc >= post.post_qpc
        });
    let joined = handled
        .iter()
        .zip(&output.posted)
        .filter(|_| key_stream_matched);
    let post_to_winit = summary(
        joined
            .clone()
            .filter_map(|(event, post)| interval_ms(post.post_qpc, event.winit_qpc, frequency)),
    );
    let winit_to_model = summary(
        handled
            .iter()
            .filter_map(|event| interval_ms(event.winit_qpc, event.model_updated_qpc, frequency)),
    );
    let desktop = match output.desktop {
        Ok(report) => {
            let marker_zero_seen = report
                .markers
                .first()
                .is_some_and(|frame| frame.sequence == 0);
            let matches: Vec<_> = report
                .markers
                .iter()
                .filter_map(|frame| {
                    if !marker_zero_seen || !key_stream_matched || frame.sequence == 0 {
                        return None;
                    }
                    let index = usize::from(frame.sequence - 1);
                    let event = handled.get(index)?;
                    let post = output.posted.get(index)?;
                    (frame.desktop_image_qpc >= event.model_updated_qpc)
                        .then_some((frame, event, post))
                })
                .collect();
            let post_to_desktop = summary(matches.iter().filter_map(|(frame, _, post)| {
                interval_ms(post.post_qpc, frame.desktop_image_qpc, frequency)
            }));
            let model_to_desktop = summary(matches.iter().filter_map(|(frame, event, _)| {
                interval_ms(event.model_updated_qpc, frame.desktop_image_qpc, frequency)
            }));
            let observed_intervals = summary(matches.windows(2).filter_map(|pair| {
                interval_ms(
                    pair[0].0.desktop_image_qpc,
                    pair[1].0.desktop_image_qpc,
                    frequency,
                )
            }));
            let adjacent_intervals = summary(matches.windows(2).filter_map(|pair| {
                (pair[0].0.sequence.checked_add(1) == Some(pair[1].0.sequence))
                    .then(|| {
                        interval_ms(
                            pair[0].0.desktop_image_qpc,
                            pair[1].0.desktop_image_qpc,
                            frequency,
                        )
                    })
                    .flatten()
            }));
            json!({
                "status": if matches.is_empty() { "no matched frames" } else { "ok" },
                "marker_zero_seen": marker_zero_seen,
                "matched_sequences": matches.iter().map(|entry| entry.0.sequence).collect::<Vec<_>>(),
                "unobserved_handled_keys": handled.len() - matches.len(),
                "post_to_desktop_image_ms": post_to_desktop,
                "model_update_to_desktop_image_ms": model_to_desktop,
                "observed_marker_interval_ms": observed_intervals,
                "adjacent_marker_interval_ms": adjacent_intervals,
                "capture": report,
            })
        }
        Err(error) => json!({ "status": "unavailable", "error": error }),
    };
    json!({
        "workload": "input",
        "backend": "winit-software",
        "winit_monitor_refresh_millihertz": monitor_refresh,
        "requested_keys": keys,
        "requested_interval_ms": interval_ms_requested,
        "qpc_frequency_hz": frequency,
        "key_stream_matched": key_stream_matched,
        "post_error": output.post_error,
        "post_to_winit_ms": post_to_winit,
        "winit_to_model_update_ms": winit_to_model,
        "posted": output.posted,
        "handled": handled,
        "dxgi_desktop_duplication": desktop,
    })
}

#[cfg(test)]
mod tests {
    use super::{decode_marker, marker_rgb, report, KeyHandled, KeyPost, WorkerOutput};

    #[test]
    fn marker_colors_round_trip_and_reject_background_or_wrong_parity() {
        for sequence in 0..=240 {
            assert_eq!(decode_marker(marker_rgb(sequence)), Some(sequence));
        }
        assert_eq!(decode_marker([229; 3]), None);
        let [r, g, _] = marker_rgb(1);
        assert_eq!(decode_marker([r, g, marker_rgb(0)[2]]), None);
    }

    #[test]
    fn missing_capture_preserves_model_timing_and_mismatched_input_blocks_pairing() {
        let handled = [KeyHandled {
            sequence: 1,
            f9: true,
            winit_qpc: 10,
            model_updated_qpc: 11,
        }];
        let probe_report = |posted_f9| {
            report(
                1,
                8,
                1000,
                None,
                &handled,
                WorkerOutput {
                    desktop: Err("capture unavailable".into()),
                    posted: vec![KeyPost {
                        sequence: 1,
                        f9: posted_f9,
                        post_qpc: 6,
                    }],
                    post_error: None,
                },
            )
        };
        assert_eq!(probe_report(true)["post_to_winit_ms"]["p50"], 4.0);
        let mismatch = probe_report(false);
        assert_eq!(mismatch["post_to_winit_ms"]["count"], 0);
        assert_eq!(mismatch["winit_to_model_update_ms"]["p50"], 1.0);
        assert_eq!(
            mismatch["dxgi_desktop_duplication"]["status"],
            "unavailable"
        );
    }
}
