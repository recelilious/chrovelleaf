// SPDX-License-Identifier: Apache-2.0
//! Window input for consumer-owned NumberField bindings.
//!
//! Bind one observer to each window's existing event handler before showing the
//! window. Apply the initial state from [`WindowInput::state`] and use subsequent
//! snapshots before dispatch to Slint. The application owns event propagation.

pub use i_slint_backend_winit::{winit, EventResult, WinitWindowAccessor};
use winit::{
    event::{ElementState, KeyEvent, WindowEvent},
    keyboard::{Key, KeyCode, ModifiersState, NamedKey, PhysicalKey},
};

/// The values a host maps to the NumberField inputs in one window.
#[derive(Clone, Copy, Debug, Default, Eq, PartialEq)]
pub struct WindowInputState {
    /// Selects pointer modality when true and keyboard modality when false.
    pub pointer: bool,
    /// Whether winit reports the window as focused.
    pub active: bool,
    /// NumberField repeat generation. The corresponding Slint state uses `tracked: true`.
    pub repeat_generation: i32,
}

/// A winit input observer for a single Slint window.
///
/// It neither installs a window handler nor chooses how the host handles events.
#[derive(Default)]
pub struct WindowInput {
    state: WindowInputState,
    modifiers: ModifiersState,
    #[cfg(windows)]
    has_been_active: bool,
}

impl WindowInput {
    /// Returns the initial or most recently observed state.
    pub fn state(&self) -> WindowInputState {
        self.state
    }

    /// Observes an event for the paired window and returns a snapshot if a binding changed.
    ///
    /// Call this from the application's pre-dispatch window event handler.
    pub fn observe(
        &mut self,
        _window: &slint::Window,
        event: &WindowEvent,
    ) -> Option<WindowInputState> {
        let previous = self.state;
        match event {
            WindowEvent::Focused(active) => {
                #[cfg(windows)]
                if *active {
                    // Chromium recalculates the pointer target on return. Win32 winit
                    // can suppress a move at the same pixel or report the enter later.
                    if self.has_been_active
                        && !self.state.active
                        && _window.with_winit_window(cursor_over_win32_client) == Some(true)
                    {
                        self.state.pointer = true;
                    }
                    self.has_been_active = true;
                }
                self.state.active = *active;
                if !active {
                    self.modifiers = ModifiersState::empty();
                    self.state.repeat_generation = self.state.repeat_generation.wrapping_add(1);
                }
            }
            WindowEvent::ModifiersChanged(modifiers) => self.modifiers = modifiers.state(),
            WindowEvent::CursorMoved { .. }
            | WindowEvent::MouseInput { .. }
            | WindowEvent::Touch(_) => self.state.pointer = true,
            WindowEvent::KeyboardInput {
                event,
                is_synthetic,
                ..
            } => {
                if is_activation_release(event) {
                    self.state.repeat_generation = self.state.repeat_generation.wrapping_add(1);
                }
                if !is_synthetic && self.is_modality_key(&event.logical_key) {
                    self.state.pointer = false;
                }
            }
            _ => {}
        }
        (previous != self.state).then_some(self.state)
    }

    fn is_modality_key(&self, key: &Key) -> bool {
        !(self.modifiers.control_key()
            || self.modifiers.super_key()
            || (!cfg!(target_os = "macos") && self.modifiers.alt_key())
            || matches!(
                key,
                Key::Named(NamedKey::Control | NamedKey::Shift | NamedKey::Meta | NamedKey::Super)
            ))
    }
}

fn is_activation_release(event: &KeyEvent) -> bool {
    event.state == ElementState::Released
        && !event.repeat
        && (matches!(
            event.logical_key,
            Key::Named(NamedKey::Space | NamedKey::Enter)
        ) || event.physical_key == PhysicalKey::Code(KeyCode::Space))
}

#[cfg(windows)]
fn cursor_over_win32_client(window: &winit::window::Window) -> bool {
    use windows_sys::Win32::{
        Foundation::{POINT, RECT},
        Graphics::Gdi::ScreenToClient,
        UI::WindowsAndMessaging::{
            GetAncestor, GetClientRect, GetCursorPos, WindowFromPoint, GA_ROOT,
        },
    };
    use winit::raw_window_handle::{HasWindowHandle, RawWindowHandle};

    let Ok(handle) = window.window_handle() else {
        return false;
    };
    let RawWindowHandle::Win32(handle) = handle.as_raw() else {
        return false;
    };
    let hwnd = handle.hwnd.get() as _;
    let mut cursor = POINT::default();
    let mut client = RECT::default();
    // SAFETY: The borrowed winit handle is valid for this synchronous hit test.
    unsafe {
        GetCursorPos(&mut cursor) != 0
            && GetAncestor(WindowFromPoint(cursor), GA_ROOT) == hwnd
            && ScreenToClient(hwnd, &mut cursor) != 0
            && GetClientRect(hwnd, &mut client) != 0
            && (client.left..client.right).contains(&cursor.x)
            && (client.top..client.bottom).contains(&cursor.y)
    }
}
