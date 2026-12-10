// SPDX-License-Identifier: Apache-2.0

// This is a window policy. A Disclosure cannot observe an input outside its clip or clear an
// arbitrary host item's focus. Run after normal dispatch and leave its result intact.
export const disclosureFocusExtensions = {
  'i-slint-core': [
    ['api.rs', '        self.0.window_item_virtual_keyboard()\n    }\n\n    /// Dispatch a window event to the scene.',
      `        self.0.window_item_virtual_keyboard()
    }

    /// Clear the current focus when a primary mouse press has no accepting target in this window.
    ///
    /// Off by default. Touch, popup routing, grabs and delayed presses retain their normal policy.
    pub fn set_clear_focus_on_unhandled_primary_press(&self, enabled: bool) {
        self.0.clear_focus_on_unhandled_primary_press.set(enabled);
    }

    /// Dispatch a window event to the scene.`],
    ['input.rs', '    /// Arm the in-window drag: seed',
      `    pub(crate) fn is_dispatching_pointer_sequence(&self) -> bool {
        self.grabbed || self.has_delayed_event() || self.drag_data.is_some()
    }

    /// Arm the in-window drag: seed`],
    ['window.rs', '    native_drag: RefCell<Option<NativePendingDrag>>,',
      `    native_drag: RefCell<Option<NativePendingDrag>>,
    pub(crate) clear_focus_on_unhandled_primary_press: Cell<bool>,`],
    ['window.rs', '            native_drag: Default::default(),',
      `            native_drag: Default::default(),
            clear_focus_on_unhandled_primary_press: Cell::new(false),`],
    ['window.rs', '        let active_popups = &WindowInner::from_pub(parent_adapter.window()).active_popups;',
      `        let active_popups = &WindowInner::from_pub(parent_adapter.window()).active_popups;
        let focus_to_clear = if self.clear_focus_on_unhandled_primary_press.get()
            && matches!(
                event,
                MouseEvent::Pressed { button: PointerEventButton::Left, touch_finger_id: 0, .. }
            )
            && active_popups.borrow().is_empty()
            && !mouse_input_state.is_dispatching_pointer_sequence()
            && self.native_drag.borrow().is_none()
        {
            self.focus_item.borrow().upgrade()
        } else {
            None
        };`],
    ['window.rs', '        let drag_action = mouse_input_state.drop_target_action();',
      `        let delayed_for_focus = focus_to_clear.is_some() && mouse_input_state.has_delayed_event();
        let drag_action = mouse_input_state.drop_target_action();`],
    ['window.rs', '        Some(MouseDispatchResult { drag_action, accepted })',
      `        if let Some(item) = focus_to_clear && !accepted && !delayed_for_focus {
            let has_popup = !active_popups.borrow().is_empty();
            if !has_popup {
                // set_focus_item(false) clears the original item only if it is still focused.
                self.set_focus_item(&item, false, FocusReason::PointerClick);
            }
        }
        Some(MouseDispatchResult { drag_action, accepted })`],
  ],
};
