// SPDX-License-Identifier: Apache-2.0
use super::{Point, Trace};
use serde_json::json;
use slint::{
    winit_030::{
        winit::{
            event::{ElementState, MouseButton, TouchPhase, WindowEvent},
            raw_window_handle::{HasWindowHandle, RawWindowHandle},
        },
        EventResult, WinitWindowAccessor,
    },
    Window,
};
use std::{cell::Cell, io, rc::Rc};

#[repr(C)]
#[derive(Clone, Copy, Default)]
struct Pixel {
    x: i32,
    y: i32,
}

#[repr(C)]
#[derive(Default)]
struct Rect {
    left: i32,
    top: i32,
    right: i32,
    bottom: i32,
}

#[repr(C)]
#[derive(Default)]
struct PointerInfo {
    device_type: u32,
    id: u32,
    frame: u32,
    flags: u32,
    device: isize,
    target: isize,
    pixel: Pixel,
    himetric: Pixel,
    raw_pixel: Pixel,
    raw_himetric: Pixel,
    time: u32,
    history: u32,
    data: i32,
    modifiers: u32,
    performance_count: u64,
    button_change: u32,
}

#[repr(C)]
#[derive(Default)]
struct TouchInfo {
    pointer: PointerInfo,
    flags: u32,
    mask: u32,
    contact: Rect,
    raw_contact: Rect,
    orientation: u32,
    pressure: u32,
}

#[repr(C)]
#[derive(Default)]
struct InputSource {
    device: u32,
    origin: u32,
}

#[repr(C)]
struct MouseInput {
    x: i32,
    y: i32,
    data: u32,
    flags: u32,
    time: u32,
    extra: usize,
}

#[repr(C)]
struct Input {
    kind: u32,
    mouse: MouseInput,
}

#[link(name = "user32")]
unsafe extern "system" {
    fn InitializeTouchInjection(count: u32, feedback: u32) -> i32;
    fn InjectTouchInput(count: u32, contacts: *const TouchInfo) -> i32;
    fn ClientToScreen(window: isize, point: *mut Pixel) -> i32;
    fn WindowFromPoint(point: Pixel) -> isize;
    fn GetForegroundWindow() -> isize;
    fn SetForegroundWindow(window: isize) -> i32;
    fn IsWindow(window: isize) -> i32;
    fn GetCursorPos(point: *mut Pixel) -> i32;
    fn SetCursorPos(x: i32, y: i32) -> i32;
    fn SendInput(count: u32, input: *const Input, size: i32) -> u32;
    fn GetMessageExtraInfo() -> isize;
    fn GetCurrentInputMessageSource(source: *mut InputSource) -> i32;
}

type Subclass = unsafe extern "system" fn(isize, u32, usize, isize, usize, usize) -> isize;

#[link(name = "comctl32")]
unsafe extern "system" {
    fn SetWindowSubclass(window: isize, procedure: Subclass, id: usize, data: usize) -> i32;
    fn RemoveWindowSubclass(window: isize, procedure: Subclass, id: usize) -> i32;
    fn DefSubclassProc(window: isize, message: u32, wparam: usize, lparam: isize) -> isize;
}

const PT_TOUCH: u32 = 2;
const POINTER_FLAG_INRANGE: u32 = 0x2;
const POINTER_FLAG_INCONTACT: u32 = 0x4;
const POINTER_FLAG_DOWN: u32 = 0x10000;
const POINTER_FLAG_UPDATE: u32 = 0x20000;
const POINTER_FLAG_UP: u32 = 0x40000;
const POINTER_FLAG_CANCELED: u32 = 0x8000;
const TOUCH_FEEDBACK_NONE: u32 = 3;
const WM_POINTERDOWN: u32 = 0x0246;
const WM_POINTERUP: u32 = 0x0247;
const WM_TOUCH: u32 = 0x0240;
const WM_LBUTTONDOWN: u32 = 0x0201;
const WM_LBUTTONUP: u32 = 0x0202;
const MI_WP_SIGNATURE_MASK: u32 = 0xffff_ff80;
const MI_WP_SIGNATURE: u32 = 0xff51_5780;

pub(super) struct Desktop {
    foreground: isize,
    cursor: Pixel,
}

impl Desktop {
    pub(super) fn begin() -> Self {
        let mut cursor = Pixel::default();
        // The foreground lease covers the whole fixture before any contact is injected.
        unsafe {
            assert_ne!(GetCursorPos(&mut cursor), 0);
            assert_ne!(
                InitializeTouchInjection(1, TOUCH_FEEDBACK_NONE),
                0,
                "{}",
                io::Error::last_os_error()
            );
            Self {
                foreground: GetForegroundWindow(),
                cursor,
            }
        }
    }
}

impl Drop for Desktop {
    fn drop(&mut self) {
        unsafe {
            SetCursorPos(self.cursor.x, self.cursor.y);
            if self.foreground != 0 && IsWindow(self.foreground) != 0 {
                SetForegroundWindow(self.foreground);
            }
        }
    }
}

unsafe extern "system" fn observe(
    window: isize,
    message: u32,
    wparam: usize,
    lparam: isize,
    _: usize,
    data: usize,
) -> isize {
    let entry = match message {
        WM_POINTERDOWN | WM_POINTERUP | WM_TOUCH => {
            let mut source = InputSource::default();
            let known = unsafe { GetCurrentInputMessageSource(&mut source) } != 0;
            Some(json!({"layer":"win32", "type":match message {
                WM_POINTERDOWN => "pointer-down", WM_POINTERUP => "pointer-up", _ => "touch-message",
            }, "device":known.then_some(source.device), "origin":known.then_some(source.origin)}))
        }
        WM_LBUTTONDOWN | WM_LBUTTONUP => {
            let extra = unsafe { GetMessageExtraInfo() } as u32;
            Some(
                json!({"layer":"win32", "type":if message == WM_LBUTTONDOWN {"mouse-down"} else {"mouse-up"},
                "promotedTouch":extra & MI_WP_SIGNATURE_MASK == MI_WP_SIGNATURE}),
            )
        }
        _ => None,
    };
    if let Some(entry) = entry {
        // Install owns an Rc until the subclass has been removed.
        (unsafe { &*(data as *const std::cell::RefCell<Vec<serde_json::Value>>) })
            .borrow_mut()
            .push(entry);
    }
    unsafe { DefSubclassProc(window, message, wparam, lparam) }
}

pub(super) struct Observer {
    window: isize,
    _trace: Trace,
    contact: Cell<Option<Pixel>>,
    mouse_down: Cell<bool>,
}

impl Observer {
    pub(super) fn install(window: &Window, trace: Trace) -> Self {
        Self::install_input(window, trace, false)
    }

    pub(super) fn install_mouse(window: &Window, trace: Trace) -> Self {
        Self::install_input(window, trace, true)
    }

    fn install_input(window: &Window, trace: Trace, observe_mouse_moves: bool) -> Self {
        let handle = window
            .with_winit_window(|native| {
                let RawWindowHandle::Win32(handle) = native.window_handle().unwrap().as_raw()
                else {
                    panic!("system touch consumes a Win32 window");
                };
                handle.hwnd.get()
            })
            .expect("mapped touch fixture");
        let winit_trace = trace.clone();
        window.on_winit_window_event(move |_, event| {
            let entry = match event {
                WindowEvent::Touch(touch) => Some(json!({"layer":"winit", "type":match touch.phase {
                    TouchPhase::Started => "down", TouchPhase::Ended => "up",
                    TouchPhase::Moved => "move", TouchPhase::Cancelled => "cancel",
                }, "source":"touch", "id":touch.id})),
                WindowEvent::CursorMoved {position,..} if observe_mouse_moves => Some(json!({"layer":"winit","type":"move","source":"mouse",
                    "x":position.x,"y":position.y})),
                WindowEvent::MouseInput {button:MouseButton::Left, state, ..} => {
                    Some(json!({"layer":"winit", "type":if *state == ElementState::Pressed {"down"} else {"up"},
                        "source":"mouse"}))
                }
                _ => None,
            };
            if let Some(entry) = entry { winit_trace.borrow_mut().push(entry); }
            EventResult::Propagate
        });
        // Record messages and let winit process them normally.
        unsafe {
            SetForegroundWindow(handle);
            assert_eq!(
                GetForegroundWindow(),
                handle,
                "foreground belongs to the coarse menu fixture"
            );
            assert_ne!(
                SetWindowSubclass(handle, observe, 1, Rc::as_ptr(&trace) as usize),
                0
            );
        }
        Self {
            window: handle,
            _trace: trace,
            contact: Cell::new(None),
            mouse_down: Cell::new(false),
        }
    }

    pub(super) fn move_mouse(&self, (x, y): Point, scale: f32) {
        let mut pixel = Pixel {
            x: (x * scale).round() as i32,
            y: (y * scale).round() as i32,
        };
        unsafe {
            assert_ne!(ClientToScreen(self.window, &mut pixel), 0);
            assert_eq!(WindowFromPoint(pixel), self.window);
            assert_eq!(GetForegroundWindow(), self.window);
            assert_ne!(SetCursorPos(pixel.x, pixel.y), 0);
        }
    }

    fn inject_mouse_edge(down: bool) -> u32 {
        let input = Input {
            kind: 0,
            mouse: MouseInput {
                x: 0,
                y: 0,
                data: 0,
                flags: if down { 2 } else { 4 },
                time: 0,
                extra: 0,
            },
        };
        unsafe { SendInput(1, &input, std::mem::size_of::<Input>() as i32) }
    }

    pub(super) fn mouse_edge(&self, down: bool) {
        let mut cursor = Pixel::default();
        unsafe {
            assert_ne!(GetCursorPos(&mut cursor), 0);
            assert_eq!(WindowFromPoint(cursor), self.window);
            assert_eq!(GetForegroundWindow(), self.window);
        }
        assert_ne!(self.mouse_down.get(), down, "matching held mouse button");
        assert_eq!(Self::inject_mouse_edge(down), 1);
        self.mouse_down.set(down);
    }

    fn inject(pixel: Pixel, flags: u32) {
        let contact = TouchInfo {
            pointer: PointerInfo {
                device_type: PT_TOUCH,
                // The sole slot reserved by InitializeTouchInjection starts at zero.
                id: 0,
                flags,
                pixel,
                ..PointerInfo::default()
            },
            mask: 0x7,
            contact: Rect {
                left: pixel.x - 2,
                top: pixel.y - 2,
                right: pixel.x + 2,
                bottom: pixel.y + 2,
            },
            orientation: 90,
            pressure: 512,
            ..TouchInfo::default()
        };
        assert_ne!(
            unsafe { InjectTouchInput(1, &contact) },
            0,
            "flags {flags:#x} at ({}, {}): {}",
            pixel.x,
            pixel.y,
            io::Error::last_os_error()
        );
    }

    pub(super) fn send(&self, (x, y): Point, scale: f32, down: bool) {
        let mut pixel = Pixel {
            x: (x * scale).round() as i32,
            y: (y * scale).round() as i32,
        };
        unsafe {
            assert_eq!(
                GetForegroundWindow(),
                self.window,
                "fixture must retain foreground for touch"
            );
            assert_ne!(ClientToScreen(self.window, &mut pixel), 0);
            assert_eq!(
                WindowFromPoint(pixel),
                self.window,
                "touch falls inside the fixture"
            );
        }
        if down {
            assert!(self.contact.get().is_none());
            Self::inject(
                pixel,
                POINTER_FLAG_DOWN | POINTER_FLAG_INRANGE | POINTER_FLAG_INCONTACT,
            );
            self.contact.set(Some(pixel));
        } else {
            let down = self.contact.get().expect("matching active contact");
            Self::inject(down, POINTER_FLAG_UP);
            self.contact.set(None);
        }
    }

    pub(super) fn keep_contact(&self) {
        let pixel = self.contact.get().expect("update an active touch contact");
        Self::inject(
            pixel,
            POINTER_FLAG_UPDATE | POINTER_FLAG_INRANGE | POINTER_FLAG_INCONTACT,
        );
    }
}

impl Drop for Observer {
    fn drop(&mut self) {
        if self.mouse_down.get() {
            Self::inject_mouse_edge(false);
        }
        if let Some(pixel) = self.contact.take() {
            Self::inject(pixel, POINTER_FLAG_UP | POINTER_FLAG_CANCELED);
        }
        unsafe {
            RemoveWindowSubclass(self.window, observe, 1);
        }
    }
}
