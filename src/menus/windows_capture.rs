// SPDX-License-Identifier: Apache-2.0
//! Win32 capture interruption forwarding for a host's Slint window.

use raw_window_handle::{HasWindowHandle, RawWindowHandle};
use slint::{platform::WindowEvent, ComponentHandle};
#[cfg(feature = "windows-host")]
use std::cell::RefCell;
use std::{
    cell::Cell,
    io::{Error, ErrorKind, Result as IoResult},
    panic::{catch_unwind, AssertUnwindSafe},
    ptr,
    rc::Rc,
};
#[cfg(feature = "windows-host")]
use windows_sys::Win32::UI::WindowsAndMessaging::{
    WM_SETTINGCHANGE, WM_SYSCOLORCHANGE, WM_THEMECHANGED,
};

type WindowProc = unsafe extern "system" fn(isize, u32, usize, isize, usize, usize) -> isize;
const SUBCLASS_ID: usize = 1;
const WM_NCDESTROY: u32 = 0x0082;
const WM_LBUTTONDOWN: u32 = 0x0201;
const WM_LBUTTONUP: u32 = 0x0202;
const WM_CAPTURECHANGED: u32 = 0x0215;

// The system Common Controls v5 DLL exports GetWindowSubclass only by ordinal.
// Import it directly so standalone hosts can start without a v6 application manifest.
#[link(name = "comctl32", kind = "raw-dylib")]
unsafe extern "system" {
    #[link_ordinal(411)]
    fn GetWindowSubclass(window: isize, proc: WindowProc, id: usize, data: *mut usize) -> i32;
}

#[link(name = "comctl32")]
unsafe extern "system" {
    fn SetWindowSubclass(window: isize, proc: WindowProc, id: usize, data: usize) -> i32;
    fn RemoveWindowSubclass(window: isize, proc: WindowProc, id: usize) -> i32;
    fn DefSubclassProc(window: isize, message: u32, wparam: usize, lparam: isize) -> isize;
}

#[link(name = "user32")]
unsafe extern "system" {
    fn GetWindowThreadProcessId(window: isize, process_id: *mut u32) -> u32;
}

#[link(name = "kernel32")]
unsafe extern "system" {
    fn GetCurrentThreadId() -> u32;
}

/// Forwards an interrupted primary-button capture to a displayed Slint window on Windows.
///
/// Install once for each winit window containing command menus. Keep the registration
/// on the window's UI thread. It uses a weak component handle and detaches on drop
/// or when Windows destroys the native window.
#[must_use = "keep this registration alive while the window receives input"]
pub struct WindowsMenuCapture {
    state: Rc<State>,
}

impl WindowsMenuCapture {
    /// Show a single main window, protect its menu presses and run Slint's event loop.
    ///
    /// Use this in place of `component.run()` on Windows with winit. The first event-loop
    /// turn supplies the native window. An installation error stops startup and reaches
    /// the caller. The registration is released when the loop returns.
    ///
    /// For an existing event loop or independently managed windows, use [Self::install].
    pub fn run<C: ComponentHandle + 'static>(component: &C) -> Result<(), slint::PlatformError> {
        Self::run_with_install(component, Self::install)
    }

    pub(crate) fn run_with_install<C: ComponentHandle + 'static>(
        component: &C,
        install: impl FnOnce(&C) -> IoResult<Self> + 'static,
    ) -> Result<(), slint::PlatformError> {
        let outcome = Rc::new(Cell::new(None));
        let pending = outcome.clone();
        let window = component.as_weak();
        // Queue once on the UI thread. winit can defer HWND creation until the loop
        // resumes. Keeping the task handle lets us cancel it on an early startup exit.
        let setup = slint::spawn_local(async move {
            if let Some(window) = window.upgrade() {
                let registration = install(&window);
                if registration.is_err() {
                    let _ = window.hide();
                    let _ = slint::quit_event_loop();
                }
                pending.set(Some(registration));
            }
        })
        .map_err(|error| slint::PlatformError::OtherError(Box::new(error)))?;
        let result = component.run();
        setup.abort();
        match outcome.take() {
            Some(Err(error)) => Err(slint::PlatformError::OtherError(Box::new(error))),
            Some(Ok(_guard)) => result,
            None => result.and(Err(slint::PlatformError::Other(
                "window closed before Windows menu capture could start".into(),
            ))),
        }
    }

    /// Install for the component's own window after its native handle is available.
    ///
    /// A duplicate install returns [ErrorKind::AlreadyExists]. A window with no native
    /// handle yet returns [ErrorKind::NotFound].
    pub fn install<C: ComponentHandle + 'static>(component: &C) -> IoResult<Self> {
        Self::install_inner(
            component,
            #[cfg(feature = "windows-host")]
            None,
        )
    }

    #[cfg(feature = "windows-host")]
    pub(crate) fn install_with_preference_hook<C: ComponentHandle + 'static>(
        component: &C,
        notify: impl Fn() + 'static,
    ) -> IoResult<Self> {
        Self::install_inner(component, Some(Rc::new(notify)))
    }

    fn install_inner<C: ComponentHandle + 'static>(
        component: &C,
        #[cfg(feature = "windows-host")] preference_changed: Option<Rc<dyn Fn()>>,
    ) -> IoResult<Self> {
        let handle = component.window().window_handle();
        let raw = handle
            .window_handle()
            .map_err(|error| Error::new(ErrorKind::NotFound, error.to_string()))?;
        let RawWindowHandle::Win32(handle) = raw.as_raw() else {
            return Err(Error::new(
                ErrorKind::InvalidInput,
                "expected a Win32 window",
            ));
        };
        let window = handle.hwnd.get();
        // SAFETY: The raw handle is borrowed from the component's window. Querying it
        // does not retain it, and native subclasses must be installed on the owning thread.
        if unsafe { GetWindowThreadProcessId(window, ptr::null_mut()) != GetCurrentThreadId() } {
            return Err(Error::new(
                ErrorKind::InvalidInput,
                "install Windows menu capture on the window's UI thread",
            ));
        }
        let mut previous = 0;
        if unsafe { GetWindowSubclass(window, window_proc, SUBCLASS_ID, &mut previous) } != 0 {
            return Err(Error::new(
                ErrorKind::AlreadyExists,
                "window capture already installed",
            ));
        }

        let weak = component.as_weak();
        let state = Rc::new(State {
            window,
            active: Cell::new(true),
            native_reference: Cell::new(ptr::null()),
            primary_held: Cell::new(false),
            in_primary_release: Cell::new(false),
            #[cfg(feature = "windows-host")]
            preference_changed: RefCell::new(preference_changed),
            cancel: Box::new(move || {
                if let Some(component) = weak.upgrade() {
                    let _ = component
                        .window()
                        .dispatch_event_with_result(WindowEvent::PointerExited);
                }
            }),
        });
        let native = Rc::into_raw(state.clone());
        state.native_reference.set(native);
        // SAFETY: The callback and subclass reference share the owning UI thread.
        // One strong reference is reserved for Windows until detach or destruction.
        if unsafe { SetWindowSubclass(window, window_proc, SUBCLASS_ID, native as usize) } == 0 {
            state.release_native_reference();
            return Err(Error::other("Windows refused the menu capture subclass"));
        }
        Ok(Self { state })
    }
}

impl Drop for WindowsMenuCapture {
    fn drop(&mut self) {
        self.state.detach();
    }
}

struct State {
    window: isize,
    active: Cell<bool>,
    native_reference: Cell<*const State>,
    primary_held: Cell<bool>,
    in_primary_release: Cell<bool>,
    cancel: Box<dyn Fn()>,
    #[cfg(feature = "windows-host")]
    preference_changed: RefCell<Option<Rc<dyn Fn()>>>,
}

impl State {
    fn detach(&self) {
        self.active.set(false);
        #[cfg(feature = "windows-host")]
        self.preference_changed.take();
        if !self.native_reference.get().is_null()
            && unsafe { RemoveWindowSubclass(self.window, window_proc, SUBCLASS_ID) } != 0
        {
            self.release_native_reference();
        }
    }

    fn release_native_reference(&self) {
        let pointer = self.native_reference.replace(ptr::null());
        if !pointer.is_null() {
            // SAFETY: This is the original pointer from Rc::into_raw. Clearing it
            // first releases the native reference once, including on reentrant destruction.
            unsafe { drop(Rc::from_raw(pointer)) };
        }
    }
}

unsafe extern "system" fn window_proc(
    window: isize,
    message: u32,
    wparam: usize,
    lparam: isize,
    _id: usize,
    data: usize,
) -> isize {
    // SAFETY: The registered subclass owns the raw reference at entry. The frame takes
    // its own reference because DefSubclassProc can re-enter, destroy the window or run
    // host code that drops the registration before the original call returns.
    let state = unsafe {
        let raw = data as *const State;
        Rc::increment_strong_count(raw);
        Rc::from_raw(raw)
    };
    if message == WM_NCDESTROY {
        state.detach();
        let result = unsafe { DefSubclassProc(window, message, wparam, lparam) };
        // Windows has finished the destruction path, even if removal itself failed.
        state.release_native_reference();
        return result;
    }
    if !state.active.get() {
        return unsafe { DefSubclassProc(window, message, wparam, lparam) };
    }

    let interrupted = match message {
        WM_LBUTTONDOWN => {
            state.primary_held.set(true);
            false
        }
        WM_CAPTURECHANGED if lparam != window => {
            state.primary_held.replace(false) && !state.in_primary_release.get()
        }
        _ => false,
    };
    let prior_release = state.in_primary_release.get();
    if message == WM_LBUTTONUP {
        state.in_primary_release.set(true);
    }
    let result = unsafe { DefSubclassProc(window, message, wparam, lparam) };
    if message == WM_LBUTTONUP {
        state.in_primary_release.set(prior_release);
        state.primary_held.set(false);
    }
    if interrupted && state.active.get() {
        // Slint focus callbacks may run host code. Keep Rust unwinding on this
        // side of the Win32 callback boundary.
        let _ = catch_unwind(AssertUnwindSafe(|| (state.cancel)()));
    }
    #[cfg(feature = "windows-host")]
    if matches!(
        message,
        WM_SETTINGCHANGE | WM_SYSCOLORCHANGE | WM_THEMECHANGED
    ) {
        // DefSubclassProc may have destroyed the window or detached the guard.
        // Release the borrow before queuing the refresh.
        let notify = state.preference_changed.borrow().clone();
        if let Some(notify) = notify {
            let _ = catch_unwind(AssertUnwindSafe(|| notify()));
        }
    }
    result
}
