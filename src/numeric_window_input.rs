// SPDX-License-Identifier: Apache-2.0
//! Window input for consumer-owned NumberField bindings.
//!
//! Bind one observer to each window's existing event handler before showing the
//! window. Apply the initial state from [`WindowInput::state`] and use subsequent
//! snapshots before dispatch to Slint. The application owns event propagation.

pub use i_slint_backend_winit::{winit, EventResult, WinitWindowAccessor};
use winit::{
    event::{ElementState, Ime, KeyEvent, MouseButton, WindowEvent},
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
    retained: RetainedInput,
    #[cfg(target_os = "linux")]
    keys: StepperKeys,
    #[cfg(target_os = "linux")]
    cursor: RestoreCursor,
    pointer_restore_generation: i32,
    stepper_key_replayed: bool,
    #[cfg(windows)]
    has_been_active: bool,
}

// Key-up is also a focus-visibility notification in React Aria. Remember its
// origin so dismissing a popup cannot deliver a stray release to the host.
#[derive(Default)]
struct RetainedInput {
    keys: Vec<PhysicalKey>,
    preediting: bool,
}

impl RetainedInput {
    fn key(
        &mut self,
        key: PhysicalKey,
        down: bool,
        repeat: bool,
        allowed: bool,
        valid: bool,
    ) -> Option<bool> {
        let allowed = allowed && !self.preediting;
        let prior = self.keys.iter().position(|held| *held == key);
        if down && !repeat {
            if let Some(index) = prior {
                self.keys.swap_remove(index);
            }
            if allowed {
                self.keys.push(key);
            }
            return (allowed && valid).then_some(true);
        }
        let index = prior?;
        if !down || !allowed {
            self.keys.swap_remove(index);
        }
        (allowed && valid).then_some(true)
    }

    fn reset(&mut self) {
        self.keys.clear();
        self.preediting = false;
    }
}

// The X11 focus notification includes a position even when the pointer is
// outside. Both Linux backends deliver a real entry as Entered then Moved.
#[cfg(any(target_os = "linux", test))]
#[derive(Default)]
struct RestoreCursor {
    position: Option<winit::dpi::PhysicalPosition<f64>>,
    parked: Option<winit::dpi::PhysicalPosition<f64>>,
    entered: Option<winit::event::DeviceId>,
    activated: Option<std::time::Instant>,
    focus_motion: bool,
}

#[cfg(any(target_os = "linux", test))]
impl RestoreCursor {
    fn focus(&mut self, active: bool) {
        self.focus_motion = active && self.position.is_none() && self.entered.is_none();
        if active {
            self.activated = self.parked.map(|_| std::time::Instant::now());
        } else {
            self.parked = self.position;
            self.activated = None;
        }
    }

    fn cancel(&mut self) {
        self.parked = None;
        self.activated = None;
        self.focus_motion = false;
    }

    fn observe(&mut self, event: &WindowEvent, generation: &mut i32) -> bool {
        match event {
            WindowEvent::CursorEntered { device_id } => {
                self.entered = Some(*device_id);
                self.focus_motion = false;
            }
            WindowEvent::CursorLeft { .. } => {
                self.entered = None;
                self.position = None;
                if self.activated.is_some() {
                    self.cancel();
                }
            }
            WindowEvent::CursorMoved {
                device_id,
                position,
            } => {
                if std::mem::take(&mut self.focus_motion) {
                    // No matching entry. This can be X11's stale focus point.
                    return false;
                }
                // Reconcile a late stationary enter, never a later hover.
                // Expire old evidence without a timer or delaying dispatch.
                if self.entered.take() == Some(*device_id)
                    && self.parked == Some(*position)
                    && self.activated.is_some_and(|start| {
                        start.elapsed() <= std::time::Duration::from_millis(100)
                    })
                {
                    *generation = generation.wrapping_add(1);
                }
                self.position = Some(*position);
                self.cancel();
            }
            WindowEvent::KeyboardInput {
                is_synthetic: false,
                ..
            }
            | WindowEvent::MouseInput { .. }
            | WindowEvent::MouseWheel { .. }
            | WindowEvent::Touch(_) => self.cancel(),
            _ => {}
        }
        true
    }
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

/// One pending Tab position in a window, normally a disabled NumberField editor.
///
/// Clones refer to the same origin. Keep a separate handle per window. No
/// component or window is kept alive by the saved position.
#[derive(Clone, Default)]
pub struct NumberFieldTabOrigin(std::rc::Rc<TabMemory>);

#[derive(Default)]
struct TabMemory {
    position: std::cell::RefCell<Option<TabPosition>>,
    revision: std::cell::Cell<u64>,
}

struct TabPosition {
    item: i_slint_core::item_tree::ItemWeak,
    generation: i32,
    popups: u32,
}

struct TabClip {
    bounds: i_slint_core::lengths::LogicalRect,
    intersection: i_slint_core::lengths::LogicalRect,
    scrollable: bool,
}

impl TabClip {
    fn unclipped() -> i_slint_core::lengths::LogicalRect {
        i_slint_core::lengths::LogicalRect::from_size(
            (i_slint_core::Coord::MAX, i_slint_core::Coord::MAX).into(),
        )
    }

    fn admits(geometry: i_slint_core::lengths::LogicalRect, ancestors: &[Self]) -> bool {
        let item = geometry.to_box2d();
        let overlaps = |clip: i_slint_core::lengths::LogicalRect| {
            let clip = clip.to_box2d();
            // As in Slint's clip_overlaps, touching the edge is visible.
            !clip.is_empty()
                && clip.max.x >= item.min.x
                && clip.min.x <= item.max.x
                && clip.max.y >= item.min.y
                && clip.min.y <= item.max.y
        };
        let combined = ancestors
            .last()
            .map_or_else(Self::unclipped, |clip| clip.intersection);
        if overlaps(combined) {
            return true;
        }

        // Slint's item_tree.rs accepts a hidden item if a reachable Flickable
        // can reveal it. Clipping by other ancestors can still hide it.
        let mut hidden_by_intersection = false;
        for clip in ancestors.iter().rev() {
            let hidden_by_clip = !overlaps(clip.bounds);
            if hidden_by_clip || (!hidden_by_intersection && !overlaps(clip.intersection)) {
                if clip.scrollable {
                    return true;
                }
                if hidden_by_clip {
                    return false;
                }
                hidden_by_intersection = true;
            }
        }
        false
    }
}

impl NumberFieldTabOrigin {
    /// Forward the field's `remember-tab-origin` callback synchronously, before
    /// its disabled TextInput clears focus. Pass its current `focus-generation`.
    pub fn remember(&self, window: &slint::Window, generation: i32) {
        use i_slint_core::{items::TextInput, window::WindowInner};
        let inner = WindowInner::from_pub(window);
        let Some(editor) = inner.focus_item.borrow().upgrade() else {
            return;
        };
        if !inner.active_popups().is_empty()
            || !editor
                .downcast::<TextInput>()
                .is_some_and(|input| !input.as_pin_ref().enabled())
        {
            return;
        }
        self.clear();
        self.0.position.replace(Some(TabPosition {
            item: editor.downgrade(),
            generation,
            popups: inner.popups_generation(),
        }));
    }

    /// Call synchronously just before a custom Slint FocusScope calls
    /// `clear-focus()` on itself. Keep calling `clear` on accepted sibling focus.
    /// This saves the new scope, never the previously disabled editor.
    /// A host that wants Slint's window-boundary behavior can omit this call.
    pub fn remember_before_clear(&self, window: &slint::Window, generation: i32) {
        use i_slint_core::{items::FocusScope, window::WindowInner};
        let inner = WindowInner::from_pub(window);
        let Some(item) = inner.focus_item.borrow().upgrade() else {
            return;
        };
        if item.downcast::<FocusScope>().is_none() || !inner.active_popups().is_empty() {
            return;
        }
        self.clear();
        self.0.position.replace(Some(TabPosition {
            item: item.downgrade(),
            generation,
            popups: inner.popups_generation(),
        }));
    }

    /// Call on an unrelated host control's accepted focus before any redirect
    /// or clear. Do not call on mere window activation or rejected requests.
    pub fn clear(&self) {
        self.0.revision.set(self.0.revision.get().wrapping_add(1));
        self.0.position.take();
    }

    fn advance(
        &self,
        window: &slint::Window,
        generation: impl FnOnce() -> i32,
        reverse: bool,
    ) -> bool {
        use i_slint_core::{
            item_tree::{ItemRc, ParentItemTraversalMode},
            items::{BasicBorderRectangle, BorderRectangle, ComplexText, SimpleText},
            window::WindowInner,
        };
        use std::ops::ControlFlow;

        if self.0.position.borrow().is_none() {
            return false;
        }
        let inner = WindowInner::from_pub(window);
        // Like Slint's process_key_input, include conditional siblings changed
        // during pre-dispatch. Initialization can redirect or clear focus.
        let revision = self.0.revision.get();
        inner.ensure_tree_instantiated();
        if self.0.revision.get() != revision {
            return false;
        }
        let Some(saved) = self.0.position.take() else {
            return false;
        };
        let available = || {
            self.0.revision.get() == revision
                && inner.popups_generation() == saved.popups
                && inner.active_popups().is_empty()
                && inner.focus_item.borrow().upgrade().is_none()
        };
        if !available() {
            return false;
        }
        let Some(item) = saved.item.upgrade() else {
            return false;
        };
        let Some(tree) = inner.try_component() else {
            return false;
        };
        let root = ItemRc::new_root(tree);
        // A removed repeater can still have an external strong reference.
        if !root.is_root_item_of(item.item_tree())
            && root
                .visit_descendants(|child| {
                    if child == &item {
                        ControlFlow::Break(())
                    } else {
                        ControlFlow::Continue(())
                    }
                })
                .is_none()
        {
            return false;
        }
        if item.downcast::<i_slint_core::items::FocusScope>().is_some() {
            if !item.is_visible() || generation() != saved.generation || !available() {
                return false;
            }
            return Self::advance_from_scope(inner, &item, reverse, available);
        }
        let Some(body) = item.parent_item(ParentItemTraversalMode::StopAtPopups) else {
            return false;
        };
        if (body.downcast::<BasicBorderRectangle>().is_none()
            && body.downcast::<BorderRectangle>().is_none())
            || !body.is_visible()
        {
            return false;
        }

        // In the pinned tree the body precedes both tab entries. The help
        // Text (possibly inside a visibility clip) follows both steppers.
        // Neither item processes FocusOut. Never use the TextInput as a seed:
        // a second blur could change the selection or close an IME session.
        let boundary = if reverse {
            body
        } else {
            let Some(next) = body.next_sibling() else {
                return false;
            };
            let help = next.last_child().unwrap_or(next);
            if help.downcast::<SimpleText>().is_none() && help.downcast::<ComplexText>().is_none() {
                return false;
            }
            help
        };
        if generation() != saved.generation || !available() {
            return false;
        }
        // Slint 1.19.1 window.rs takes this cursor as its first operation,
        // before visiting any candidate. No FocusIn is sent to the cursor.
        // Keep this assignment adjacent to the synchronous native walk.
        inner.focus_item.replace(boundary.downgrade());
        if reverse {
            inner.focus_previous_item();
        } else {
            inner.focus_next_item();
        }
        inner.ensure_tree_instantiated();
        true
    }

    fn advance_from_scope(
        inner: &i_slint_core::window::WindowInner,
        scope: &i_slint_core::item_tree::ItemRc,
        reverse: bool,
        available: impl Fn() -> bool,
    ) -> bool {
        use i_slint_core::items::{FocusReason, FocusScope, TextInput};
        // Never put the cleared scope back into focus_item. Slint would send a
        // second FocusOut to the host. Its set_focus_item walks forward from
        // the supplied item, so forward Tab can start at the immediate neighbor.
        let mut cursor = if reverse {
            scope.previous_focus_item()
        } else {
            scope.next_focus_item()
        };
        if reverse {
            // For reverse traversal let Slint walk back from the first inert
            // neighbor. A directly adjacent tab stop must not be skipped.
            while &cursor != scope {
                let accepts = if let Some(stop) = cursor.downcast::<FocusScope>() {
                    stop.as_pin_ref().enabled() && stop.as_pin_ref().focus_on_tab_navigation()
                } else if let Some(input) = cursor.downcast::<TextInput>() {
                    input.as_pin_ref().enabled()
                } else if Self::is_inert_tab_cursor(&cursor) {
                    if !available() {
                        return false;
                    }
                    inner.focus_item.replace(cursor.downgrade());
                    inner.focus_previous_item();
                    inner.ensure_tree_instantiated();
                    return true;
                } else {
                    // A custom item may process focus. Do not synthesize blur.
                    return false;
                };
                if accepts && Self::adjacent_tab_stop_visible(&cursor) {
                    break;
                }
                cursor = cursor.previous_focus_item();
            }
        }
        if !available() {
            return false;
        }
        inner.set_focus_item(&cursor, true, FocusReason::TabNavigation);
        inner.ensure_tree_instantiated();
        true
    }

    fn adjacent_tab_stop_visible(item: &i_slint_core::item_tree::ItemRc) -> bool {
        use i_slint_core::{
            item_tree::ParentItemTraversalMode,
            items::Flickable,
            lengths::{ItemTransform, LogicalRect},
        };

        if item.is_visible() {
            return true;
        }
        // The native Tab visibility helper is crate-private. Apply its clip
        // rule only when an adjacent focusable would otherwise be skipped;
        // after an inert cursor we leave visibility to the native reverse walk.
        let mut ancestors = Vec::new();
        let mut parent = item.parent_item(ParentItemTraversalMode::StopAtPopups);
        let mut has_flickable = false;
        while let Some(ancestor) = parent {
            parent = ancestor.parent_item(ParentItemTraversalMode::StopAtPopups);
            let flickable = ancestor.downcast::<Flickable>().is_some();
            has_flickable |= flickable;
            ancestors.push((ancestor, flickable));
        }
        if !has_flickable {
            return false;
        }

        let transformations = item
            .window_adapter()
            .is_none_or(|adapter| adapter.renderer().supports_transformations());
        let mut transform = ItemTransform::identity();
        let mut clip = TabClip::unclipped();
        let mut clips = Vec::new();
        for (ancestor, flickable) in ancestors.iter().rev() {
            let geometry = ancestor.geometry();
            if ancestor.borrow().as_ref().clips_children() {
                let bounds: LogicalRect = transform.outer_transformed_rect(&geometry.cast()).cast();
                let scrollable = *flickable && TabClip::admits(bounds, &clips);
                clip = bounds.intersection(&clip).unwrap_or_default();
                clips.push(TabClip {
                    bounds,
                    intersection: clip,
                    scrollable,
                });
            }
            let origin = geometry.origin.to_vector().cast();
            let mut step = ItemTransform::translation(origin.x, origin.y);
            if transformations {
                if let Some(children) = ancestor.children_transform() {
                    step = children.then(&step);
                }
            }
            transform = step.then(&transform);
        }
        let geometry = transform
            .outer_transformed_rect(&item.geometry().cast())
            .cast();
        TabClip::admits(geometry, &clips)
    }

    // Slint consumes the cursor by sending FocusOut before walking backwards.
    // Only use built-ins whose focus_event ignores that message in 1.19.1.
    // In particular, Image can lower to either item in items/image.rs.
    fn is_inert_tab_cursor(item: &i_slint_core::item_tree::ItemRc) -> bool {
        use i_slint_core::items::{
            BasicBorderRectangle, BorderRectangle, BoxShadow, Clip, ClippedImage, ComplexText,
            Empty, Flickable, ImageItem, Layer, Opacity, Path, Rectangle, SimpleText, TouchArea,
            Transform,
        };
        item.downcast::<BasicBorderRectangle>().is_some()
            || item.downcast::<BorderRectangle>().is_some()
            || item.downcast::<SimpleText>().is_some()
            || item.downcast::<ComplexText>().is_some()
            || item.downcast::<TouchArea>().is_some()
            || item.downcast::<ImageItem>().is_some()
            || item.downcast::<ClippedImage>().is_some()
            || item.downcast::<Rectangle>().is_some()
            || item.downcast::<Empty>().is_some()
            || item.downcast::<Clip>().is_some()
            || item.downcast::<Opacity>().is_some()
            || item.downcast::<Layer>().is_some()
            || item.downcast::<Transform>().is_some()
            || item.downcast::<BoxShadow>().is_some()
            || item.downcast::<Path>().is_some()
            || item.downcast::<Flickable>().is_some()
    }
}

impl WindowInput {
    /// Resume sequential navigation after an implicit editor blur.
    ///
    /// Call after [`Self::observe`] and updating the Slint bindings. Supply a
    /// getter for the shared `focus-generation` in this window. Exclude shortcuts
    /// and inline overlays with `allowed = false`. Return
    /// [`EventResult::PreventDefault`] only when this returns true.
    pub fn resume_numberfield_tab(
        &self,
        window: &slint::Window,
        event: &WindowEvent,
        allowed: bool,
        origin: &NumberFieldTabOrigin,
        generation: impl FnOnce() -> i32,
    ) -> bool {
        let WindowEvent::KeyboardInput {
            event,
            is_synthetic,
            ..
        } = event
        else {
            return false;
        };
        if !self.admits_tab(
            &event.logical_key,
            event.state,
            *is_synthetic,
            event.repeat,
            allowed,
        ) {
            return false;
        }
        origin.advance(window, generation, self.modifiers.shift_key())
    }

    fn admits_tab(
        &self,
        key: &Key,
        state: ElementState,
        synthetic: bool,
        repeat: bool,
        allowed: bool,
    ) -> bool {
        allowed
            && self.state.active
            && !synthetic
            && !repeat
            && !self.retained.preediting
            && state == ElementState::Pressed
            && *key == Key::Named(NamedKey::Tab)
            && (self.modifiers - ModifiersState::SHIFT).is_empty()
    }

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

    /// Bind to NumberField's `pointer-restore-generation` alongside the modality.
    /// This changes when a stationary pointer returns after Linux keyboard focus.
    pub fn pointer_restore_generation(&self) -> i32 {
        self.pointer_restore_generation
    }

    /// An optional pre-dispatch adapter for an unfocused NumberField with
    /// retained paint. Call once per event, immediately after [`Self::observe`].
    ///
    /// Set `allowed` only for ordinary host input. Pass false for consumed
    /// shortcuts, inline overlays and other input owned by the application.
    /// Slint focus owners and active popups are checked here. Forward each
    /// result synchronously to `set-retained-focus-outline(visible)` in the
    /// same window. An unrelated accepted focus acquisition uses the separate
    /// `clear-retained-focus-paint()` signal.
    pub fn observe_retained_outline(
        &mut self,
        window: &slint::Window,
        event: &WindowEvent,
        allowed: bool,
    ) -> Option<bool> {
        use slint::private_unstable_api::re_exports::WindowInner;

        // Match the prepared observer at the same pinned Slint revision.
        // Read the owner only on candidate input edges, never on motion.
        let background = || {
            let inner = WindowInner::from_pub(window);
            allowed
                && self.state.active
                && inner.active_popups().is_empty()
                && inner.focus_item.borrow().upgrade().is_none()
        };
        match event {
            WindowEvent::MouseInput {
                state: ElementState::Pressed,
                button: MouseButton::Left,
                ..
            } => {
                return background().then_some(false);
            }
            WindowEvent::KeyboardInput {
                event,
                is_synthetic,
                ..
            } => {
                // Origin belongs to the whole press. React Aria checks the
                // current modifiers independently at both down and up.
                let origin = !is_synthetic && background();
                let valid = self.is_retained_key(&event.logical_key, *is_synthetic);
                return self.retained.key(
                    event.physical_key,
                    event.state == ElementState::Pressed,
                    event.repeat,
                    origin,
                    valid,
                );
            }
            _ => {}
        }
        None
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
        let generation = self.pointer_restore_generation;
        self.stepper_key_replayed = false;
        // Both optional adapters need the same composition state even when
        // only one of them is installed.
        match event {
            WindowEvent::Focused(false) | WindowEvent::Ime(Ime::Commit(_) | Ime::Disabled) => {
                self.retained.reset()
            }
            WindowEvent::Ime(Ime::Preedit(text, _)) => {
                self.retained.preediting = !text.is_empty();
                if self.retained.preediting {
                    self.retained.keys.clear();
                }
            }
            _ => {}
        }
        #[cfg(target_os = "linux")]
        if !self
            .cursor
            .observe(event, &mut self.pointer_restore_generation)
        {
            return None;
        }
        match event {
            WindowEvent::Focused(active) => {
                #[cfg(target_os = "linux")]
                if self.state.active != *active {
                    self.cursor.focus(*active);
                    if !active {
                        self.keys.deactivate();
                    }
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
        (previous != self.state || generation != self.pointer_restore_generation)
            .then_some(self.state)
    }

    fn is_retained_key(&self, key: &Key, synthetic: bool) -> bool {
        !synthetic
            && self.is_modality_key(key)
            && !matches!(
                key,
                Key::Unidentified(_)
                    | Key::Dead(_)
                    | Key::Named(
                        NamedKey::Alt | NamedKey::AltGraph | NamedKey::Fn | NamedKey::Hyper
                    )
            )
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
    use winit::{dpi::PhysicalPosition, event::DeviceId};

    slint::slint! {
        #[edition = "1.19"]
        export component ReverseScopeProbe inherits Window {
            width: 240px;
            height: 160px;
            in property <bool> picture;
            in property <bool> neighbor-enabled: true;
            in property <bool> neighbor-hidden;
            in property <bool> neighbor-in-view;
            in property <bool> hide-scroller;
            out property <bool> before-focused: before.has-focus;
            out property <bool> scrolled-focused: inside.has-focus;
            out property <bool> after-focused: after.has-focus;
            out property <int> blurs;
            callback remember();

            public function focus-origin() { origin.focus(); }
            public function clear-origin() { root.remember(); origin.clear-focus(); }

            before := FocusScope { x: 0px; y: 0px; width: 40px; height: 20px; }
            Rectangle {
                x: 0px; y: 25px; width: 80px; height: 4px;
                clip: root.hide-scroller;
                Flickable {
                    x: 0px; y: 5px; width: 80px; height: 30px; content-height: 100px;
                    inside := FocusScope {
                        x: 0px; y: root.neighbor-in-view ? 0px : 70px; width: 40px; height: 20px;
                        visible: !root.neighbor-hidden;
                        enabled: root.neighbor-enabled;
                    }
                }
            }
            if root.picture: Path {
                x: 90px; y: 30px; width: 20px; height: 20px;
                commands: "M 0 0 L 10 0 L 10 10 Z";
                fill: blue;
            }
            origin := FocusScope {
                x: 120px; y: 30px; width: 40px; height: 20px;
                focus-lost => { root.blurs += 1; }
            }
            after := FocusScope { x: 180px; y: 30px; width: 40px; height: 20px; }
        }
    }

    struct FocusProbePlatform;
    struct FocusProbeWindow(slint::Window);
    struct FocusProbeRenderer;

    impl i_slint_core::renderer::RendererSealed for FocusProbeRenderer {
        fn set_window_adapter(&self, _: &std::rc::Rc<dyn slint::platform::WindowAdapter>) {}
        fn window_adapter(&self) -> Option<std::rc::Rc<dyn slint::platform::WindowAdapter>> {
            None
        }
        fn supports_transformations(&self) -> bool {
            true
        }
    }

    impl slint::platform::WindowAdapter for FocusProbeWindow {
        fn window(&self) -> &slint::Window {
            &self.0
        }
        fn size(&self) -> slint::PhysicalSize {
            slint::PhysicalSize::new(240, 160)
        }
        fn renderer(&self) -> &dyn i_slint_core::renderer::Renderer {
            &FocusProbeRenderer
        }
    }

    impl slint::platform::Platform for FocusProbePlatform {
        fn create_window_adapter(
            &self,
        ) -> Result<std::rc::Rc<dyn slint::platform::WindowAdapter>, slint::PlatformError> {
            Ok(std::rc::Rc::new_cyclic(
                |weak: &std::rc::Weak<FocusProbeWindow>| {
                    FocusProbeWindow(slint::Window::new(weak.clone()))
                },
            ))
        }
    }

    #[test]
    fn reverse_saved_scope_matches_native_clipping() {
        verify_reverse_saved_scope(false);
    }

    #[test]
    fn reverse_saved_scope_passes_a_native_path() {
        verify_reverse_saved_scope(true);
    }

    fn verify_reverse_saved_scope(picture: bool) {
        use i_slint_core::{
            items::{FocusScope, Path},
            window::WindowInner,
        };
        use slint::ComponentHandle;

        slint::platform::set_platform(Box::new(FocusProbePlatform)).unwrap();
        let cases: &[_] = if picture {
            &[("inert path before origin", true, false, true, false, true)]
        } else {
            &[
                ("adjacent clipped stop", true, false, false, false, true),
                ("disabled adjacent stop", false, false, true, false, false),
                ("hidden adjacent stop", true, true, true, false, false),
                ("visible adjacent stop", true, false, true, false, true),
                ("clipped scroller", true, false, false, true, false),
            ]
        };
        for &(name, enabled, hidden, in_view, hide_scroller, scrolled) in cases {
            let app = ReverseScopeProbe::new().unwrap();
            app.set_picture(picture);
            app.set_neighbor_enabled(enabled);
            app.set_neighbor_hidden(hidden);
            app.set_neighbor_in_view(in_view);
            app.set_hide_scroller(hide_scroller);
            app.show().unwrap();
            let inner = WindowInner::from_pub(app.window());
            inner.ensure_tree_instantiated();
            let origin = NumberFieldTabOrigin::default();
            let saved = origin.clone();
            let weak = app.as_weak();
            app.on_remember(move || saved.remember_before_clear(weak.unwrap().window(), 0));

            app.invoke_focus_origin();
            let prior = inner
                .focus_item
                .borrow()
                .upgrade()
                .unwrap()
                .previous_focus_item();
            if picture {
                assert!(prior.downcast::<Path>().is_some(), "{name}");
            }
            if !in_view && !picture {
                assert!(
                    prior.downcast::<FocusScope>().is_some() && !prior.is_visible(),
                    "{name}"
                );
            }
            let observed = || {
                (
                    app.get_before_focused(),
                    app.get_scrolled_focused(),
                    app.get_after_focused(),
                )
            };
            inner.focus_previous_item();
            let expected = (!scrolled, scrolled, false);
            assert_eq!(observed(), expected, "native {name}");

            app.invoke_focus_origin();
            let before_blur = app.get_blurs();
            app.invoke_clear_origin();
            assert_eq!(app.get_blurs(), before_blur + 1, "{name}");
            assert!(origin.advance(app.window(), || 0, true), "saved {name}");
            assert_eq!(observed(), expected, "saved {name}");
            assert_eq!(app.get_blurs(), before_blur + 1, "duplicate blur {name}");
            assert!(!origin.advance(app.window(), || 0, true), "consumed {name}");

            app.invoke_focus_origin();
            app.invoke_clear_origin();
            assert!(origin.advance(app.window(), || 0, false), "forward {name}");
            assert_eq!(observed(), (false, false, true), "forward {name}");
            app.hide().unwrap();
        }
    }

    #[test]
    fn tab_origin_only_admits_fresh_unmodified_navigation() {
        let mut input = WindowInput::default();
        let tab = Key::Named(NamedKey::Tab);
        let down = ElementState::Pressed;
        let eligible = |input: &WindowInput| input.admits_tab(&tab, down, false, false, true);
        assert!(!eligible(&input));
        input.state.active = true;
        assert!(eligible(&input));
        for modifier in [
            ModifiersState::CONTROL,
            ModifiersState::ALT,
            ModifiersState::SUPER,
        ] {
            input.modifiers = modifier | ModifiersState::SHIFT;
            assert!(!eligible(&input));
        }
        input.modifiers = ModifiersState::SHIFT;
        assert!(eligible(&input));
        assert!(!input.admits_tab(&tab, down, true, false, true));
        assert!(!input.admits_tab(&tab, down, false, true, true));
        assert!(!input.admits_tab(&tab, down, false, false, false));
        assert!(!input.admits_tab(&tab, ElementState::Released, false, false, true));
        assert!(!input.admits_tab(&Key::Named(NamedKey::Enter), down, false, false, true));
        input.retained.preediting = true;
        assert!(!eligible(&input));
    }

    fn enter() -> WindowEvent {
        WindowEvent::CursorEntered {
            device_id: DeviceId::dummy(),
        }
    }

    fn point(x: f64) -> WindowEvent {
        WindowEvent::CursorMoved {
            device_id: DeviceId::dummy(),
            position: PhysicalPosition::new(x, 18.),
        }
    }

    fn return_to_client() -> RestoreCursor {
        let mut cursor = RestoreCursor::default();
        let mut generation = 0;
        cursor.focus(true);
        cursor.observe(&enter(), &mut generation);
        assert!(cursor.observe(&point(26.), &mut generation));
        cursor.focus(false);
        cursor.observe(
            &WindowEvent::CursorLeft {
                device_id: DeviceId::dummy(),
            },
            &mut generation,
        );
        cursor.focus(true);
        assert_eq!(generation, 0);
        cursor
    }

    #[test]
    fn only_a_confirmed_stationary_return_updates_the_current_outline() {
        for x11 in [false, true] {
            let mut cursor = return_to_client();
            let mut generation = i32::MAX;
            if x11 {
                assert!(!cursor.observe(&point(26.), &mut generation));
            }
            assert_eq!(generation, i32::MAX);
            cursor.observe(&enter(), &mut generation);
            assert!(cursor.observe(&point(26.), &mut generation));
            assert_eq!(generation, i32::MIN);
            assert!(cursor.observe(&point(26.), &mut generation));
            assert_eq!(generation, i32::MIN);
        }
    }

    #[test]
    fn hover_and_intervening_input_do_not_repaint_a_restored_editor() {
        for case in ["different", "late", "input", "outside"] {
            let mut cursor = return_to_client();
            let mut generation = 0;
            match case {
                "late" => {
                    cursor.activated =
                        Some(std::time::Instant::now() - std::time::Duration::from_secs(1))
                }
                "input" => {
                    cursor.observe(
                        &WindowEvent::MouseInput {
                            device_id: DeviceId::dummy(),
                            state: ElementState::Pressed,
                            button: winit::event::MouseButton::Left,
                        },
                        &mut generation,
                    );
                }
                "outside" => {
                    cursor.focus(false);
                    cursor.focus(true);
                    assert!(!cursor.observe(&point(26.), &mut generation));
                }
                _ => {}
            }
            cursor.observe(&enter(), &mut generation);
            assert!(cursor.observe(
                &point(if case == "different" { 27. } else { 26. }),
                &mut generation
            ));
            assert_eq!(generation, 0, "{case}");
        }
    }

    const SPACE: PhysicalKey = PhysicalKey::Code(KeyCode::Space);
    const ENTER: PhysicalKey = PhysicalKey::Code(KeyCode::Enter);
    const NUMPAD: PhysicalKey = PhysicalKey::Code(KeyCode::NumpadEnter);

    #[test]
    fn retained_outline_ignores_dismissal_releases_and_repeats_without_a_host_press() {
        let key = PhysicalKey::Code(KeyCode::Escape);
        let mut input = RetainedInput::default();
        assert_eq!(input.key(key, true, false, false, true), None);
        assert_eq!(input.key(key, true, true, true, true), None);
        assert_eq!(input.key(key, false, false, true, true), None);
        assert_eq!(input.key(key, true, false, true, true), Some(true));
        assert_eq!(input.key(key, true, true, true, true), Some(true));
        assert_eq!(input.key(key, false, false, true, true), Some(true));
        assert_eq!(input.key(key, false, false, true, true), None);
    }

    #[test]
    fn retained_keys_are_scoped_to_a_window_and_its_active_session() {
        let mut input = RetainedInput::default();
        let mut other = RetainedInput::default();
        assert_eq!(input.key(SPACE, true, false, true, true), Some(true));
        assert_eq!(input.key(ENTER, true, false, true, true), Some(true));
        assert_eq!(other.key(SPACE, false, false, true, true), None);
        assert_eq!(input.key(ENTER, false, false, false, true), None);
        assert_eq!(input.key(SPACE, false, false, true, true), Some(true));
        input.key(SPACE, true, false, true, true);
        input.reset();
        assert_eq!(input.key(SPACE, false, false, true, true), None);
        input.preediting = true;
        assert_eq!(input.key(ENTER, true, false, true, true), None);
    }

    #[test]
    fn modifier_release_order_is_independent_of_the_background_origin() {
        let left = PhysicalKey::Code(KeyCode::ArrowLeft);
        let key = Key::Named(NamedKey::ArrowLeft);
        for ctrl_up_first in [false, true] {
            let mut observer = WindowInput::default();
            observer.modifiers = ModifiersState::CONTROL;
            let valid = observer.is_retained_key(&key, false);
            assert_eq!(observer.retained.key(left, true, false, true, valid), None);
            if ctrl_up_first {
                observer.modifiers = ModifiersState::empty();
            }
            let valid = observer.is_retained_key(&key, false);
            assert_eq!(
                observer.retained.key(left, false, false, true, valid),
                ctrl_up_first.then_some(true)
            );
            assert!(observer.retained.keys.is_empty());
        }
    }

    #[test]
    fn retained_outline_distinguishes_arrow_keys_from_shortcuts_and_modifiers() {
        let mut observer = WindowInput::default();
        let left = Key::Named(NamedKey::ArrowLeft);
        assert!(observer.is_retained_key(&left, false));
        assert!(!observer.is_retained_key(&left, true));
        for key in [
            NamedKey::Control,
            NamedKey::Shift,
            NamedKey::Super,
            NamedKey::Alt,
            NamedKey::AltGraph,
        ] {
            assert!(!observer.is_retained_key(&Key::Named(key), false));
        }
        for modifier in [ModifiersState::CONTROL, ModifiersState::SUPER] {
            observer.modifiers = modifier;
            assert!(!observer.is_retained_key(&left, false));
        }
        observer.modifiers = ModifiersState::ALT;
        assert_eq!(
            observer.is_retained_key(&left, false),
            cfg!(target_os = "macos")
        );
        observer.modifiers = ModifiersState::SHIFT;
        assert!(observer.is_retained_key(&left, false));
    }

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
