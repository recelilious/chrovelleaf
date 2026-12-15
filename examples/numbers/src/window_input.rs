use crate::{NumbersExample, NumericFocusModality, NumericStepperRepeatState};
use i_slint_backend_winit::winit::{
    event::{ElementState, KeyEvent, WindowEvent},
    keyboard::{Key, KeyCode, ModifiersState, NamedKey, PhysicalKey},
};
use i_slint_backend_winit::{EventResult, WinitWindowAccessor};
use slint::ComponentHandle;

pub struct WindowInput {
    pub modality: NumericFocusModality,
    pub repeat: NumericStepperRepeatState,
    modifiers: ModifiersState,
    #[cfg(windows)]
    has_been_active: bool,
}

impl Default for WindowInput {
    fn default() -> Self {
        Self {
            modality: NumericFocusModality::Keyboard,
            repeat: NumericStepperRepeatState {
                tracked: true,
                ..Default::default()
            },
            modifiers: ModifiersState::empty(),
            #[cfg(windows)]
            has_been_active: false,
        }
    }
}

impl WindowInput {
    pub fn observe(&mut self, _window: &slint::Window, event: &WindowEvent) -> bool {
        let previous = (self.modality, self.repeat.active, self.repeat.generation);
        match event {
            WindowEvent::Focused(active) => {
                #[cfg(windows)]
                if *active {
                    // Chromium recalculates the pointer target on return. Win32 winit
                    // can suppress a move at the same pixel or report the enter later.
                    if self.has_been_active
                        && !self.repeat.active
                        && _window.with_winit_window(cursor_over_win32_client) == Some(true)
                    {
                        self.modality = NumericFocusModality::Pointer;
                    }
                    self.has_been_active = true;
                }
                self.repeat.active = *active;
                if !active {
                    self.modifiers = ModifiersState::empty();
                    self.repeat.generation = self.repeat.generation.wrapping_add(1);
                }
            }
            WindowEvent::ModifiersChanged(modifiers) => self.modifiers = modifiers.state(),
            WindowEvent::CursorMoved { .. }
            | WindowEvent::MouseInput { .. }
            | WindowEvent::Touch(_) => {
                self.modality = NumericFocusModality::Pointer;
            }
            WindowEvent::KeyboardInput {
                event,
                is_synthetic,
                ..
            } => {
                if Self::is_activation_release(event) {
                    self.repeat.generation = self.repeat.generation.wrapping_add(1);
                }
                if !is_synthetic && self.is_modality_key(&event.logical_key) {
                    self.modality = NumericFocusModality::Keyboard;
                }
            }
            _ => {}
        }
        previous != (self.modality, self.repeat.active, self.repeat.generation)
    }

    pub fn is_activation_release(event: &KeyEvent) -> bool {
        event.state == ElementState::Released
            && !event.repeat
            && (matches!(
                event.logical_key,
                Key::Named(NamedKey::Space | NamedKey::Enter)
            ) || event.physical_key == PhysicalKey::Code(KeyCode::Space))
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

#[cfg(windows)]
fn cursor_over_win32_client(window: &i_slint_backend_winit::winit::window::Window) -> bool {
    use i_slint_backend_winit::winit::raw_window_handle::{HasWindowHandle, RawWindowHandle};
    use windows_sys::Win32::{
        Foundation::{POINT, RECT},
        Graphics::Gdi::ScreenToClient,
        UI::WindowsAndMessaging::{
            GetAncestor, GetClientRect, GetCursorPos, WindowFromPoint, GA_ROOT,
        },
    };

    let Ok(handle) = window.window_handle() else {
        return false;
    };
    let RawWindowHandle::Win32(handle) = handle.as_raw() else {
        return false;
    };
    let hwnd = handle.hwnd.get() as _;
    let mut cursor = POINT::default();
    let mut client = RECT::default();
    // The borrowed winit handle is valid for this synchronous hit test.
    unsafe {
        GetCursorPos(&mut cursor) != 0
            && GetAncestor(WindowFromPoint(cursor), GA_ROOT) == hwnd
            && ScreenToClient(hwnd, &mut cursor) != 0
            && GetClientRect(hwnd, &mut client) != 0
            && (client.left..client.right).contains(&cursor.x)
            && (client.top..client.bottom).contains(&cursor.y)
    }
}

pub fn watch_example(app: &NumbersExample) {
    let mut state = WindowInput::default();
    app.set_window_modality(state.modality);
    app.set_window_stepper_repeat(state.repeat.clone());
    let weak = app.as_weak();
    app.window().on_winit_window_event(move |window, event| {
        if let Some(app) = weak.upgrade() {
            if state.observe(window, event) {
                app.set_window_modality(state.modality);
                app.set_window_stepper_repeat(state.repeat.clone());
            }
        }
        EventResult::Propagate
    });
}
