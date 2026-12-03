use std::cell::RefCell;
use std::error::Error;
use std::rc::Rc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

use serde::Serialize;
use serde_json::{json, Value};
use slint::platform::{Key, PointerEventButton, WindowEvent};
use slint::{ComponentHandle, LogicalPosition, Timer, Weak};
use windows::core::PCWSTR;
use windows::Win32::Foundation::HWND;
use windows::Win32::Graphics::Gdi::{
    EnumDisplaySettingsW, GetMonitorInfoW, MonitorFromWindow, DEVMODEW, ENUM_CURRENT_SETTINGS,
    MONITORINFOEXW, MONITOR_DEFAULTTONULL,
};
use windows::Win32::System::Performance::QueryPerformanceFrequency;
use windows::Win32::UI::HiDpi::GetDpiForWindow;
use windows::Win32::UI::WindowsAndMessaging::{GetForegroundWindow, GetWindowThreadProcessId};

use crate::input_probe::{duplication, qpc};
use crate::native_winit::winit::event::WindowEvent as NativeEvent;
use crate::native_winit::winit::raw_window_handle::{HasWindowHandle, RawWindowHandle};
use crate::native_winit::winit::window::WindowLevel;
use crate::native_winit::{EventResult, WinitWindowAccessor};
use crate::windows::ProcessSnapshot;
use crate::{OverlayExitCapture, PopoverProbeWindow};

mod analysis;

const FULL: u16 = 4095;
const IDLE_SECS: u64 = 3;
const TRIGGER: [f32; 2] = [200., 84.];
const OVERLAP: [f32; 2] = [310., 166.];
const STRIP_X: [f64; 3] = [14., 34., 200.];
const STRIP_Y: f64 = 158.;

#[derive(Clone, Copy)]
enum Input {
    Trigger,
    Overlap,
    Escape,
}

struct Step {
    name: &'static str,
    input: Input,
    delay: u64,
    open: bool,
    // opens, closes, foreground clicks, background clicks
    counters: [i32; 4],
}

const STEPS: [Step; 9] = [
    Step {
        name: "open",
        input: Input::Trigger,
        delay: 320,
        open: true,
        counters: [1, 0, 0, 0],
    },
    Step {
        name: "open-child",
        input: Input::Overlap,
        delay: 50,
        open: true,
        counters: [1, 0, 1, 0],
    },
    Step {
        name: "dismiss",
        input: Input::Escape,
        delay: 65,
        open: false,
        counters: [1, 1, 1, 0],
    },
    Step {
        name: "exit-background",
        input: Input::Overlap,
        delay: 275,
        open: false,
        counters: [1, 1, 1, 1],
    },
    Step {
        name: "open-again",
        input: Input::Trigger,
        delay: 320,
        open: true,
        counters: [2, 1, 1, 1],
    },
    Step {
        name: "dismiss-for-reentry",
        input: Input::Escape,
        delay: 80,
        open: false,
        counters: [2, 2, 1, 1],
    },
    Step {
        name: "reenter",
        input: Input::Trigger,
        delay: 320,
        open: true,
        counters: [3, 2, 1, 1],
    },
    Step {
        name: "reentered-child",
        input: Input::Overlap,
        delay: 50,
        open: true,
        counters: [3, 2, 2, 1],
    },
    Step {
        name: "settle-close",
        input: Input::Escape,
        delay: 330,
        open: false,
        counters: [3, 3, 2, 1],
    },
];

#[derive(Serialize)]
struct Action {
    phase: u16,
    name: &'static str,
    dispatch_qpc: i64,
    verified_qpc: i64,
    opacity_before: u16,
    opacity_after: u16,
    foreground: bool,
    foreground_pid: u32,
    open: bool,
    interactive: bool,
    pointer_interactive: bool,
    counters: [i32; 4],
    escaped: i32,
    verified: bool,
}

#[derive(Serialize)]
struct Redraw {
    qpc: i64,
    phase: u16,
    opacity_code: u16,
}

#[derive(Default)]
struct Run {
    actions: Vec<Action>,
    redraws: Vec<Redraw>,
    measuring: bool,
    idle: Option<Value>,
    idle_redraws: Option<usize>,
    idle_start: Option<(Instant, std::io::Result<ProcessSnapshot>)>,
    geometry: Option<Value>,
    initial_render_ok: bool,
    final_state_ok: bool,
}

fn tick() -> i64 {
    qpc().expect("Windows performance counter")
}

fn opacity(window: &PopoverProbeWindow) -> u16 {
    window.get_opacity_code() as u16
}

fn partial(code: u16, reduced: bool) -> bool {
    if reduced {
        code == 0
    } else {
        (1..FULL).contains(&code)
    }
}

fn dispatch(window: &PopoverProbeWindow, input: Input) {
    let dispatch = |event| window.window().dispatch_event(event);
    if matches!(input, Input::Escape) {
        dispatch(WindowEvent::KeyPressed {
            text: Key::Escape.into(),
        });
        dispatch(WindowEvent::KeyReleased {
            text: Key::Escape.into(),
        });
    } else {
        let [x, y] = if matches!(input, Input::Trigger) {
            TRIGGER
        } else {
            OVERLAP
        };
        let position = LogicalPosition::new(x, y);
        dispatch(WindowEvent::PointerMoved { position });
        dispatch(WindowEvent::PointerPressed {
            position,
            button: PointerEventButton::Left,
        });
        dispatch(WindowEvent::PointerReleased {
            position,
            button: PointerEventButton::Left,
        });
    }
}

fn step(window: Weak<PopoverProbeWindow>, run: Rc<RefCell<Run>>, hwnd: isize, index: usize) {
    let Some(ui) = window.upgrade() else { return };
    let Some(step) = STEPS.get(index) else {
        run.borrow_mut().final_state_ok =
            !ui.get_open() && !ui.get_interactive() && opacity(&ui) == 0;
        let _ = slint::quit_event_loop();
        return;
    };
    let before = opacity(&ui);
    let foreground_window = unsafe { GetForegroundWindow() };
    let foreground = foreground_window == HWND(hwnd as *mut _);
    let mut foreground_pid = 0;
    unsafe { GetWindowThreadProcessId(foreground_window, Some(&mut foreground_pid)) };
    let phase = (index + 1) as u16;
    let dispatch_qpc = tick();
    if foreground {
        dispatch(&ui, step.input);
    }
    let counters = [
        ui.get_opened(),
        ui.get_closed(),
        ui.get_inner_clicks(),
        ui.get_background_clicks(),
    ];
    let verified_qpc = tick();
    let open = ui.get_open();
    let pointer_interactive = ui.get_pointer_interactive();
    let interactive = ui.get_interactive();
    let required_opacity = match phase {
        1 | 5 => before == 0,
        2 | 3 | 6 | 8 | 9 => before == FULL,
        4 | 7 => partial(before, ui.get_reduce_motion()),
        _ => unreachable!(),
    };
    let required_input =
        phase != 4 || interactive == (ui.get_live_exit() && !ui.get_reduce_motion());
    let verified = foreground
        && open == step.open
        && pointer_interactive == open
        && counters == step.counters
        && ui.get_escaped() == counters[1]
        && required_opacity
        && required_input;
    ui.set_phase(i32::from(phase));
    run.borrow_mut().actions.push(Action {
        phase,
        name: step.name,
        dispatch_qpc,
        verified_qpc,
        opacity_before: before,
        opacity_after: opacity(&ui),
        foreground,
        foreground_pid,
        open,
        interactive,
        pointer_interactive,
        counters,
        escaped: ui.get_escaped(),
        verified,
    });
    Timer::single_shot(Duration::from_millis(step.delay), move || {
        self::step(window, run, hwnd, index + 1)
    });
}

fn geometry(ui: &PopoverProbeWindow) -> Option<(isize, f64, Value)> {
    ui.window().with_winit_window(|native| {
        let RawWindowHandle::Win32(handle) = native.window_handle().ok()?.as_raw() else { return None };
        let hwnd = HWND(handle.hwnd.get() as *mut _);
        let monitor = unsafe { MonitorFromWindow(hwnd, MONITOR_DEFAULTTONULL) };
        let mut bounds = MONITORINFOEXW::default();
        bounds.monitorInfo.cbSize = std::mem::size_of_val(&bounds) as u32;
        if !unsafe { GetMonitorInfoW(monitor, &mut bounds.monitorInfo) }.as_bool() {
            return None;
        }
        let mut mode = DEVMODEW { dmSize: std::mem::size_of::<DEVMODEW>() as u16, ..Default::default() };
        if !unsafe { EnumDisplaySettingsW(PCWSTR(bounds.szDevice.as_ptr()), ENUM_CURRENT_SETTINGS, &mut mode) }.as_bool() {
            return None;
        }
        let size = native.inner_size();
        Some((handle.hwnd.get(), native.scale_factor(), json!({
            "protocol": "Win32", "client_px": [size.width, size.height], "scale": native.scale_factor(),
            "hwnd": handle.hwnd.get(), "pid": std::process::id(),
            "dpi": unsafe { GetDpiForWindow(hwnd) },
            "win32_active_mode": [mode.dmPelsWidth, mode.dmPelsHeight, mode.dmDisplayFrequency],
            "winit_nominal_millihertz": native.current_monitor().and_then(|monitor| monitor.refresh_rate_millihertz()),
        })))
    }).flatten()
}

pub(crate) fn run(mut args: impl Iterator<Item = String>) -> Result<Value, Box<dyn Error>> {
    let extended = match args.next().as_deref() {
        Some("stock") => false,
        Some("extended") => true,
        _ => return Err("usage: popover {stock|extended} {nominal|reduced}".into()),
    };
    let reduced = match args.next().as_deref() {
        Some("nominal") => false,
        Some("reduced") => true,
        _ => return Err("usage: popover {stock|extended} {nominal|reduced}".into()),
    };
    if args.next().is_some() || std::env::var_os("SLINT_SLOW_ANIMATIONS").is_some() {
        return Err("remove extra arguments and unset SLINT_SLOW_ANIMATIONS".into());
    }

    crate::select_winit(|attributes| {
        attributes
            .with_resizable(false)
            .with_active(true)
            .with_window_level(WindowLevel::AlwaysOnTop)
    })?;
    let window = PopoverProbeWindow::new()?;
    window.set_reduce_motion(reduced);
    if window.get_live_exit() != extended {
        return Err(
            "requested runtime disagrees with the imported Popover live-content-exit default"
                .into(),
        );
    }
    let global = window.global::<OverlayExitCapture>();
    global.on_sample(chrovelleaf::overlays::exit_paint_sampler(window.as_weak()));
    global.on_has_visible_focus(chrovelleaf::overlays::exit_focus_guard(window.as_weak()));
    window.show()?;
    let run = Rc::new(RefCell::new(Run::default()));
    let redraw_run = run.clone();
    let weak = window.as_weak();
    window.window().on_winit_window_event(move |_, event| {
        if matches!(event, NativeEvent::RedrawRequested) {
            let mut state = redraw_run.borrow_mut();
            if state.idle_start.is_some() || state.measuring {
                let ui = weak.unwrap();
                state.redraws.push(Redraw {
                    qpc: tick(),
                    phase: ui.get_phase() as u16,
                    opacity_code: opacity(&ui),
                });
            }
        }
        EventResult::Propagate
    });

    let ready = Arc::new(AtomicBool::new(false));
    let stop = Arc::new(AtomicBool::new(false));
    let start_capture = Rc::new(RefCell::new(None));
    let capture = start_capture.clone();
    let worker_stop = stop.clone();
    let worker_ready = ready.clone();
    let start_run = run.clone();
    let start_window = window.as_weak();
    Timer::single_shot(Duration::from_secs(2), move || {
        let Some((hwnd, scale, device)) = start_window.upgrade().as_ref().and_then(geometry) else {
            let _ = slint::quit_event_loop();
            return;
        };
        let mut state = start_run.borrow_mut();
        state.geometry = Some(device);
        state.idle_start = Some((Instant::now(), ProcessSnapshot::read()));
        drop(state);
        Timer::single_shot(Duration::from_secs(IDLE_SECS), move || {
            let mut state = start_run.borrow_mut();
            let (start, snapshot) = state.idle_start.take().unwrap();
            state.idle = Some(
                snapshot
                    .and_then(|snapshot| snapshot.report(start.elapsed()))
                    .unwrap_or_else(
                        |error| json!({ "status": "unavailable", "error": error.to_string() }),
                    ),
            );
            state.idle_redraws = Some(state.redraws.len());
            state.redraws.clear();
            state.measuring = true;
            drop(state);
            start_window
                .unwrap()
                .window()
                .with_winit_window(|native| native.focus_window());
            *start_capture.borrow_mut() = Some(std::thread::spawn(move || {
                duplication::popover_strip(
                    HWND(hwnd as *mut _),
                    STRIP_X.map(|x| (x * scale).round() as i32),
                    (STRIP_Y * scale).round() as i32,
                    &worker_ready,
                    &worker_stop,
                    Instant::now() + Duration::from_secs(7),
                )
                .map_err(|error| error.to_string())
            }));
            for (delay, pulse) in [(100, true), (200, false)] {
                let ui = start_window.clone();
                Timer::single_shot(Duration::from_millis(delay), move || {
                    ui.unwrap().set_baseline_pulse(pulse);
                });
            }
            Timer::single_shot(Duration::from_millis(350), move || {
                start_run.borrow_mut().initial_render_ok = ready.load(Ordering::Acquire);
                step(start_window, start_run, hwnd, 0);
            });
        });
    });

    let result = slint::run_event_loop();
    stop.store(true, Ordering::Release);
    let captured = capture
        .take()
        .ok_or_else(|| "capture did not start after realizing the Win32 window".to_owned())
        .and_then(|job| job.join().map_err(|_| "capture worker panicked".to_owned()))
        .and_then(|result| result);
    result?;
    let mut frequency = 0;
    unsafe { QueryPerformanceFrequency(&mut frequency) }?;
    let run = run.borrow();
    let verdict = analysis::report(&run, captured.as_ref().ok(), extended, reduced, frequency);
    Ok(json!({
        "runtime": if extended { "extended" } else { "stock" }, "reduced_motion": reduced,
        "backend": "winit-software", "input": "directed Slint WindowEvent", "geometry": run.geometry,
        "qpc_hz": frequency, "idle": run.idle, "idle_redraws": run.idle_redraws,
        "actions": run.actions, "redraws": run.redraws, "desktop": captured.as_ref().ok(),
        "capture_error": captured.err(), "verification": verdict,
    }))
}
