// SPDX-License-Identifier: Apache-2.0

// Pinned Slint 1.19.1 Winit backend. The regular native request remains in use
// for native damage, embedded event loops, and windows with event filters.
export const windowsWinitPerformance = [
  ['renderer/sw.rs', '        let age = target_buffer.age();',
    `        // Opt in only for windows with sustained, dense changes. Sparse damage
        // and every other platform keep the buffer's actual age.
        let age = if cfg!(target_os = "windows")
            && std::env::var_os("CHROVELLEAF_FULL_REDRAW").as_deref()
                == Some(std::ffi::OsStr::new("1"))
        {
            0
        } else {
            target_buffer.age()
        };`],
  ['accesskit.rs', `        let win = self.window_adapter_weak.clone();
        i_slint_core::timers::Timer::single_shot(Default::default(), move || {
            WinitWindowAdapter::with_access_kit_adapter_from_weak_window_adapter(
                win,
                |self_cell| {
                    self_cell.borrow_mut().rebuild_tree_of_dirty_nodes();`, `        let win = self.window_adapter_weak.clone();
        // Windows sends changed properties synchronously on the window thread.
        // A fixed, non-restarting deadline lets consecutive updates share a tree diff.
        let delay = if cfg!(target_os = "windows") {
            std::time::Duration::from_millis(20)
        } else {
            std::time::Duration::ZERO
        };
        i_slint_core::timers::Timer::single_shot(delay, move || {
            WinitWindowAdapter::with_access_kit_adapter_from_weak_window_adapter(
                win,
                |self_cell| {
                    self_cell.borrow_mut().rebuild_tree_of_dirty_nodes();`],
  ['event_loop.rs', 'use std::rc::Rc;', `use std::rc::Rc;
#[cfg(target_os = "windows")]
use std::sync::atomic::Ordering;`],
  ['event_loop.rs', '    UserEvent(Box<dyn FnOnce() + Send>),', `    UserEvent(Box<dyn FnOnce() + Send>),
    #[cfg(target_os = "windows")]
    QueuedRedraw { generation: usize, serial: u64 },`],
  ['event_loop.rs', '            Self::UserEvent(_) => write!(f, "UserEvent"),',
    `            Self::UserEvent(_) => write!(f, "UserEvent"),
            #[cfg(target_os = "windows")]
            Self::QueuedRedraw { .. } => write!(f, "QueuedRedraw"),`],
  ['event_loop.rs', `    custom_application_handler: Option<Box<dyn crate::CustomApplicationHandler>>,
}`, `    custom_application_handler: Option<Box<dyn crate::CustomApplicationHandler>>,
    #[cfg(target_os = "windows")]
    queued_redraw: Option<u64>,
    #[cfg(target_os = "windows")]
    queued_redraw_serial: u64,
    #[cfg(target_os = "windows")]
    windows_resumed: bool,
}`],
  ['event_loop.rs', `            custom_application_handler,
        }
    }
`, `            custom_application_handler,
            #[cfg(target_os = "windows")]
            queued_redraw: None,
            #[cfg(target_os = "windows")]
            queued_redraw_serial: 0,
            #[cfg(target_os = "windows")]
            windows_resumed: false,
        }
    }

    #[cfg(target_os = "windows")]
    fn queue_windows_redraw(&mut self, event_loop: &ActiveEventLoop) {
        if !self.windows_resumed
            || self.pump.is_some()
            || self.custom_application_handler.is_some()
            || self.queued_redraw.is_some()
            || event_loop.exiting()
            || !self
                .shared_backend_data
                .active_windows
                .borrow()
                .values()
                .filter_map(|window| window.upgrade())
                .any(|window| window.pending_redraw())
        {
            return;
        }

        let generation = self.shared_backend_data.event_loop_generation.load(Ordering::Relaxed);
        let serial = self.queued_redraw_serial.wrapping_add(1);
        let event = SlintEvent(CustomEvent::QueuedRedraw { generation, serial });
        if self.shared_backend_data.event_loop_proxy.send_event(event).is_ok() {
            self.queued_redraw_serial = serial;
            self.queued_redraw = Some(serial);
        }
    }

    #[cfg(target_os = "windows")]
    fn dispatch_queued_redraw(
        &mut self,
        event_loop: &ActiveEventLoop,
        generation: usize,
        serial: u64,
    ) {
        if self.queued_redraw != Some(serial)
            || self.shared_backend_data.event_loop_generation.load(Ordering::Relaxed) != generation
        {
            return;
        }
        self.queued_redraw = None;
        if !self.windows_resumed || event_loop.exiting() || self.pump.is_some() {
            return;
        }

        // Paint one window per event to yield to application work between windows.
        let window = self
            .shared_backend_data
            .active_windows
            .borrow()
            .values()
            .filter_map(|window| window.upgrade())
            .filter_map(|window| window.queued_redraw_priority().map(|priority| (priority, window)))
            .min_by_key(|(priority, _)| *priority);

        if let Some((_, window)) = window
            && let Some(window_id) = window.take_queued_redraw()
        {
            winit::application::ApplicationHandler::window_event(
                self,
                event_loop,
                window_id,
                WindowEvent::RedrawRequested,
            );
        }
    }
`],
  ['event_loop.rs', `        if let Err(err) = self.shared_backend_data.create_inactive_windows(event_loop) {
            self.loop_error = Some(err);
            event_loop.exit();
        }
    }

    fn window_event(`, `        if let Err(err) = self.shared_backend_data.create_inactive_windows(event_loop) {
            self.loop_error = Some(err);
            event_loop.exit();
            return;
        }
        #[cfg(target_os = "windows")]
        {
            self.windows_resumed = true;
        }
    }

    fn window_event(`],
  ['event_loop.rs', `                self.shared_backend_data.context().update_timers_and_animations();
            }
            CustomEvent::UserEventWithEventLoop`, `                self.shared_backend_data.context().update_timers_and_animations();
                #[cfg(target_os = "windows")]
                self.queue_windows_redraw(event_loop);
            }
            #[cfg(target_os = "windows")]
            CustomEvent::QueuedRedraw { generation, serial } => {
                self.dispatch_queued_redraw(event_loop, generation, serial);
            }
            CustomEvent::UserEventWithEventLoop`],
  ['event_loop.rs', '    fn suspended(&mut self, event_loop: &ActiveEventLoop) {', `    fn suspended(&mut self, event_loop: &ActiveEventLoop) {
        #[cfg(target_os = "windows")]
        {
            self.windows_resumed = false;
            self.queued_redraw = None;
        }`],
  ['event_loop.rs', '    fn exiting(&mut self, event_loop: &ActiveEventLoop) {', `    fn exiting(&mut self, event_loop: &ActiveEventLoop) {
        #[cfg(target_os = "windows")]
        {
            self.windows_resumed = false;
            self.queued_redraw = None;
        }`],
  ['winitwindowadapter.rs', '    pending_redraw: Cell<bool>,', `    pending_redraw: Cell<bool>,
    #[cfg(target_os = "windows")]
    last_draw_started: Cell<Option<std::time::Instant>>,
    #[cfg(target_os = "windows")]
    queued_redraw_refresh: Cell<Option<(std::time::Instant, std::time::Duration)>>,`],
  ['winitwindowadapter.rs', '            pending_redraw: Default::default(),',
    `            pending_redraw: Default::default(),
            #[cfg(target_os = "windows")]
            last_draw_started: Default::default(),
            #[cfg(target_os = "windows")]
            queued_redraw_refresh: Default::default(),`],
  ['winitwindowadapter.rs', '    /// Draw the items of the specified `component` in the given window.', `    #[cfg(target_os = "windows")]
    pub(crate) fn queued_redraw_priority(&self) -> Option<std::time::Instant> {
        use std::time::{Duration, Instant};

        if !self.pending_redraw() || self.visibility() == WindowVisibility::Hidden {
            return None;
        }
        let started = self.last_draw_started.get()?;
        let window = self.winit_window()?;
        let now = Instant::now();
        let interval = match self.queued_redraw_refresh.get() {
            Some((measured, interval)) if now.duration_since(measured) < Duration::from_secs(1) => {
                interval
            }
            _ => {
                let millihertz = window
                    .current_monitor()
                    .and_then(|monitor| monitor.refresh_rate_millihertz())
                    .filter(|&rate| rate != 0)
                    .unwrap_or(60_000);
                let interval = Duration::from_nanos(1_000_000_000_000 / u64::from(millihertz));
                self.queued_redraw_refresh.set(Some((now, interval)));
                interval
            }
        };
        if now.duration_since(started) < interval
            || window.is_minimized() == Some(true)
            || window.is_visible() == Some(false)
        {
            return None;
        }

        // An intercepted native redraw may have ordering requirements of its own.
        let filter = self.window_event_filter.take();
        let has_filter = filter.is_some();
        self.window_event_filter.set(filter);
        if has_filter || Self::native_update_region_pending(&window)? {
            return None;
        }
        Some(started)
    }

    #[cfg(target_os = "windows")]
    fn native_update_region_pending(window: &winit::window::Window) -> Option<bool> {
        use windows::Win32::Graphics::Gdi::GetUpdateRect;
        let hwnd = Self::win32_redraw_handle(window)?;
        // SAFETY: The borrowed Winit window owns the handle for the duration of the call.
        Some(unsafe { GetUpdateRect(hwnd, None, false) }.as_bool())
    }

    #[cfg(target_os = "windows")]
    fn win32_redraw_handle(window: &winit::window::Window) -> Option<windows::Win32::Foundation::HWND> {
        use raw_window_handle::{HasWindowHandle, RawWindowHandle};
        use windows::Win32::Foundation::HWND;

        let RawWindowHandle::Win32(handle) = window.window_handle().ok()?.as_raw() else {
            return None;
        };
        Some(HWND(handle.hwnd.get() as *mut core::ffi::c_void))
    }

    #[cfg(target_os = "windows")]
    pub(crate) fn take_queued_redraw(&self) -> Option<winit::window::WindowId> {
        use windows::Win32::Graphics::Gdi::{RDW_NOCHILDREN, RDW_NOINTERNALPAINT, RedrawWindow};

        let window = self.winit_window()?;
        let hwnd = Self::win32_redraw_handle(&window)?;
        // Recheck and preserve native update regions, including child windows.
        if Self::native_update_region_pending(&window)? {
            return None;
        }
        // SAFETY: The Winit window owns the handle. Only clear a pending internal paint.
        unsafe { RedrawWindow(Some(hwnd), None, None, RDW_NOINTERNALPAINT | RDW_NOCHILDREN) }
            .as_bool()
            .then(|| window.id())
    }

    /// Draw the items of the specified \`component\` in the given window.`],
  ['winitwindowadapter.rs', `        #[cfg(target_os = "windows")]
        self.mark_windows_update_region_dirty();`, `        #[cfg(target_os = "windows")]
        {
            self.last_draw_started.set(Some(std::time::Instant::now()));
            self.mark_windows_update_region_dirty();
        }`],
  ['winitwindowadapter.rs', `        match event {
            WinitWindowEvent::RedrawRequested => self.draw()?,`, `        #[cfg(target_os = "windows")]
        if matches!(event, WinitWindowEvent::Moved(_) | WinitWindowEvent::ScaleFactorChanged { .. }) {
            self.queued_redraw_refresh.set(None);
        }

        match event {
            WinitWindowEvent::RedrawRequested => self.draw()?,`],
  ['winitwindowadapter.rs', `        self.shown.set(visibility);
        self.pending_resize_event_after_show`, `        self.shown.set(visibility);
        #[cfg(target_os = "windows")]
        {
            self.last_draw_started.set(None);
            self.queued_redraw_refresh.set(None);
        }
        self.pending_resize_event_after_show`],
];
