// SPDX-License-Identifier: Apache-2.0
use super::{add_panels, row, OUTSIDE};
use crate::{
    install_menu_logic, menu_tab_cycle::menu_state, reopen_focus::FocusOwners, MenuCapturePeer,
    MenuLogic, ReopenFocusWindow,
};
#[cfg(feature = "windows-menu-capture-integration")]
use chrovelleaf::menus::WindowsMenuCapture;
use serde_json::{json, Value};
use slint::{
    winit_030::{
        winit::{
            event::{MouseButton, WindowEvent},
            raw_window_handle::{HasWindowHandle, RawWindowHandle},
        },
        EventResult, WinitWindowAccessor,
    },
    ComponentHandle, PlatformError, Timer, TimerMode, Window,
};
use std::{
    cell::{Cell, RefCell},
    fs::{self, File},
    io::Write,
    path::PathBuf,
    rc::Rc,
    time::{Duration, Instant},
};

#[repr(C)]
#[derive(Default)]
struct Point {
    x: i32,
    y: i32,
}

#[link(name = "user32")]
unsafe extern "system" {
    fn GetCapture() -> isize;
    fn SetCapture(window: isize) -> isize;
    fn ReleaseCapture() -> i32;
    fn GetForegroundWindow() -> isize;
    fn SetForegroundWindow(window: isize) -> i32;
    fn GetCursorPos(point: *mut Point) -> i32;
}

type SubclassProc = unsafe extern "system" fn(isize, u32, usize, isize, usize, usize) -> isize;
const MONITOR_ID: usize = 1;
const LEFT_DOWN: u32 = 0x0201;
const LEFT_UP: u32 = 0x0202;
const CAPTURE_CHANGED: u32 = 0x0215;

#[link(name = "comctl32")]
unsafe extern "system" {
    fn SetWindowSubclass(window: isize, handler: SubclassProc, id: usize, data: usize) -> i32;
    fn RemoveWindowSubclass(window: isize, handler: SubclassProc, id: usize) -> i32;
    fn DefSubclassProc(window: isize, message: u32, wparam: usize, lparam: isize) -> isize;
}

struct CaptureMonitor {
    trace: Rc<Observer>,
    primary_held: Cell<bool>,
    dispatching_release: Cell<bool>,
}

unsafe extern "system" fn observe_capture(
    window: isize,
    message: u32,
    wparam: usize,
    lparam: isize,
    _id: usize,
    data: usize,
) -> isize {
    // Installed and removed on winit's thread while the owning Rc is alive.
    let monitor = unsafe { &*(data as *const CaptureMonitor) };
    if message == LEFT_DOWN {
        monitor.primary_held.set(true);
    }
    if message == LEFT_UP {
        monitor.dispatching_release.set(true);
    }
    let result = unsafe { DefSubclassProc(window, message, wparam, lparam) };
    if message == LEFT_UP {
        monitor.dispatching_release.set(false);
        monitor.primary_held.set(false);
    }
    if message == CAPTURE_CHANGED && lparam != window {
        let normal_release = monitor.dispatching_release.get();
        let interrupted = monitor.primary_held.replace(false) && !normal_release;
        monitor.trace.write(json!({
            "type":"capture-changed", "target":monitor.trace.owner(lparam),
            "normalRelease":normal_release, "interrupted":interrupted
        }));
    }
    result
}

#[cfg(feature = "windows-menu-capture-integration")]
const DESTROY_REENTRANTLY: u32 = 0x8195;

#[cfg(feature = "windows-menu-capture-integration")]
#[link(name = "user32")]
unsafe extern "system" {
    fn SendMessageW(window: isize, message: u32, wparam: usize, lparam: isize) -> isize;
    fn DestroyWindow(window: isize) -> i32;
    fn IsWindow(window: isize) -> i32;
}

#[cfg(feature = "windows-menu-capture-integration")]
unsafe extern "system" fn destroy_through_subclass(
    window: isize,
    message: u32,
    wparam: usize,
    lparam: isize,
    _id: usize,
    _data: usize,
) -> isize {
    if message == DESTROY_REENTRANTLY {
        // SAFETY: SendMessage runs the installed test subclass on this window's
        // UI thread. The package is the subclass above this test callback.
        return unsafe { DestroyWindow(window) } as isize;
    }
    unsafe { DefSubclassProc(window, message, wparam, lparam) }
}

#[cfg(feature = "windows-menu-capture-integration")]
fn exercise_reentrant_destruction(peer: &MenuCapturePeer, window: isize) -> bool {
    // Install the test receiver before the public integration so destruction
    // happens reentrantly inside the integration's DefSubclassProc call.
    assert_ne!(
        unsafe { SetWindowSubclass(window, destroy_through_subclass, MONITOR_ID, 0) },
        0
    );
    let registration =
        WindowsMenuCapture::install(peer).expect("attach package integration to the peer");
    let destroyed =
        unsafe { SendMessageW(window, DESTROY_REENTRANTLY, 0, 0) != 0 && IsWindow(window) == 0 };
    drop(registration);
    destroyed
}

struct Observer {
    trace: RefCell<File>,
    app: slint::Weak<ReopenFocusWindow>,
    owners: FocusOwners,
    handles: Cell<[isize; 2]>,
    events: RefCell<Vec<Value>>,
    started: Instant,
}

impl Observer {
    fn write(&self, mut value: Value) {
        value["ms"] = json!(self.started.elapsed().as_secs_f64() * 1000.);
        writeln!(self.trace.borrow_mut(), "{value}").expect("write Windows input observation");
    }

    fn owner(&self, handle: isize) -> &'static str {
        let [menu, peer] = self.handles.get();
        match handle {
            0 => "none",
            hwnd if hwnd == menu => "menu",
            hwnd if hwnd == peer => "peer",
            _ => "other",
        }
    }

    fn snapshot(&self) -> Value {
        let app = self.app.upgrade().unwrap();
        let mut state = menu_state(&app, &self.owners);
        add_panels(&app, &mut state);
        state["callbacks"] = json!(*self.events.borrow());
        state["capture"] = json!(self.owner(unsafe { GetCapture() }));
        let foreground = unsafe { GetForegroundWindow() };
        state["foreground"] = json!(self.owner(foreground));
        state["foregroundHandle"] = json!(foreground);
        state["targets"] = json!({
            "shield": OUTSIDE, "branch": row(&app, "Branch"), "inner": row(&app, "Inner"),
            "leaf": row(&app, "Grand last"), "first": row(&app, "Grand first"),
            "disabled": row(&app, "Grand disabled"), "ancestor": row(&app, "Alpha"),
        });
        let mut cursor = Point::default();
        assert_ne!(unsafe { GetCursorPos(&mut cursor) }, 0);
        state["screen"] = json!([cursor.x, cursor.y]);
        state
    }
}

fn observe(window: &Window, tag: &'static str, trace: Rc<Observer>) {
    let mut cursor = None;
    window.on_winit_window_event(move |_, event| {
        match event {
            WindowEvent::CursorMoved { position, .. } => {
                cursor = Some([position.x.round() as i32, position.y.round() as i32]);
                trace.write(json!({"type":"move", "window":tag, "point":cursor}));
            }
            WindowEvent::CursorLeft { .. } => {
                trace.write(json!({"type":"leave", "window":tag}));
            }
            WindowEvent::Focused(focused) => {
                trace.write(json!({"type":"focus", "window":tag, "focused":focused}));
            }
            WindowEvent::MouseInput { button: MouseButton::Left, state, .. } => {
                let kind = if state.is_pressed() { "down" } else { "up" };
                trace.write(json!({"type":kind, "window":tag, "point":cursor, "state":trace.snapshot()}));
                let trace = trace.clone();
                Timer::single_shot(Duration::ZERO, move || {
                    trace.write(json!({"type":format!("after-{kind}"), "window":tag, "state":trace.snapshot()}));
                });
            }
            _ => {}
        }
        EventResult::Propagate
    });
}

fn hwnd(window: &Window) -> Option<isize> {
    window.with_winit_window(|native| {
        let RawWindowHandle::Win32(handle) = native.window_handle().unwrap().as_raw() else {
            panic!("fixture must use a Win32 winit window");
        };
        handle.hwnd.get()
    })
}

pub(crate) fn run(directory: PathBuf, bridge_loss: bool) -> Result<(), PlatformError> {
    assert!(
        !bridge_loss || cfg!(feature = "windows-menu-capture-integration"),
        "compile the consumer with windows-menu-capture-integration"
    );
    let app = ReopenFocusWindow::new()?;
    let peer = MenuCapturePeer::new()?;
    install_menu_logic(app.global::<MenuLogic>());
    app.set_shape("deep-drag".into());
    app.set_deep_x(24.);

    let trace = Rc::new(Observer {
        trace: RefCell::new(File::create(directory.join("winit.jsonl")).expect("create winit log")),
        app: app.as_weak(),
        owners: FocusOwners::measure(&app),
        handles: Cell::default(),
        events: RefCell::default(),
        started: Instant::now(),
    });
    let log = trace.clone();
    app.on_observed_open(move |open| {
        log.events.borrow_mut().push(json!(["open", open]));
        log.write(json!({"type":"callback", "value":["open",open]}));
    });
    let log = trace.clone();
    app.on_observed_action(move |key| {
        log.events
            .borrow_mut()
            .push(json!(["action", key.as_str()]));
        log.write(json!({"type":"callback", "value":["action",key.as_str()]}));
    });
    let log = trace.clone();
    app.on_host_press(move |name| {
        log.events.borrow_mut().push(json!(["host", name.as_str()]));
        log.write(json!({"type":"callback", "value":["host",name.as_str()]}));
    });

    observe(app.window(), "menu", trace.clone());
    observe(peer.window(), "peer", trace.clone());
    peer.show()?;
    app.show()?;
    let monitor = Rc::new(CaptureMonitor {
        trace: trace.clone(),
        primary_held: Cell::new(false),
        dispatching_release: Cell::new(false),
    });
    let installed = monitor.clone();
    let peer_window = peer.as_weak();
    #[cfg(feature = "windows-menu-capture-integration")]
    let registration = RefCell::new(None);
    let timer = Timer::default();
    timer.start(TimerMode::Repeated, Duration::from_millis(10), move || {
        let app = trace.app.upgrade().unwrap();
        if trace.handles.get() == [0; 2] {
            let peer = peer_window.upgrade().unwrap();
            let (Some(menu_hwnd), Some(peer_hwnd)) = (hwnd(app.window()), hwnd(peer.window()))
            else {
                return;
            };
            trace.handles.set([menu_hwnd, peer_hwnd]);
            assert_ne!(
                unsafe {
                    SetWindowSubclass(
                        menu_hwnd,
                        observe_capture,
                        MONITOR_ID,
                        Rc::as_ptr(&installed) as usize,
                    )
                },
                0,
                "observe real Win32 capture transitions"
            );
            #[cfg(feature = "windows-menu-capture-integration")]
            if bridge_loss {
                registration.replace(Some(
                    WindowsMenuCapture::install(&app).expect("install from the archived package"),
                ));
            }
            fs::write(
                directory.join("ready.json"),
                json!({
                "menu":menu_hwnd, "peer":peer_hwnd, "scale":app.window().scale_factor(),
                "captureLossBridge":bridge_loss
                })
                .to_string(),
            )
            .unwrap();
        }
        let path = directory.join("request.json");
        let Ok(request) = fs::read_to_string(&path) else {
            return;
        };
        fs::remove_file(&path).unwrap();
        let request: Value = serde_json::from_str(&request).expect("valid fixture request");
        let operation = request["operation"].as_str().unwrap();
        #[cfg(feature = "windows-menu-capture-integration")]
        let mut lifecycle = Value::Null;
        match operation {
            "sample" => {}
            "reset" => {
                app.invoke_dismiss();
                trace.events.borrow_mut().clear();
            }
            "focus-trigger" => {
                app.invoke_focus_trigger();
            }
            "transfer-capture" => {
                // The peer takes real Win32 capture on winit's owning thread.
                unsafe {
                    SetCapture(trace.handles.get()[1]);
                }
            }
            "release-capture" => unsafe {
                ReleaseCapture();
            },
            "restore-foreground" => {
                let foreground = unsafe { GetForegroundWindow() };
                if trace.handles.get().contains(&foreground) {
                    let prior = request["window"].as_i64().expect("original foreground handle");
                    // The foreground fixture process can hand activation back before quitting.
                    unsafe { SetForegroundWindow(prior as isize); }
                }
            }
            #[cfg(feature = "windows-menu-capture-integration")]
            "test-reinstall" => {
                use std::io::ErrorKind;
                let duplicate = WindowsMenuCapture::install(&app).err().map(|e| e.kind())
                    == Some(ErrorKind::AlreadyExists);
                drop(registration.take());
                let reinstalled = WindowsMenuCapture::install(&app).ok();
                lifecycle = json!({"duplicateRejected":duplicate, "reinstalled":reinstalled.is_some()});
                registration.replace(reinstalled);
            }
            #[cfg(feature = "windows-menu-capture-integration")]
            "test-reentrant-destruction" => {
                let peer = peer_window.upgrade().unwrap();
                lifecycle = json!({"destroyedDuringDispatch":exercise_reentrant_destruction(&peer, trace.handles.get()[1])});
            }
            "quit" => {
                slint::quit_event_loop().unwrap();
            }
            _ => panic!("unknown fixture request {operation}"),
        }
        let mut response = trace.snapshot();
        response["id"] = request["id"].clone();
        #[cfg(feature = "windows-menu-capture-integration")]
        {
            response["lifecycle"] = lifecycle;
        }
        trace.write(json!({"type":"request", "operation":operation, "state":response}));
        let next = directory.join("reply.pending");
        fs::write(&next, response.to_string()).unwrap();
        fs::rename(next, directory.join("reply.json")).unwrap();
    });
    Timer::single_shot(Duration::from_secs(180), || {
        let _ = slint::quit_event_loop();
    });
    let result = slint::run_event_loop();
    let [window, _] = monitor.trace.handles.get();
    if window != 0 {
        unsafe {
            RemoveWindowSubclass(window, observe_capture, MONITOR_ID);
        }
    }
    result
}
