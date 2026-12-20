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
    #[cfg(target_os = "linux")]
    keys: StepperKeys,
    stepper_key_replayed: bool,
    #[cfg(windows)]
    has_been_active: bool,
}

// X11 reports the keys already down on focus entry as synthetic presses.
// WSLg can follow one with a non-repeating press for the same physical hold.
// Track only the intersection with this window's pre-blur activation keys.
#[cfg(any(target_os = "linux", test))]
#[derive(Default)]
struct StepperKeys {
    held: u8,
    awaiting_confirmation: u8,
    replayed: u8,
}

#[cfg(any(target_os = "linux", test))]
impl StepperKeys {
    fn deactivate(&mut self) {
        self.awaiting_confirmation = std::mem::take(&mut self.held);
        self.replayed = 0;
    }

    fn observe(&mut self, key: PhysicalKey, down: bool, synthetic: bool, active: bool) -> bool {
        let bit = match key {
            PhysicalKey::Code(KeyCode::Space) => 1,
            PhysicalKey::Code(KeyCode::Enter) => 2,
            PhysicalKey::Code(KeyCode::NumpadEnter) => 4,
            _ => 0,
        };
        if synthetic {
            // Synthetic releases can precede focus loss. They cancel timers
            // but do not establish that the user lifted a finger.
            if active && down && self.awaiting_confirmation & bit != 0 {
                self.held |= bit;
                self.replayed |= bit;
            }
        } else {
            if active {
                // Ordinary input ends the focus-entry inventory. A key released
                // outside this window may never deliver a real release here.
                self.awaiting_confirmation = 0;
            }
            if !down {
                self.held &= !bit;
                self.awaiting_confirmation &= !bit;
                self.replayed &= !bit;
            } else if active {
                self.held |= bit;
            }
        }
        active && down && self.replayed & bit != 0
    }
}

impl WindowInput {
    /// Returns the initial or most recently observed state.
    pub fn state(&self) -> WindowInputState {
        self.state
    }

    /// Whether this event replays a held stepper key on Linux focus re-entry.
    ///
    /// Bind this to NumberField's `stepper-key-replayed` after every call to
    /// [`Self::observe`], even when the state snapshot is unchanged. Continue
    /// propagating the event so other controls and shortcuts still receive it.
    pub fn stepper_key_replayed(&self) -> bool {
        self.stepper_key_replayed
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
        self.stepper_key_replayed = false;
        match event {
            WindowEvent::Focused(active) => {
                #[cfg(target_os = "linux")]
                if self.state.active && !active {
                    self.keys.deactivate();
                }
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
                #[cfg(target_os = "linux")]
                if !event.repeat || event.state == ElementState::Pressed {
                    self.stepper_key_replayed = self.keys.observe(
                        event.physical_key,
                        event.state == ElementState::Pressed,
                        *is_synthetic,
                        self.state.active,
                    );
                }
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

#[cfg(test)]
mod tests {
    use super::*;

    const SPACE: PhysicalKey = PhysicalKey::Code(KeyCode::Space);
    const ENTER: PhysicalKey = PhysicalKey::Code(KeyCode::Enter);
    const NUMPAD: PhysicalKey = PhysicalKey::Code(KeyCode::NumpadEnter);

    #[test]
    fn replay_requires_the_same_held_key_and_ends_at_real_release() {
        for key in [SPACE, ENTER, NUMPAD] {
            for synthetic_up in [false, true] {
                let mut keys = StepperKeys::default();
                assert!(!keys.observe(key, true, false, true));
                if synthetic_up {
                    assert!(!keys.observe(key, false, true, true));
                }
                keys.deactivate();
                assert!(keys.observe(key, true, true, true));
                // The window can lose focus again before the first real repeat.
                keys.deactivate();
                assert!(keys.observe(key, true, true, true));
                for other in [SPACE, ENTER, NUMPAD, PhysicalKey::Code(KeyCode::Tab)] {
                    if other != key {
                        assert!(!keys.observe(other, true, false, true));
                        assert!(!keys.observe(other, false, false, true));
                    }
                    assert!(keys.observe(key, true, false, true));
                }
                assert!(!keys.observe(key, false, false, true));
                assert!(!keys.observe(key, true, false, true));
            }
        }
    }

    #[test]
    fn absent_confirmation_or_a_release_while_away_allows_a_fresh_press() {
        let mut keys = StepperKeys::default();
        assert!(!keys.observe(SPACE, true, false, true));
        keys.deactivate();
        assert!(!keys.observe(ENTER, true, true, true));
        assert!(!keys.observe(SPACE, true, false, true));
        assert!(!keys.observe(SPACE, true, true, true));
        keys.deactivate();
        assert!(!keys.observe(SPACE, false, false, false));
        assert!(!keys.observe(SPACE, true, true, true));
        assert!(!keys.observe(SPACE, true, false, true));
    }

    #[test]
    fn confirmed_keys_clear_independently() {
        let mut keys = StepperKeys::default();
        for key in [SPACE, ENTER] {
            assert!(!keys.observe(key, true, false, true));
        }
        keys.deactivate();
        for key in [SPACE, ENTER] {
            assert!(keys.observe(key, true, true, true));
        }
        assert!(!keys.observe(ENTER, false, false, true));
        assert!(keys.observe(SPACE, true, false, true));
        assert!(!keys.observe(ENTER, true, false, true));
    }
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
