// SPDX-License-Identifier: Apache-2.0

const synchronousRaise = String.raw`        for event in self.0 {
            match event {
                QueuedEvent::Simple { element, event_id } => {
                    unsafe { UiaRaiseAutomationEvent(&element, event_id) }.unwrap();
                }
                QueuedEvent::PropertyChanged {
                    element,
                    property_id,
                    old_value,
                    new_value,
                } => {
                    unsafe {
                        UiaRaiseAutomationPropertyChangedEvent(
                            &element,
                            property_id,
                            &old_value,
                            &new_value,
                        )
                    }
                    .unwrap();
                }
            }
        }
    }
}`;

const pacedRaise = String.raw`        let can_yield = i_slint_core::context::SlintContext::current().is_some();
        let bulk_toggle_update = can_yield && self.0.len() > IMMEDIATE_TOGGLE_LIMIT
            && self.0.iter().filter(|event| toggle_change(event).is_some())
                .take(IMMEDIATE_TOGGLE_LIMIT + 1).count() > IMMEDIATE_TOGGLE_LIMIT;
        for event in self.0 {
            if can_yield && let Some((key, old, new)) = toggle_change(&event)
                && PENDING_TOGGLES
                    .try_with(|queue| bulk_toggle_update || queue.borrow().has_work_for(key))
                    .unwrap_or(false)
            {
                let QueuedEvent::PropertyChanged { element, .. } = event else { unreachable!() };
                enqueue_toggle(key, PendingToggle { element, old, new });
            } else {
                raise_immediately(event);
            }
        }
    }
}

fn raise_immediately(event: QueuedEvent) {
    match event {
        QueuedEvent::Simple { element, event_id } => {
            unsafe { UiaRaiseAutomationEvent(&element, event_id) }.unwrap();
        }
        QueuedEvent::PropertyChanged { element, property_id, old_value, new_value } => {
            unsafe {
                UiaRaiseAutomationPropertyChangedEvent(
                    &element, property_id, &old_value, &new_value,
                )
            }.unwrap();
        }
    }
}

// Keep short updates synchronous. Release a bulk queue between bounded slices
// so the window thread can continue processing input, redraws and UIA requests.
const IMMEDIATE_TOGGLE_LIMIT: usize = 16;
const TOGGLE_YIELD_INTERVAL: std::time::Duration = std::time::Duration::from_millis(2);
const TOGGLE_SLICE_BUDGET: std::time::Duration = std::time::Duration::from_micros(500);

struct PendingToggle {
    element: IRawElementProviderSimple,
    old: i32,
    new: i32,
}

impl PendingToggle {
    fn raise_if_current(self) {
        if self.old == self.new {
            return;
        }
        use windows::core::Interface;

        // An old provider can outlive removal and reuse of its node ID.
        let Ok(provider) = self.element.cast_object::<PlatformNode>() else { return };
        let (Some(context), Some(id)) = (provider.context.upgrade(), provider.node_id)
            else { return };
        if !context.is_current_platform_node(id, provider.as_ref()) {
            return;
        }
        if current_toggle_state(&self.element) != Some(self.new) {
            return;
        }
        let result = unsafe {
            UiaRaiseAutomationPropertyChangedEvent(
                &self.element, UIA_ToggleToggleStatePropertyId, &self.old.into(), &self.new.into(),
            )
        };
        if let Err(error) = result {
            // The target can disappear during a reentrant native send.
            assert_eq!(error.code(), windows::core::HRESULT(UIA_E_ELEMENTNOTAVAILABLE as i32),
                "Deferred ToggleState event failed: {error}");
        }
    }
}

fn current_toggle_state(element: &IRawElementProviderSimple) -> Option<i32> {
    use windows::core::Interface;

    // ToggleState is a pattern property. AccessKit only implements simple
    // properties in IRawElementProviderSimple::GetPropertyValue.
    let pattern = unsafe { element.GetPatternProvider(UIA_TogglePatternId) }.ok()?;
    let provider = pattern.cast::<IToggleProvider>().ok()?;
    unsafe { provider.ToggleState() }.ok().map(|state| state.0)
}

#[derive(Default)]
struct ToggleQueue {
    order: std::collections::VecDeque<usize>,
    pending: HashMap<usize, PendingToggle>,
    in_flight: Option<usize>,
    scheduled: bool,
}

impl ToggleQueue {
    fn has_work_for(&self, key: usize) -> bool {
        self.in_flight == Some(key) || self.pending.contains_key(&key)
    }

    fn push(&mut self, key: usize, change: PendingToggle) {
        if let Some(pending) = self.pending.get_mut(&key) {
            pending.new = change.new;
        } else {
            self.order.push_back(key);
            self.pending.insert(key, change);
        }
    }

    fn take_next(&mut self) -> Option<PendingToggle> {
        let key = self.order.pop_front()?;
        self.in_flight = Some(key);
        self.pending.remove(&key)
    }
}

thread_local! {
    static PENDING_TOGGLES: std::cell::RefCell<ToggleQueue> = Default::default();
}

fn toggle_change(event: &QueuedEvent) -> Option<(usize, i32, i32)> {
    use windows::Win32::System::Variant::VT_I4;
    use windows::core::Interface;

    let QueuedEvent::PropertyChanged { element, property_id, old_value, new_value } = event else {
        return None;
    };
    if *property_id != UIA_ToggleToggleStatePropertyId
        || old_value.vt() != VT_I4 || new_value.vt() != VT_I4
    {
        return None;
    }

    // A pending or in-flight event owns this provider, so its address cannot
    // be reused while the queue contains its key.
    Some((element.as_raw() as usize, i32::try_from(old_value).ok()?, i32::try_from(new_value).ok()?))
}

fn enqueue_toggle(key: usize, change: PendingToggle) {
    let needs_timer = PENDING_TOGGLES.with(|queue| {
        let mut queue = queue.borrow_mut();
        queue.push(key, change);
        !std::mem::replace(&mut queue.scheduled, true)
    });
    if needs_timer {
        schedule_toggle_slice();
    }
}

fn schedule_toggle_slice() {
    // The consuming Slint event loop runs this callback on the window thread.
    i_slint_core::timers::Timer::single_shot(TOGGLE_YIELD_INTERVAL, drain_toggle_slice);
}

fn drain_toggle_slice() {
    let start = std::time::Instant::now();
    loop {
        let next = PENDING_TOGGLES.with(|queue| queue.borrow_mut().take_next());
        let Some(next) = next else { break };
        // Native UIA can reenter our window procedure. Carry only the next
        // provider out of the queue and release its borrow before invoking UIA.
        next.raise_if_current();
        PENDING_TOGGLES.with(|queue| queue.borrow_mut().in_flight = None);
        if start.elapsed() >= TOGGLE_SLICE_BUDGET {
            break;
        }
    }

    let has_pending = PENDING_TOGGLES.with(|queue| {
        let mut queue = queue.borrow_mut();
        queue.scheduled = !queue.pending.is_empty();
        queue.scheduled
    });
    if has_pending {
        schedule_toggle_slice();
    }
}`;

const toggleDrainTests = String.raw`

#[cfg(test)]
mod toggle_drain_tests {
    use super::*;
    use windows::Win32::System::Variant::VARIANT;

    #[windows::core::implement(IRawElementProviderSimple)]
    struct TestProvider;

    #[allow(non_snake_case)]
    impl IRawElementProviderSimple_Impl for TestProvider_Impl {
        fn ProviderOptions(&self) -> windows::core::Result<ProviderOptions> {
            Ok(ProviderOptions_ServerSideProvider)
        }

        fn GetPatternProvider(
            &self,
            _: UIA_PATTERN_ID,
        ) -> windows::core::Result<windows::core::IUnknown> {
            Err(unavailable())
        }

        fn GetPropertyValue(&self, _: UIA_PROPERTY_ID) -> windows::core::Result<VARIANT> {
            Ok(1i32.into())
        }

        fn HostRawElementProvider(&self) -> windows::core::Result<IRawElementProviderSimple> {
            Err(unavailable())
        }
    }

    fn unavailable() -> windows::core::Error {
        windows::core::Error::from_hresult(windows::core::HRESULT(UIA_E_ELEMENTNOTAVAILABLE as i32))
    }

    fn provider() -> IRawElementProviderSimple {
        windows::core::ComObject::new(TestProvider).into_interface()
    }

    #[test]
    fn deferred_toggle_keeps_first_old_and_latest_new_value_in_fifo_order() {
        let a = provider();
        let b = provider();
        let mut queue = ToggleQueue::default();
        queue.push(1, PendingToggle { element: a.clone(), old: 0, new: 1 });
        queue.push(2, PendingToggle { element: b, old: 1, new: 0 });
        queue.push(1, PendingToggle { element: a, old: 1, new: 0 });

        let first = queue.take_next().unwrap();
        assert_eq!((first.old, first.new), (0, 0));
        assert!(queue.has_work_for(1), "a reentrant change must remain queued");
        let second = queue.take_next().unwrap();
        assert_eq!((second.old, second.new), (1, 0));
        assert!(queue.take_next().is_none());
    }

    struct NoActions;
    impl ActionHandlerNoMut for NoActions {
        fn do_action(&self, _: accesskit::ActionRequest) {}
    }

    fn toggle_context(toggled: accesskit::Toggled) -> Arc<Context> {
        let root = NodeId(4);
        let mut node = Node::new(Role::CheckBox);
        node.set_toggled(toggled);
        let tree = Tree::new(
            TreeUpdate {
                nodes: vec![(root, node)],
                tree: Some(TreeInfo::new(root)),
                tree_id: TreeId::ROOT,
                focus: root,
            },
            false,
        );
        Context::new(WindowHandle(HWND::default()), tree, Arc::new(NoActions), false)
    }

    #[test]
    fn deferred_toggle_reads_actual_accesskit_pattern_state() {
        for (toggled, expected) in [
            (accesskit::Toggled::False, ToggleState_Off),
            (accesskit::Toggled::True, ToggleState_On),
            (accesskit::Toggled::Mixed, ToggleState_Indeterminate),
        ] {
            let context = toggle_context(toggled);
            let id = context.read_tree().state().root_id();
            let element = context.get_or_create_platform_node(id).into_interface();
            assert_eq!(current_toggle_state(&element), Some(expected.0));
        }
    }

    #[test]
    fn deferred_toggle_does_not_reuse_a_removed_provider() {
        let context = toggle_context(accesskit::Toggled::False);
        let id = context.read_tree().state().root_id();
        let original = context.get_or_create_platform_node(id);
        assert!(context.is_current_platform_node(id, original.as_ref()));
        context.remove_platform_node(id);
        assert!(!context.is_current_platform_node(id, original.as_ref()));
        let replacement = context.get_or_create_platform_node(id);
        assert!(!context.is_current_platform_node(id, original.as_ref()));
        assert!(context.is_current_platform_node(id, replacement.as_ref()));
    }

    #[test]
    fn deferred_toggle_only_accepts_integer_toggle_state_notifications() {
        let element = provider();
        let other = QueuedEvent::PropertyChanged {
            element: element.clone(), property_id: UIA_NamePropertyId,
            old_value: 0i32.into(), new_value: 1i32.into(),
        };
        let toggle = QueuedEvent::PropertyChanged {
            element, property_id: UIA_ToggleToggleStatePropertyId,
            old_value: 0i32.into(), new_value: 1i32.into(),
        };
        assert!(toggle_change(&other).is_none());
        assert_eq!(toggle_change(&toggle).map(|(_, old, new)| (old, new)), Some((0, 1)));
    }
}`;

export const windowsUiaPerformance = [
    ['Cargo.toml', '[dependencies.static_assertions]',
      '[dependencies.i-slint-core]\nversion = "=1.19.1"\n'
      + 'features = ["std"]\ndefault-features = false\n\n[dependencies.static_assertions]'],
    ['src/context.rs', '    pub(crate) fn remove_platform_node(&self, id: FullNodeId) {',
      '    pub(crate) fn is_current_platform_node(&self, id: FullNodeId, node: &PlatformNode) -> bool {\n'
      + '        self.platform_nodes.lock().unwrap().get(&id)\n'
      + '            .is_some_and(|current| std::ptr::eq(current.as_ref(), node))\n'
      + '    }\n\n    pub(crate) fn remove_platform_node(&self, id: FullNodeId) {'],
    ['src/adapter.rs', '    /// Raise all queued events synchronously.',
      '    /// Raise notifications on the window thread, yielding between bulk ToggleState updates.'],
    ['src/adapter.rs', synchronousRaise, pacedRaise + toggleDrainTests],
];
