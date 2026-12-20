// SPDX-License-Identifier: Apache-2.0

export const numberFieldFocusExtensions = {
  'i-slint-compiler': [
    ['builtin_elements.rs', '    item! { Rectangle: Empty {',
      `    item! { FocusOutsideObserver: Empty {
        out property <int> generation;
        in-out property <bool> retained-outline;
        callback observe();
        callback remember-tab-origin();
    } }

    element! {
        @constant_layout_info(1.)
        FocusOutsideObserver: FocusOutsideObserver
    }

    item! { Rectangle: Empty {`],
  ],
  'i-slint-core': [
    ['window.rs', '    focus_item_visibility_tracker: ChangeTracker,',
      `    focus_item_visibility_tracker: ChangeTracker,
    outside_focus_observers: RefCell<Vec<ItemWeak>>,
    numberfield_tab_origin: RefCell<ItemWeak>,`],
    ['window.rs', '            focus_item_visibility_tracker: Default::default(),',
      `            focus_item_visibility_tracker: Default::default(),
            outside_focus_observers: Default::default(),
            numberfield_tab_origin: Default::default(),`],
    ['window.rs', '        self.focus_item.replace(Default::default());\n        self.mouse_input_state.replace',
      '        self.focus_item.replace(Default::default());\n        self.numberfield_tab_origin.take();\n        self.mouse_input_state.replace'],
    ['window.rs', '        let pressed_event = matches!(event, MouseEvent::Pressed { .. });',
      `        if matches!(event, MouseEvent::Pressed { touch_finger_id: 0, .. }) {
            self.update_retained_numberfield_outlines(false);
        }
        let pressed_event = matches!(event, MouseEvent::Pressed { .. });`],
    ['window.rs', `        if let Some(updated_modifier) = self.context().modifiers().get().state_update(
            internal_key_event.event_type == KeyEventType::KeyPressed,
            &internal_key_event.key_event.text,
        ) {`,
      `        let modifier_update = self.context().modifiers().get().state_update(
            internal_key_event.event_type == KeyEventType::KeyPressed,
            &internal_key_event.key_event.text,
        );
        if let Some(updated_modifier) = modifier_update {`],
    ['window.rs', '        let mut item = self.focus_item.borrow().clone().upgrade();\n\n        // A hidden item',
      `        let modifiers = &internal_key_event.key_event.modifiers;
        if modifier_update.is_none()
            && matches!(internal_key_event.event_type, KeyEventType::KeyPressed | KeyEventType::KeyReleased)
            && !internal_key_event.key_event.text.is_empty()
            && !modifiers.control && !modifiers.meta && (cfg!(target_os = "macos") || !modifiers.alt)
        {
            self.update_retained_numberfield_outlines(true);
        }

        let mut item = self.focus_item.borrow().clone().upgrade();

        // A hidden item`],
    ['window.rs', '                    self.track_focus_item(item);',
      `                    // FocusScope reports acceptance before calling its focus handlers.
                    if item.downcast::<crate::items::FocusScope>().is_none()
                        && self.focus_item.borrow().upgrade().as_ref() == Some(item)
                    {
                        self.notify_outside_focus_observers(item);
                    }
                    self.track_focus_item(item);`],
    ['items/input_items.rs', `        _window_adapter: &Rc<dyn WindowAdapter>,
        _self_rc: &ItemRc,
    ) -> FocusEventResult {
        match event {
            FocusEvent::FocusIn(_) if !self.enabled() => return FocusEventResult::FocusIgnored,`,
      `        window_adapter: &Rc<dyn WindowAdapter>,
        self_rc: &ItemRc,
    ) -> FocusEventResult {
        match event {
            FocusEvent::FocusIn(_) if !self.enabled() => return FocusEventResult::FocusIgnored,`],
    ['items/input_items.rs', `                self.has_focus.set(true);
                Self::FIELD_OFFSETS.focus_changed_event().apply_pin(self).call(&(*reason,));`,
      `                self.has_focus.set(true);
                // Notify after the rejection checks and before host code can redirect or clear focus.
                if *reason != FocusReason::WindowActivation {
                    WindowInner::from_pub(window_adapter.window())
                        .notify_outside_focus_observers(self_rc);
                }
                Self::FIELD_OFFSETS.focus_changed_event().apply_pin(self).call(&(*reason,));`],
    ['window.rs', '            .map(next_focus_item)\n            .unwrap_or_else(|| {',
      '            .map(next_focus_item)\n            .or_else(|| self.take_numberfield_tab_start(next_focus_item))\n            .unwrap_or_else(|| {'],
    ['window.rs', `        let start_item = previous_focus_item(
            self.take_focus_item(&FocusEvent::FocusOut(FocusReason::TabNavigation)).unwrap_or_else(
                || {
                    ItemRc::new(
                        self.active_popups
                            .borrow()
                            .last()
                            .map_or_else(|| self.component(), |p| p.component.clone()),
                        0,
                    )
                },
            ),
        );`,
      `        let start_item = self
            .take_focus_item(&FocusEvent::FocusOut(FocusReason::TabNavigation))
            .map(previous_focus_item)
            .or_else(|| self.take_numberfield_tab_start(previous_focus_item))
            .unwrap_or_else(|| {
                previous_focus_item(ItemRc::new(
                    self.active_popups
                        .borrow()
                        .last()
                        .map_or_else(|| self.component(), |p| p.component.clone()),
                    0,
                ))
            });`],
    ['window.rs', '    fn track_focus_item(&self, item: &ItemRc) {',
      `    pub(crate) fn observe_focus_outside(&self, observer: ItemWeak) {
        self.outside_focus_observers.borrow_mut().push(observer);
    }

    pub(crate) fn notify_outside_focus_observers(&self, focused: &ItemRc) {
        self.numberfield_tab_origin.take();
        let mut observers = self.outside_focus_observers.borrow_mut();
        if observers.is_empty() {
            return;
        }
        let ancestors: Vec<_> = core::iter::successors(Some(focused.clone()), |item| {
            item.parent_item(ParentItemTraversalMode::StopAtPopups)
        })
        .collect();
        observers.retain(|weak| {
            let Some(item) = weak.upgrade() else { return false };
            let Some(parent) = item.parent_item(ParentItemTraversalMode::StopAtPopups) else {
                return false;
            };
            if !ancestors.contains(&parent)
                && let Some(observer) = item.downcast::<crate::items::FocusOutsideObserver>()
            {
                let observer = observer.as_pin_ref();
                observer.generation.set(observer.generation().wrapping_add(1));
            }
            true
        });
    }

    fn update_retained_numberfield_outlines(&self, visible: bool) {
        let mut observers = self.outside_focus_observers.borrow_mut();
        if observers.is_empty() || self.focus_item.borrow().upgrade().is_some()
            || !self.active_popups.borrow().is_empty()
        {
            return;
        }
        // A blank host receives input with no focus owner. Only the outline changes.
        observers.retain(|weak| {
            let Some(item) = weak.upgrade() else { return false };
            if let Some(observer) = item.downcast::<crate::items::FocusOutsideObserver>() {
                observer.as_pin_ref().retained_outline.set(visible);
            }
            true
        });
    }

    pub(crate) fn remember_numberfield_tab_origin(&self, origin: ItemRc) {
        let focused = self.focus_item.borrow().upgrade();
        if focused.is_some_and(|item| Self::inside_numberfield(item, &origin)) {
            self.numberfield_tab_origin.replace(origin.downgrade());
        }
    }

    fn inside_numberfield(item: ItemRc, origin: &ItemRc) -> bool {
        core::iter::successors(Some(item), |item| {
            item.parent_item(ParentItemTraversalMode::StopAtPopups)
        })
        .any(|item| &item == origin)
    }

    fn take_numberfield_tab_start(&self, step: fn(ItemRc) -> ItemRc) -> Option<ItemRc> {
        let origin = self.numberfield_tab_origin.take().upgrade()?;
        if !self.active_popups.borrow().is_empty() || !origin.is_visible_or_clipped_by_flickable() {
            return None;
        }
        // Skip the field's own tab entries on the initial advance.
        // Native traversal still applies visibility, eligibility, and wraparound.
        let mut candidate = step(origin.clone());
        while candidate != origin {
            if !Self::inside_numberfield(candidate.clone(), &origin) {
                return Some(candidate);
            }
            candidate = step(candidate);
        }
        None
    }

    fn track_focus_item(&self, item: &ItemRc) {`],
    ['items.rs', '/// The implementation of the `Rectangle` element\npub struct Rectangle {',
      `/// Observes accepted window focus and retained outline input for its parent.
pub struct FocusOutsideObserver {
    pub generation: Property<i32>,
    pub retained_outline: Property<bool>,
    pub observe: Callback<VoidArg>,
    pub remember_tab_origin: Callback<VoidArg>,
    registered: core::cell::Cell<bool>,
    pub cached_rendering_data: CachedRenderingData,
}

impl Item for FocusOutsideObserver {
    fn init(self: Pin<&Self>, self_rc: &ItemRc) {
        let weak = self_rc.downgrade();
        self.remember_tab_origin.set_handler(move |()| {
            let Some(item) = weak.upgrade() else { return };
            if let Some(parent) = item.parent_item(crate::item_tree::ParentItemTraversalMode::StopAtPopups)
                && let Some(adapter) = item.window_adapter()
            {
                crate::window::WindowInner::from_pub(adapter.window())
                    .remember_numberfield_tab_origin(parent);
            }
        });
        let weak = self_rc.downgrade();
        self.observe.set_handler(move |()| {
            let Some(item) = weak.upgrade() else { return };
            let Some(observer) = item.downcast::<Self>() else { return };
            let observer = observer.as_pin_ref();
            if !observer.registered.get() && let Some(adapter) = item.window_adapter() {
                crate::window::WindowInner::from_pub(adapter.window())
                    .observe_focus_outside(weak.clone());
                observer.registered.set(true);
            }
        });
    }

    fn deinit(self: Pin<&Self>, _: &Rc<dyn WindowAdapter>) {}

    fn layout_info(
        self: Pin<&Self>, _: Orientation, _: Coord, _: &Rc<dyn WindowAdapter>, _: &ItemRc,
    ) -> LayoutInfo {
        LayoutInfo::default()
    }

    fn input_event_filter_before_children(
        self: Pin<&Self>, _: &MouseEvent, _: &Rc<dyn WindowAdapter>, _: &ItemRc, _: &mut MouseCursorInner,
    ) -> InputEventFilterResult {
        InputEventFilterResult::ForwardAndIgnore
    }

    fn input_event(
        self: Pin<&Self>, _: &MouseEvent, _: &Rc<dyn WindowAdapter>, _: &ItemRc, _: &mut MouseCursorInner,
    ) -> InputEventResult {
        InputEventResult::EventIgnored
    }

    fn capture_key_event(
        self: Pin<&Self>, _: &InternalKeyEvent, _: &Rc<dyn WindowAdapter>, _: &ItemRc,
    ) -> KeyEventResult {
        KeyEventResult::EventIgnored
    }

    fn key_event(
        self: Pin<&Self>, _: &InternalKeyEvent, _: &Rc<dyn WindowAdapter>, _: &ItemRc,
    ) -> KeyEventResult {
        KeyEventResult::EventIgnored
    }

    fn focus_event(
        self: Pin<&Self>, _: &FocusEvent, _: &Rc<dyn WindowAdapter>, _: &ItemRc,
    ) -> FocusEventResult {
        FocusEventResult::FocusIgnored
    }

    fn render(self: Pin<&Self>, _: &mut ItemRendererRef, _: &ItemRc, _: LogicalSize) -> RenderingResult {
        RenderingResult::ContinueRenderingChildren
    }

    fn bounding_rect(
        self: Pin<&Self>, _: &Rc<dyn WindowAdapter>, _: &ItemRc, mut geometry: LogicalRect,
    ) -> LogicalRect {
        geometry.size = LogicalSize::zero();
        geometry
    }

    fn clips_children(self: Pin<&Self>) -> bool {
        false
    }
}

impl ItemConsts for FocusOutsideObserver {
    const cached_rendering_data_offset: const_field_offset::FieldOffset<Self, CachedRenderingData> =
        Self::FIELD_OFFSETS.cached_rendering_data().as_unpinned_projection();
}

declare_item_vtable! {
    fn slint_get_FocusOutsideObserverVTable() -> FocusOutsideObserverVTable for FocusOutsideObserver
}

#[repr(C)]
#[derive(FieldOffsets, Default, SlintElement)]
#[pin]
/// The implementation of the \`Rectangle\` element
pub struct Rectangle {`],
  ],
};

const field = 'ui/controls/number-field.slint';
export const numberFieldFocusWidgets = hasOutlineSetter => [
  [field, '            editor.clear-focus();',
    `            if editor.has-focus { outside-focus-observer.remember-tab-origin(); }
            editor.clear-focus();`],
  [field, '    private property <int> focus-paint-generation;',
    `    private property <int> focus-paint-generation;
    private property <int> outside-focus-paint-generation;`],
  [field, '    private property <bool> retained-keyboard-outline;\n', ''],
  hasOutlineSetter
    ? [field, '            root.retained-keyboard-outline = visible;',
      '            outside-focus-observer.retained-outline = visible;']
    : [field, '            root.retained-keyboard-outline = root.keyboard-outline;',
      '            outside-focus-observer.retained-outline = root.keyboard-outline;'],
  [field, 'root.has-retained-focus-paint && root.retained-keyboard-outline',
    'root.has-retained-focus-paint && outside-focus-observer.retained-outline'],
  [field, '        && root.focus-paint-generation == NumberFieldFocusPaint.generation;',
    `        && root.focus-paint-generation == NumberFieldFocusPaint.generation
        && root.outside-focus-paint-generation == outside-focus-observer.generation;`],
  [field, '            root.focus-paint-generation = NumberFieldFocusPaint.generation;',
    `            root.focus-paint-generation = NumberFieldFocusPaint.generation;
            outside-focus-observer.observe();
            root.outside-focus-paint-generation = outside-focus-observer.generation;`],
  [field, '    label-text := Text {',
    `    outside-focus-observer := FocusOutsideObserver {
        width: 0px;
        height: 0px;
        accessible-role: none;
    }

    label-text := Text {`],
];
