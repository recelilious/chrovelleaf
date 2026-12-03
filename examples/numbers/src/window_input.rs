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
        }
    }
}

impl WindowInput {
    pub fn observe(&mut self, event: &WindowEvent) -> bool {
        let previous = (self.modality, self.repeat.active, self.repeat.generation);
        match event {
            WindowEvent::Focused(active) => {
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

pub fn watch_example(app: &NumbersExample) {
    let mut state = WindowInput::default();
    app.set_window_modality(state.modality);
    app.set_window_stepper_repeat(state.repeat.clone());
    let weak = app.as_weak();
    app.window().on_winit_window_event(move |_, event| {
        if let Some(app) = weak.upgrade() {
            if state.observe(event) {
                app.set_window_modality(state.modality);
                app.set_window_stepper_repeat(state.repeat.clone());
            }
        }
        EventResult::Propagate
    });
}
