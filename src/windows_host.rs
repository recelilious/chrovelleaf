// SPDX-License-Identifier: Apache-2.0
//! Opt-in runtime integration for one Windows window using Slint's winit backend.

use crate::{
    menus::WindowsMenuCapture,
    numeric_window_input::{NumberFieldTabOrigin, WindowInput, WinitWindowAccessor},
    preferences::read_windows_preferences,
};
pub use crate::{
    numeric_window_input::{winit, EventResult, WindowInputState},
    preferences::SystemPreferences,
};
use slint::{ComponentHandle, PlatformError, Weak, Window};
use std::{
    cell::{Cell, RefCell},
    io::{Error, ErrorKind},
    rc::Rc,
};
use winit::event::WindowEvent;

type FocusGeneration<C> = dyn Fn(&C) -> i32;
type InputAllowed<C> = dyn Fn(&C) -> bool;
type ApplyOutline<C> = dyn FnMut(&C, bool);

/// A NumberField Tab handoff bound to one Slint window.
///
/// Clones share the saved position without keeping the window alive.
pub struct WindowTabOrigin<C: ComponentHandle> {
    owner: Weak<C>,
    origin: NumberFieldTabOrigin,
    generation: Rc<FocusGeneration<C>>,
}

impl<C: ComponentHandle> Clone for WindowTabOrigin<C> {
    fn clone(&self) -> Self {
        Self {
            owner: self.owner.clone(),
            origin: self.origin.clone(),
            generation: self.generation.clone(),
        }
    }
}

impl<C: ComponentHandle> WindowTabOrigin<C> {
    /// Forward NumberField's `remember-tab-origin` callback synchronously.
    pub fn remember(&self) {
        if let Some(owner) = self.owner.upgrade() {
            self.origin
                .remember(owner.window(), (self.generation)(&owner));
        }
    }

    /// Preserve the current custom FocusScope as the starting point for Tab
    /// immediately before the host explicitly clears that scope's focus.
    pub fn remember_before_clear(&self) {
        if let Some(owner) = self.owner.upgrade() {
            self.origin
                .remember_before_clear(owner.window(), (self.generation)(&owner));
        }
    }

    /// Forget the origin when an unrelated host control accepts focus.
    pub fn clear(&self) {
        self.origin.clear();
    }
}

/// Single-window startup with menu capture, NumberField input and native preferences.
///
/// Construct and run on the Slint UI thread after selecting winit. For a
/// host-managed event loop or multiple windows, wire the lower-level APIs directly.
pub struct WindowsHost<'a, C: ComponentHandle> {
    component: &'a C,
    tab_origin: WindowTabOrigin<C>,
    input_allowed: Option<Box<InputAllowed<C>>>,
    apply_outline: Option<Box<ApplyOutline<C>>>,
}

impl<'a, C: ComponentHandle + 'static> WindowsHost<'a, C> {
    /// Prepare a host for `component`. Read the shared Slint `focus-generation`
    /// with `focus_generation` whenever NumberField remembers or uses its origin.
    pub fn new(component: &'a C, focus_generation: impl Fn(&C) -> i32 + 'static) -> Self {
        Self {
            component,
            tab_origin: WindowTabOrigin {
                owner: component.as_weak(),
                origin: NumberFieldTabOrigin::default(),
                generation: Rc::new(focus_generation),
            },
            input_allowed: None,
            apply_outline: None,
        }
    }

    /// Supply the same handoff to each NumberField in this window.
    pub fn tab_origin(&self) -> WindowTabOrigin<C> {
        self.tab_origin.clone()
    }

    /// Exclude input owned by an inline overlay from the NumberField handoff
    /// and retained outline. The application and Slint still receive that input.
    pub fn with_numberfield_input_allowed(
        mut self,
        allowed: impl Fn(&C) -> bool + 'static,
    ) -> Self {
        self.input_allowed = Some(Box::new(allowed));
        self
    }

    /// Forward retained outline changes to the host's NumberField binding.
    pub fn with_retained_outline(mut self, apply: impl FnMut(&C, bool) + 'static) -> Self {
        self.apply_outline = Some(Box::new(apply));
        self
    }

    /// Show the window and run the Slint event loop.
    ///
    /// `apply_input` receives the initial state and subsequent changes.
    /// `handle_event` is the application's winit filter. Pass your existing
    /// handler here, since Slint 1.19.1 has a single filter slot. It runs after
    /// applying the input snapshot and before the NumberField adapters. A
    /// `PreventDefault` return always suppresses dispatch to Slint.
    ///
    /// `apply_preferences` receives the initial snapshot on the first loop turn
    /// after capture installation, then each changed snapshot reported by Windows.
    /// Installation errors are returned and the host's hooks expire when the loop exits.
    pub fn run(
        mut self,
        mut apply_input: impl FnMut(&C, WindowInputState) + 'static,
        apply_preferences: impl Fn(&C, SystemPreferences) + 'static,
        mut handle_event: impl FnMut(&C, &Window, &WindowEvent) -> EventResult + 'static,
    ) -> Result<(), PlatformError> {
        let component = self.component;
        let owner = component.as_weak();
        let mut input = WindowInput::default();
        apply_input(component, input.state());

        let filter = Rc::new(RefCell::new(move |window: &Window, event: &WindowEvent| {
            let Some(app) = owner.upgrade() else {
                return EventResult::Propagate;
            };
            if observes_numeric_input(event) {
                if let Some(snapshot) = input.observe(window, event) {
                    apply_input(&app, snapshot);
                }
            }
            let result = handle_event(&app, window, event);
            if !matches!(
                event,
                WindowEvent::KeyboardInput { .. } | WindowEvent::MouseInput { .. }
            ) {
                return result;
            }

            let allowed = result == EventResult::Propagate
                && self
                    .input_allowed
                    .as_ref()
                    .is_none_or(|allowed| allowed(&app));
            if let Some(apply_outline) = &mut self.apply_outline {
                if let Some(visible) = input.observe_retained_outline(window, event, allowed) {
                    apply_outline(&app, visible);
                }
            }
            if input.resume_numberfield_tab(window, event, allowed, &self.tab_origin.origin, || {
                (self.tab_origin.generation)(&app)
            }) {
                return EventResult::PreventDefault;
            }
            result
        }));
        let active_filter = Rc::downgrade(&filter);
        component
            .window()
            .on_winit_window_event(move |window, event| {
                if let Some(filter) = active_filter.upgrade() {
                    return filter.borrow_mut()(window, event);
                }
                EventResult::Propagate
            });

        WindowsMenuCapture::run_with_install(component, move |app| {
            if !app.window().has_winit_window() {
                return Err(Error::new(
                    ErrorKind::InvalidInput,
                    "expected a winit window",
                ));
            }
            let owner = app.as_weak();
            let preferences = Rc::new(PreferenceDelivery::new(move |snapshot| {
                if let Some(app) = owner.upgrade() {
                    apply_preferences(&app, snapshot);
                }
            }));
            let notify = preferences.clone();
            let guard = WindowsMenuCapture::install_with_preference_hook(app, move || {
                notify.schedule_refresh();
            })?;
            preferences.publish(read_windows_preferences());
            Ok(guard)
        })
    }
}

fn observes_numeric_input(event: &WindowEvent) -> bool {
    matches!(
        event,
        WindowEvent::Focused(_)
            | WindowEvent::ModifiersChanged(_)
            | WindowEvent::CursorMoved { .. }
            | WindowEvent::MouseInput { .. }
            | WindowEvent::Touch(_)
            | WindowEvent::KeyboardInput { .. }
            | WindowEvent::Ime(_)
    )
}

struct PreferenceDelivery<F> {
    deliver: Rc<F>,
    previous: Cell<Option<SystemPreferences>>,
    pending: Cell<bool>,
}

impl<F: Fn(SystemPreferences) + 'static> PreferenceDelivery<F> {
    fn new(deliver: F) -> Self {
        Self {
            deliver: Rc::new(deliver),
            previous: Cell::new(None),
            pending: Cell::new(false),
        }
    }

    fn publish(self: Rc<Self>, current: SystemPreferences) {
        let deliver =
            (self.previous.replace(Some(current)) != Some(current)).then(|| self.deliver.clone());
        // A preference callback can run a nested event loop. Do not let an
        // in-progress callback keep its subscription alive after destruction.
        drop(self);
        if let Some(deliver) = deliver {
            deliver(current);
        }
    }

    fn schedule_refresh(self: &Rc<Self>) {
        if self.pending.replace(true) {
            return;
        }
        // Post one UI task for a burst of Win32 broadcasts. The application
        // never runs inside the subclass. Detaching drops the listener.
        let delivery = Rc::downgrade(self);
        if slint::spawn_local(async move {
            if let Some(delivery) = delivery.upgrade() {
                delivery.pending.set(false);
                delivery.publish(read_windows_preferences());
            }
        })
        .is_err()
        {
            self.pending.set(false);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use slint::{
        platform::{EventLoopProxy, Platform, WindowAdapter},
        EventLoopError,
    };
    use std::sync::{Arc, Mutex};
    use winit::event::Ime;

    #[test]
    fn numeric_observation_excludes_redraws_and_keeps_focus_and_ime() {
        assert!(!observes_numeric_input(&WindowEvent::RedrawRequested));
        assert!(!observes_numeric_input(&WindowEvent::CloseRequested));
        assert!(observes_numeric_input(&WindowEvent::Focused(false)));
        assert!(observes_numeric_input(&WindowEvent::Ime(Ime::Preedit(
            "working".into(),
            None
        ))));
        assert!(observes_numeric_input(&WindowEvent::Ime(Ime::Disabled)));
    }

    #[test]
    fn preference_delivery_reports_initial_and_changed_values_once() {
        let changes = RefCell::new(Vec::new());
        let observations = Rc::new(changes);
        let output = observations.clone();
        let preferences = Rc::new(PreferenceDelivery::new(move |value| {
            output.borrow_mut().push(value);
        }));
        let initial = SystemPreferences::default();
        let updated = SystemPreferences {
            reduced_motion: Some(true),
            ..initial
        };
        for value in [initial, initial, updated, updated, initial] {
            preferences.clone().publish(value);
        }
        assert_eq!(*observations.borrow(), [initial, updated, initial]);
    }

    type QueuedTask = Box<dyn FnOnce() + Send>;

    #[derive(Clone, Default)]
    struct UiQueue(Arc<Mutex<Vec<QueuedTask>>>);

    impl Platform for UiQueue {
        fn create_window_adapter(&self) -> Result<Rc<dyn WindowAdapter>, PlatformError> {
            Err(PlatformError::NoPlatform)
        }

        fn new_event_loop_proxy(&self) -> Option<Box<dyn EventLoopProxy>> {
            Some(Box::new(self.clone()))
        }
    }

    impl EventLoopProxy for UiQueue {
        fn quit_event_loop(&self) -> Result<(), EventLoopError> {
            Ok(())
        }

        fn invoke_from_event_loop(&self, task: QueuedTask) -> Result<(), EventLoopError> {
            self.0.lock().unwrap().push(task);
            Ok(())
        }
    }

    #[test]
    fn preference_refresh_coalesces_and_expires_with_registration() {
        let queue = UiQueue::default();
        let _context = i_slint_core::SlintContext::new(Box::new(queue.clone()));
        let ui_thread = std::thread::current().id();
        let count = Rc::new(Cell::new(0));
        let output = count.clone();
        let preferences = Rc::new(PreferenceDelivery::new(move |_| {
            assert_eq!(std::thread::current().id(), ui_thread);
            output.set(output.get() + 1);
        }));

        let run_one_queued_refresh = || {
            let mut tasks = std::mem::take(&mut *queue.0.lock().unwrap());
            assert_eq!(tasks.len(), 1);
            tasks.pop().unwrap()();
        };
        preferences.schedule_refresh();
        preferences.schedule_refresh();
        assert_eq!(count.get(), 0);
        run_one_queued_refresh();
        assert_eq!(count.get(), 1);

        preferences.schedule_refresh();
        drop(preferences);
        run_one_queued_refresh();
        assert_eq!(count.get(), 1);
    }
}
