use std::cell::RefCell;
use std::error::Error;
use std::io;
use std::rc::Rc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::thread;
use std::time::{Duration, Instant};

use serde::Serialize;
use serde_json::{json, Value};
use slint::{Color, ComponentHandle, ModelRc, Timer, VecModel, Weak};
use windows::core::PCWSTR;
use windows::Win32::Foundation::{HWND, LPARAM, POINT, WPARAM};
use windows::Win32::Graphics::Gdi::{
    ClientToScreen, EnumDisplaySettingsW, GetMonitorInfoW, MonitorFromPoint, MonitorFromWindow,
    DEVMODEW, ENUM_CURRENT_SETTINGS, HMONITOR, MONITORINFOEXW, MONITOR_DEFAULTTONULL,
};
use windows::Win32::System::Performance::QueryPerformanceFrequency;
use windows::Win32::UI::HiDpi::GetDpiForWindow;
use windows::Win32::UI::Input::KeyboardAndMouse::{
    SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYBD_EVENT_FLAGS, KEYEVENTF_KEYUP,
    VIRTUAL_KEY, VK_RETURN, VK_SPACE,
};
use windows::Win32::UI::WindowsAndMessaging::{
    GetForegroundWindow, PostMessageW, WM_MOUSEMOVE, WM_MOUSEWHEEL,
};
use windows_sys::Win32::Foundation::FILETIME;
use windows_sys::Win32::System::Threading::GetSystemTimes;

use crate::input_probe::{duplication, qpc};
use crate::listview::Rows;
use crate::native_winit::winit::{
    dpi::PhysicalPosition,
    event::{ElementState, WindowEvent},
    raw_window_handle::{HasWindowHandle, RawWindowHandle},
    window::WindowLevel,
};
use crate::native_winit::{EventResult, WinitWindowAccessor};
use crate::windows::ProcessSnapshot;
use crate::{Collection, MixedProbeWindow};

const ROWS: usize = 1_000_000;
const WHEELS: usize = 400;
const WHEEL_INTERVAL: Duration = Duration::from_millis(12);
const ACTIONS: usize = 12;
const ACTION_INTERVAL: Duration = Duration::from_millis(360);
const WARMUP: Duration = Duration::from_secs(2);
const IDLE: Duration = Duration::from_secs(3);
const ACTIVE: Duration = Duration::from_millis(5350);
const STRIP: [i32; 3] = [30, 54, 78];

fn tick() -> i64 {
    qpc().expect("Windows performance counter")
}

fn color(value: u16) -> Color {
    let [r, g, b] = duplication::frame_rgb(value);
    Color::from_rgb_u8(r, g, b)
}

#[derive(Serialize)]
struct Geometry {
    hwnd: isize,
    display: String,
    screen_origin: [i32; 2],
    client: [u32; 2],
    dpi: u32,
    scale: f64,
    win32_mode: [u32; 3],
    winit_millihertz: Option<u32>,
}

fn display_mode(monitor: HMONITOR) -> Option<(String, [u32; 3])> {
    let mut bounds = MONITORINFOEXW::default();
    bounds.monitorInfo.cbSize = std::mem::size_of_val(&bounds) as u32;
    if !unsafe { GetMonitorInfoW(monitor, &mut bounds.monitorInfo) }.as_bool() {
        return None;
    }
    let mut mode = DEVMODEW {
        dmSize: std::mem::size_of::<DEVMODEW>() as u16,
        ..Default::default()
    };
    if !unsafe {
        EnumDisplaySettingsW(
            PCWSTR(bounds.szDevice.as_ptr()),
            ENUM_CURRENT_SETTINGS,
            &mut mode,
        )
    }
    .as_bool()
    {
        return None;
    }
    let length = bounds.szDevice.iter().position(|&unit| unit == 0)?;
    Some((
        String::from_utf16_lossy(&bounds.szDevice[..length]),
        [mode.dmPelsWidth, mode.dmPelsHeight, mode.dmDisplayFrequency],
    ))
}

fn geometry(ui: &MixedProbeWindow) -> Option<Geometry> {
    ui.window()
        .with_winit_window(|native| {
            let RawWindowHandle::Win32(handle) = native.window_handle().ok()?.as_raw() else {
                return None;
            };
            let hwnd = HWND(handle.hwnd.get() as *mut _);
            let monitor = unsafe { MonitorFromWindow(hwnd, MONITOR_DEFAULTTONULL) };
            let (display, win32_mode) = display_mode(monitor)?;
            let mut origin = POINT::default();
            if !unsafe { ClientToScreen(hwnd, &mut origin) }.as_bool() {
                return None;
            }
            let client = native.inner_size();
            Some(Geometry {
                hwnd: handle.hwnd.get(),
                display,
                screen_origin: [origin.x, origin.y],
                client: [client.width, client.height],
                dpi: unsafe { GetDpiForWindow(hwnd) },
                scale: native.scale_factor(),
                win32_mode,
                winit_millihertz: native
                    .current_monitor()
                    .and_then(|monitor| monitor.refresh_rate_millihertz()),
            })
        })
        .flatten()
}

fn place(ui: &MixedProbeWindow, refresh: u32) -> (bool, Value) {
    ui.window()
        .with_winit_window(|native| {
            let mut inventory = Vec::new();
            let mut targets = Vec::new();
            for monitor in native.available_monitors() {
                let point = monitor.position();
                let position = POINT {
                    x: point.x + 48,
                    y: point.y + 66,
                };
                let handle = unsafe { MonitorFromPoint(position, MONITOR_DEFAULTTONULL) };
                let mode = display_mode(handle);
                if mode
                    .as_ref()
                    .is_some_and(|(_, mode)| mode[2].abs_diff(refresh) <= 1)
                {
                    targets.push(PhysicalPosition::new(position.x, position.y));
                }
                inventory.push(json!({
                    "origin": [point.x, point.y], "win32": mode,
                    "winit_millihertz": monitor.refresh_rate_millihertz(),
                }));
            }
            if let [target] = targets.as_slice() {
                native.set_outer_position(*target);
                native.focus_window();
                (true, json!(inventory))
            } else {
                (false, json!(inventory))
            }
        })
        .unwrap_or((false, Value::Null))
}

#[derive(Serialize)]
struct SystemCpu {
    idle: u64,
    total: u64,
}

impl SystemCpu {
    fn read() -> io::Result<Self> {
        let (mut idle, mut kernel, mut user) = (
            FILETIME::default(),
            FILETIME::default(),
            FILETIME::default(),
        );
        if unsafe { GetSystemTimes(&mut idle, &mut kernel, &mut user) } == 0 {
            return Err(io::Error::last_os_error());
        }
        let ticks = |f: FILETIME| (u64::from(f.dwHighDateTime) << 32) | u64::from(f.dwLowDateTime);
        Ok(Self {
            idle: ticks(idle),
            total: ticks(kernel) + ticks(user),
        })
    }
}

struct Period {
    start: Instant,
    qpc: i64,
    process: io::Result<ProcessSnapshot>,
    system: io::Result<SystemCpu>,
}

impl Period {
    fn start() -> Self {
        Self {
            start: Instant::now(),
            qpc: tick(),
            process: ProcessSnapshot::read(),
            system: SystemCpu::read(),
        }
    }

    fn finish(self) -> Result<Value, io::Error> {
        let end = tick();
        Ok(json!({
            "start_qpc": self.qpc, "end_qpc": end,
            "process": self.process?.report(self.start.elapsed())?,
            "system_start": self.system?, "system_end": SystemCpu::read()?,
        }))
    }
}

#[derive(Serialize)]
struct WheelPost {
    sequence: usize,
    dispatch: i64,
    returned: i64,
    accepted: bool,
}

fn wheel_posts(hwnd: isize, origin: [i32; 2]) -> Vec<WheelPost> {
    let hwnd = HWND(hwnd as *mut _);
    let point = |x: i32, y: i32| {
        LPARAM(usize::from(x as u16) as isize | (usize::from(y as u16) << 16) as isize)
    };
    let client = point(360, 440);
    let screen = point(origin[0] + 360, origin[1] + 440);
    let start = Instant::now();
    let mut posts = Vec::with_capacity(WHEELS);
    for index in 0..WHEELS {
        let deadline = start + WHEEL_INTERVAL * index as u32;
        thread::sleep(deadline.saturating_duration_since(Instant::now()));
        let dispatch = tick();
        let accepted = unsafe {
            GetForegroundWindow() == hwnd
                && PostMessageW(Some(hwnd), WM_MOUSEMOVE, WPARAM(0), client).is_ok()
                && PostMessageW(
                    Some(hwnd),
                    WM_MOUSEWHEEL,
                    WPARAM(usize::from((-120_i16).cast_unsigned()) << 16),
                    screen,
                )
                .is_ok()
        };
        posts.push(WheelPost {
            sequence: index + 1,
            dispatch,
            returned: tick(),
            accepted,
        });
        if !accepted {
            break;
        }
    }
    posts
}

#[derive(Clone, Copy, Serialize)]
#[serde(rename_all = "snake_case")]
enum Control {
    Number,
    Switch,
}

#[derive(Serialize)]
struct Action {
    sequence: usize,
    control: Control,
    expected: u16,
    dispatch: i64,
    returned: i64,
    focused: bool,
    foreground: bool,
    injected: u32,
}

#[derive(Serialize)]
struct Commit {
    control: Control,
    qpc: i64,
    value: f32,
    draft: Option<String>,
}

#[derive(Serialize)]
struct Scroll {
    sequence: u16,
    qpc: i64,
    offset: f32,
    first_realized: i32,
    realized: i32,
}

#[derive(Serialize)]
struct Redraw {
    qpc: i64,
    scroll: u16,
}

#[derive(Default)]
struct Run {
    active: bool,
    track_idle: bool,
    idle_redraws: usize,
    actions: Vec<Action>,
    commits: Vec<Commit>,
    scroll: Vec<Scroll>,
    redraw: Vec<Redraw>,
    wheel_events: Vec<i64>,
    keys: Vec<(i64, String)>,
}

fn keyboard(hwnd: isize, ui: &MixedProbeWindow, run: &Rc<RefCell<Run>>, index: usize) {
    let (control, keys, expected, focused) = if index % 2 == 0 {
        ui.invoke_prepare_number();
        let digit = (index / 2 + 1) as u16;
        (
            Control::Number,
            vec![VIRTUAL_KEY(u16::from(b'0') + digit), VK_RETURN],
            digit,
            ui.get_number_focused(),
        )
    } else {
        ui.invoke_prepare_switch();
        (
            Control::Switch,
            vec![VK_SPACE],
            u16::from(index % 4 == 1),
            ui.get_switch_focused(),
        )
    };
    let input: Vec<_> = keys
        .into_iter()
        .flat_map(|key| {
            [KEYBD_EVENT_FLAGS(0), KEYEVENTF_KEYUP].map(move |flags| INPUT {
                r#type: INPUT_KEYBOARD,
                Anonymous: INPUT_0 {
                    ki: KEYBDINPUT {
                        wVk: key,
                        dwFlags: flags,
                        ..Default::default()
                    },
                },
            })
        })
        .collect();
    let foreground = unsafe { GetForegroundWindow() } == HWND(hwnd as *mut _);
    let dispatch = tick();
    let injected = if foreground && focused {
        unsafe { SendInput(&input, std::mem::size_of::<INPUT>() as i32) }
    } else {
        0
    };
    run.borrow_mut().actions.push(Action {
        sequence: index + 1,
        control,
        expected,
        dispatch,
        returned: tick(),
        focused,
        foreground,
        injected,
    });
}

fn schedule_keyboard(weak: Weak<MixedProbeWindow>, run: Rc<RefCell<Run>>, hwnd: isize) {
    for index in 0..ACTIONS {
        let ui = weak.clone();
        let state = run.clone();
        Timer::single_shot(
            Duration::from_millis(300) + ACTION_INTERVAL * index as u32,
            move || {
                if let Some(ui) = ui.upgrade() {
                    keyboard(hwnd, &ui, &state, index);
                }
            },
        );
    }
}

pub(crate) fn run(mut args: impl Iterator<Item = String>) -> Result<Value, Box<dyn Error>> {
    let refresh: u32 = args
        .next()
        .ok_or("usage: mixed TARGET_REFRESH_HZ")?
        .parse()?;
    if args.next().is_some() || refresh == 0 || std::env::var_os("SLINT_SLOW_ANIMATIONS").is_some()
    {
        return Err("expected one positive TARGET_REFRESH_HZ and normal animation speed".into());
    }
    crate::select_winit(|attributes| {
        attributes
            .with_resizable(false)
            .with_active(true)
            .with_window_level(WindowLevel::AlwaysOnTop)
    })?;
    let ui = MixedProbeWindow::new()?;
    let rows = Rc::new(Rows::new(ROWS));
    ui.set_collection(Collection {
        rows: rows.clone().into(),
    });
    ui.set_scroll_marker(color(0));
    ui.set_number_markers(ModelRc::new(VecModel::from_iter((0..10).map(color))));
    ui.set_switch_off(color(0));
    ui.set_switch_on(color(1));
    ui.show()?;
    let mut frequency = 0;
    unsafe { QueryPerformanceFrequency(&mut frequency) }?;
    let state = Rc::new(RefCell::new(Run::default()));
    let redraw_state = state.clone();
    ui.window().on_winit_window_event(move |_, event| {
        let mut state = redraw_state.borrow_mut();
        if state.active {
            match event {
                WindowEvent::RedrawRequested => {
                    let scroll = state.scroll.last().map_or(0, |sample| sample.sequence);
                    state.redraw.push(Redraw {
                        qpc: tick(),
                        scroll,
                    });
                }
                WindowEvent::MouseWheel { .. } => state.wheel_events.push(tick()),
                WindowEvent::KeyboardInput {
                    event,
                    is_synthetic: false,
                    ..
                } if event.state == ElementState::Pressed && !event.repeat => {
                    state
                        .keys
                        .push((tick(), format!("{:?}", event.physical_key)));
                }
                _ => {}
            }
        } else if state.track_idle && matches!(event, WindowEvent::RedrawRequested) {
            state.idle_redraws += 1;
        }
        EventResult::Propagate
    });
    let current = state.clone();
    let weak = ui.as_weak();
    ui.on_scrolled(move || {
        let mut state = current.borrow_mut();
        if state.active && state.scroll.len() < 4095 {
            let ui = weak.unwrap();
            let sequence = state.scroll.len() as u16 + 1;
            state.scroll.push(Scroll {
                sequence,
                qpc: tick(),
                offset: ui.get_offset(),
                first_realized: ui.get_first_realized(),
                realized: ui.get_realized_count(),
            });
            ui.set_scroll_marker(color(sequence));
        }
    });
    let current = state.clone();
    let weak = ui.as_weak();
    ui.on_number_committed(move |value| {
        current.borrow_mut().commits.push(Commit {
            control: Control::Number,
            qpc: tick(),
            value,
            draft: Some(weak.unwrap().get_number_draft().into()),
        });
    });
    let current = state.clone();
    ui.on_switch_committed(move |value| {
        current.borrow_mut().commits.push(Commit {
            control: Control::Switch,
            qpc: tick(),
            value: f32::from(u8::from(value)),
            draft: None,
        });
    });

    let ready = Arc::new(AtomicBool::new(false));
    let stop = Arc::new(AtomicBool::new(false));
    let receipt = Rc::new(RefCell::new(json!({})));
    let capture_worker = Rc::new(RefCell::new(None));
    let wheel_worker = Rc::new(RefCell::new(None));
    let quit_guard = stop.clone();
    let report = receipt.clone();
    let capture = capture_worker.clone();
    let wheel = wheel_worker.clone();
    let run = state.clone();
    let weak = ui.as_weak();
    let model = rows.clone();
    Timer::single_shot(Duration::from_millis(150), move || {
        let Some(ui) = weak.upgrade() else { return };
        report.borrow_mut()["startup"] = json!(geometry(&ui));
        let (found, displays) = place(&ui, refresh);
        report.borrow_mut()["display_inventory"] = displays;
        if !found {
            report.borrow_mut()["placement_error"] =
                json!("expected exactly one monitor matching the requested refresh");
            let _ = slint::quit_event_loop();
            return;
        }
        Timer::single_shot(WARMUP, move || {
            report.borrow_mut()["idle_geometry"] =
                json!(weak.upgrade().as_ref().and_then(geometry));
            run.borrow_mut().track_idle = true;
            let idle = Period::start();
            Timer::single_shot(IDLE, move || {
                run.borrow_mut().track_idle = false;
                let Some(ui) = weak.upgrade() else { return };
                let at = geometry(&ui);
                report.borrow_mut()["idle"] =
                    json!(idle.finish().map_err(|error| error.to_string()));
                report.borrow_mut()["positioned"] = json!(at);
                let Some(at) = at.filter(|at| {
                    at.dpi == 96
                        && at.scale == 1.0
                        && at.client == [1000, 680]
                        && at.win32_mode[2].abs_diff(refresh) <= 1
                }) else {
                    let _ = slint::quit_event_loop();
                    return;
                };
                let hwnd = at.hwnd;
                let capture_ready = ready.clone();
                let capture_stop = stop.clone();
                *capture.borrow_mut() = Some(thread::spawn(move || {
                    duplication::marker_strip(
                        HWND(hwnd as *mut _),
                        STRIP,
                        20,
                        &capture_ready,
                        &capture_stop,
                        Instant::now() + ACTIVE + Duration::from_secs(2),
                    )
                    .map_err(|error| error.to_string())
                }));
                Timer::single_shot(Duration::from_millis(400), move || {
                    if !ready.load(Ordering::Acquire)
                        || unsafe { GetForegroundWindow() } != HWND(hwnd as *mut _)
                    {
                        let _ = slint::quit_event_loop();
                        return;
                    }
                    let active = Period::start();
                    let read_start = model.reads();
                    run.borrow_mut().active = true;
                    *wheel.borrow_mut() =
                        Some(thread::spawn(move || wheel_posts(hwnd, at.screen_origin)));
                    schedule_keyboard(weak.clone(), run.clone(), hwnd);
                    Timer::single_shot(ACTIVE, move || {
                        run.borrow_mut().active = false;
                        report.borrow_mut()["active"] =
                            json!(active.finish().map_err(|error| error.to_string()));
                        report.borrow_mut()["active_model_reads"] =
                            json!(model.reads() - read_start);
                        stop.store(true, Ordering::Release);
                        let _ = slint::quit_event_loop();
                    });
                });
            });
        });
    });
    let result = slint::run_event_loop();
    quit_guard.store(true, Ordering::Release);
    let desktop = capture_worker
        .take()
        .map(|worker| worker.join().expect("desktop observer panicked"));
    let posts = wheel_worker
        .take()
        .map(|worker| worker.join().expect("wheel producer panicked"));
    result?;

    let state = state.borrow();
    let mut report = receipt.take();
    if !report.is_object() {
        report = json!({});
    }
    report["schema"] = json!(1);
    report["fixture"] = json!("mixed-window");
    report["renderer"] = json!("winit/software");
    report["requested_refresh_hz"] = json!(refresh);
    report["qpc_frequency"] = json!(frequency);
    report["scene"] = json!({
        "number_fields": 8, "switches": 8, "list_rows": ROWS, "wheel_attempts": WHEELS,
        "wheel_interval_ms": WHEEL_INTERVAL.as_millis(), "keyboard_attempts": ACTIONS,
        "warmup_ms": WARMUP.as_millis(), "idle_ms": IDLE.as_millis(), "active_ms": ACTIVE.as_millis(),
    });
    report["ending"] = json!(geometry(&ui));
    report["posts"] = json!(posts);
    report["desktop"] = json!(desktop);
    report["idle_redraws"] = json!(state.idle_redraws);
    report["actions"] = json!(state.actions);
    report["commits"] = json!(state.commits);
    report["scroll"] = json!(state.scroll);
    report["redraw"] = json!(state.redraw);
    report["native_wheel_qpc"] = json!(state.wheel_events);
    report["native_key_presses"] = json!(state.keys);
    report["final_state"] = json!({
        "number": ui.get_number_value(), "draft": ui.get_number_draft().as_str(),
        "switch": ui.get_switch_value(), "scroll": ui.get_offset(),
        "first_realized": ui.get_first_realized(), "realized": ui.get_realized_count(),
    });
    Ok(report)
}
