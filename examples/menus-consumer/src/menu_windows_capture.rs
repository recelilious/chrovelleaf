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
    ComponentHandle, Model, PlatformError, Timer, TimerMode, Window,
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
const CANCEL_MODE: u32 = 0x001F;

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
    if let Some(mut event) = native_button(message, lparam) {
        event["window"] = json!("menu");
        monitor.trace.write(event);
    }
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
    if message == CANCEL_MODE {
        monitor
            .trace
            .write(json!({"type":"cancel-mode","window":"menu"}));
    }
    if message == CAPTURE_CHANGED && lparam != window {
        let normal_release = monitor.dispatching_release.get();
        let interrupted = monitor.primary_held.replace(false) && !normal_release;
        monitor.trace.write(json!({
            "type":"capture-changed", "window":"menu", "target":monitor.trace.owner(lparam),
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
        state["selectedKey"] = json!(app.get_capture_selected_key().as_str());
        state["selectedKeys"] = json!(app
            .get_capture_selected_keys()
            .iter()
            .map(|key| key.to_string())
            .collect::<Vec<_>>());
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

fn observer(tag: &'static str, trace: Rc<Observer>) -> impl FnMut(&Window, &WindowEvent) -> EventResult {
    let mut cursor = None;
    move |_, event| {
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
    }
}

fn hwnd(window: &Window) -> Option<isize> {
    window.with_winit_window(|native| {
        let RawWindowHandle::Win32(handle) = native.window_handle().unwrap().as_raw() else {
            panic!("fixture must use a Win32 winit window");
        };
        handle.hwnd.get()
    })
}

pub(crate) fn run(
    directory: PathBuf,
    bridge_loss: bool,
    cross_process: bool,
) -> Result<(), PlatformError> {
    assert!(
        !bridge_loss || cfg!(feature = "windows-menu-capture-integration"),
        "compile the consumer with windows-menu-capture-integration"
    );
    let app = ReopenFocusWindow::new()?;
    let peer = if cross_process {
        None
    } else {
        Some(MenuCapturePeer::new()?)
    };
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

    if !cfg!(feature = "windows-host-integration") || !bridge_loss {
        app.window().on_winit_window_event(observer("menu", trace.clone()));
    }
    if let Some(peer) = &peer {
        peer.window().on_winit_window_event(observer("peer", trace.clone()));
        peer.show()?;
    }
    if !bridge_loss {
        app.show()?;
    }
    let monitor = Rc::new(CaptureMonitor {
        trace: trace.clone(),
        primary_held: Cell::new(false),
        dispatching_release: Cell::new(false),
    });
    let installed = monitor.clone();
    let peer_window = peer.as_ref().map(ComponentHandle::as_weak);
    let timer = Timer::default();
    timer.start(TimerMode::Repeated, Duration::from_millis(10), move || {
        let app = trace.app.upgrade().unwrap();
        if trace.handles.get() == [0; 2] {
            let Some(menu_hwnd) = hwnd(app.window()) else { return };
            let peer_hwnd = match &peer_window {
                Some(peer) => match peer.upgrade().and_then(|peer| hwnd(peer.window())) {
                    Some(handle) => handle,
                    None => return,
                },
                None => 0,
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
            fs::write(
                directory.join("ready.json"),
                json!({
                "menu":menu_hwnd, "peer":peer_hwnd, "scale":app.window().scale_factor(),
                "captureLossBridge":bridge_loss, "pid":std::process::id()
                })
                .to_string(),
            )
            .unwrap();
        }
        let Some(request) = read_request(&directory) else { return };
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
            "register-peer" if cross_process && trace.handles.get()[1] == 0 => {
                let handle = request["window"].as_i64().expect("separate peer window");
                trace.handles.set([trace.handles.get()[0], handle as isize]);
            }
            "foreground-peer" if cross_process => {
                assert_eq!(unsafe { GetForegroundWindow() }, trace.handles.get()[0]);
                unsafe { SetForegroundWindow(trace.handles.get()[1]); }
            }
            "transfer-capture" if !cross_process => {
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
                // The runner owns the main registration. A second window can still
                // install, drop and reinstall its own guard independently.
                let reinstalled = peer_window.as_ref().map(|weak| {
                    let peer = weak.upgrade().unwrap();
                    drop(WindowsMenuCapture::install(&peer).expect("first peer install"));
                    WindowsMenuCapture::install(&peer).is_ok()
                });
                lifecycle = json!({"duplicateRejected":duplicate, "reinstalled":reinstalled});
            }
            #[cfg(feature = "windows-menu-capture-integration")]
            "test-reentrant-destruction" => {
                let peer = peer_window.as_ref().and_then(|peer| peer.upgrade()).unwrap();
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
        write_reply(&directory, &response);
    });
    Timer::single_shot(Duration::from_secs(180), || {
        let _ = slint::quit_event_loop();
    });
    #[cfg(feature = "windows-menu-capture-integration")]
    let result = if bridge_loss {
        #[cfg(feature = "windows-host-integration")]
        {
            let mut observe_menu = observer("menu", monitor.trace.clone());
            chrovelleaf::windows_host::WindowsHost::new(&app, |_| 0).run(
                |_, _| {},
                |_, _| {},
                move |_, window, event| observe_menu(window, event),
            )
        }
        #[cfg(not(feature = "windows-host-integration"))]
        WindowsMenuCapture::run(&app)
    } else {
        slint::run_event_loop()
    };
    #[cfg(not(feature = "windows-menu-capture-integration"))]
    let result = slint::run_event_loop();
    let [window, _] = monitor.trace.handles.get();
    if window != 0 {
        unsafe {
            RemoveWindowSubclass(window, observe_capture, MONITOR_ID);
        }
    }
    result
}

fn native_button(message: u32, lparam: isize) -> Option<Value> {
    let (kind, client) = match message {
        LEFT_DOWN => ("native-down", true),
        LEFT_UP => ("native-up", true),
        0x00A1 => ("native-down", false), // WM_NCLBUTTONDOWN
        0x00A2 => ("native-up", false),   // WM_NCLBUTTONUP
        _ => return None,
    };
    Some(json!({"type":kind,"client":client,"point":[lparam as i16,(lparam >> 16) as i16]}))
}

struct PeerObserver {
    trace: RefCell<File>,
    started: Instant,
}

impl PeerObserver {
    fn write(&self, mut event: Value) {
        event["window"] = json!("peer");
        event["ms"] = json!(self.started.elapsed().as_secs_f64() * 1000.);
        event["captureHandle"] = json!(unsafe { GetCapture() });
        event["foregroundHandle"] = json!(unsafe { GetForegroundWindow() });
        writeln!(self.trace.borrow_mut(), "{event}").expect("write peer observation");
    }
}

unsafe extern "system" fn observe_peer_native(
    window: isize,
    message: u32,
    wparam: usize,
    lparam: isize,
    _id: usize,
    data: usize,
) -> isize {
    let trace = unsafe { &*(data as *const PeerObserver) };
    if let Some(event) = native_button(message, lparam) {
        trace.write(event);
    }
    if message == CAPTURE_CHANGED {
        trace.write(json!({"type":"capture-changed","targetHandle":lparam}));
    }
    unsafe { DefSubclassProc(window, message, wparam, lparam) }
}

/// A separate invocation uses only its own winit window and event queue.
pub(crate) fn run_peer(directory: PathBuf) -> Result<(), PlatformError> {
    let peer = MenuCapturePeer::new()?;
    let window = peer.as_weak();
    let observer = Rc::new(PeerObserver {
        trace: RefCell::new(File::create(directory.join("winit.jsonl")).unwrap()),
        started: Instant::now(),
    });
    let events = observer.clone();
    let mut cursor = None;
    peer.window().on_winit_window_event(move |_, event| {
        let input = match event {
            WindowEvent::CursorMoved { position, .. } => {
                cursor = Some([position.x.round() as i32, position.y.round() as i32]);
                json!({"type":"move", "point":cursor})
            }
            WindowEvent::CursorLeft { .. } => json!({"type":"leave"}),
            WindowEvent::Focused(focused) => json!({"type":"focus", "focused":focused}),
            WindowEvent::MouseInput {
                button: MouseButton::Left,
                state,
                ..
            } => {
                json!({"type":if state.is_pressed() {"down"} else {"up"}, "point":cursor})
            }
            _ => return EventResult::Propagate,
        };
        events.write(input);
        EventResult::Propagate
    });
    peer.show()?;
    let timer = Timer::default();
    let handle = Rc::new(Cell::new(0));
    let observed_handle = handle.clone();
    let native_observer = observer.clone();
    timer.start(TimerMode::Repeated, Duration::from_millis(10), move || {
        if observed_handle.get() == 0 {
            let ui = window.upgrade().unwrap();
            let Some(hwnd) = hwnd(ui.window()) else { return };
            observed_handle.set(hwnd);
            assert_ne!(unsafe {
                SetWindowSubclass(hwnd, observe_peer_native, MONITOR_ID, Rc::as_ptr(&native_observer) as usize)
            }, 0, "observe the independent peer native queue");
            fs::write(directory.join("ready.json"), json!({
                "peer":hwnd,"pid":std::process::id(),"scale":ui.window().scale_factor(),
            }).to_string()).unwrap();
        }
        let Some(request) = read_request(&directory) else { return };
        let operation = request["operation"].as_str().unwrap();
        match operation {
            "sample" => {}
            "restore-foreground" if unsafe { GetForegroundWindow() == observed_handle.get() } => {
                unsafe { SetForegroundWindow(request["window"].as_i64().unwrap() as isize); }
            }
            "restore-foreground" => {}
            "quit" => { slint::quit_event_loop().unwrap(); }
            _ => panic!("unknown peer request {operation}"),
        }
        write_reply(&directory, &json!({
            "id":request["id"],"captureHandle":unsafe { GetCapture() },
            "foregroundHandle":unsafe { GetForegroundWindow() },
        }));
    });
    Timer::single_shot(Duration::from_secs(180), || {
        let _ = slint::quit_event_loop();
    });
    let result = slint::run_event_loop();
    if handle.get() != 0 {
        unsafe {
            RemoveWindowSubclass(handle.get(), observe_peer_native, MONITOR_ID);
        }
    }
    result
}

fn read_request(directory: &std::path::Path) -> Option<Value> {
    let path = directory.join("request.json");
    let request = fs::read_to_string(&path).ok()?;
    fs::remove_file(&path).unwrap();
    Some(serde_json::from_str(&request).expect("valid fixture request"))
}

fn write_reply(directory: &std::path::Path, reply: &Value) {
    let next = directory.join("reply.pending");
    fs::write(&next, reply.to_string()).unwrap();
    fs::rename(next, directory.join("reply.json")).unwrap();
}
