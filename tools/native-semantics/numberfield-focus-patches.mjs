// SPDX-License-Identifier: Apache-2.0

export const numberFieldFocusExtensions = {
  'i-slint-compiler': [
    ['builtin_elements.rs', '    item! { Rectangle: Empty {',
      `    item! { FocusOutsideObserver: Empty {
        out property <int> generation;
        callback observe();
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
    outside_focus_observers: RefCell<Vec<ItemWeak>>,`],
    ['window.rs', '            focus_item_visibility_tracker: Default::default(),',
      `            focus_item_visibility_tracker: Default::default(),
            outside_focus_observers: Default::default(),`],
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
    ['window.rs', '    fn track_focus_item(&self, item: &ItemRc) {',
      `    pub(crate) fn observe_focus_outside(&self, observer: ItemWeak) {
        self.outside_focus_observers.borrow_mut().push(observer);
    }

    pub(crate) fn notify_outside_focus_observers(&self, focused: &ItemRc) {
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

    fn track_focus_item(&self, item: &ItemRc) {`],
    ['items.rs', '/// The implementation of the `Rectangle` element\npub struct Rectangle {',
      `/// Observes accepted window focus outside the parent item.
pub struct FocusOutsideObserver {
    pub generation: Property<i32>,
    pub observe: Callback<VoidArg>,
    registered: core::cell::Cell<bool>,
    pub cached_rendering_data: CachedRenderingData,
}

impl Item for FocusOutsideObserver {
    fn init(self: Pin<&Self>, self_rc: &ItemRc) {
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
export const numberFieldFocusWidgets = [
  [field, '    private property <int> focus-paint-generation;',
    `    private property <int> focus-paint-generation;
    private property <int> outside-focus-paint-generation;`],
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
