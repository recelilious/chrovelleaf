// SPDX-License-Identifier: Apache-2.0

export const modalExtensions = {
  'i-slint-compiler': [
    ['typeregister.rs', '        ("accessible-checked", Type::Bool),',
      '        ("accessible-checked", Type::Bool),\n        ("accessible-modal", Type::Bool),\n        ("accessible-modal-role", Type::String),'],
  ],
  'i-slint-core': [
    ['accessibility.rs', '    ValueStep,\n', '    ValueStep,\n    Modal,\n    ModalRole,\n'],
  ],
  'i-slint-backend-winit': [
    ['accesskit.rs', 'use i_slint_core::item_tree::{ItemTreeRc, ItemTreeRef, ItemTreeWeak};',
      'use i_slint_core::item_tree::{ItemTreeRc, ItemTreeRef, ItemTreeWeak, ItemWeak, ParentItemTraversalMode};'],
    ['accesskit.rs', '                all_nodes: Default::default(),', `                all_nodes: Default::default(),
                published_modal: None,
                current_modal: Default::default(),
                modal_scope_tracker: Box::pin(PropertyTracker::new_with_dirty_handler(
                    AccessibilityPropertyDirtyHandler {
                        window_adapter_weak: window_adapter_weak.clone(),
                    },
                )),`],
    ['accesskit.rs', '        self.inner.update_if_active(|| TreeUpdate {\n            nodes: Vec::new(),', `        if self.nodes.modal_scope_changed(&self.window_adapter_weak) {
            self.reload_tree();
            return;
        }
        self.inner.update_if_active(|| TreeUpdate {
            nodes: Vec::new(),`],
    ['accesskit.rs', '    fn handle_request(&self, request: ActionRequest) -> Option<DeferredAccessKitAction> {\n', `    fn handle_request(&self, request: ActionRequest) -> Option<DeferredAccessKitAction> {
        // Providers can keep a handle across a tree update. Check the current Slint scope
        // before handling the target, even if the published tree has yet to be rebuilt.
        let window = self.window_adapter_weak.upgrade()?;
        let target = self.nodes.item_rc_for_node_id(request.target_node)?;
        let id = decode_sub_node_id(request.target_node).map_or(request.target_node, |(id, _)| id);
        if !self.nodes.all_nodes.iter().any(|node| node.id == id)
            || self.nodes.modal_scope(window.window(), false)
                .is_some_and(|scope| !belongs_to_modal(&target, &scope))
        {
            return None;
        }
`],
    ['accesskit.rs', '        if !self.global_property_tracker.is_dirty() && !self.nodes.focused_node_tracker.is_dirty() {',
      '        if !self.global_property_tracker.is_dirty() && !self.nodes.focused_node_tracker.is_dirty()\n            && !self.nodes.modal_scope_tracker.is_dirty()\n        {'],
    ['accesskit.rs', `        let window = window_adapter.window();

        self.inner.update_if_active(|| {`, `        let window = window_adapter.window();

        if self.nodes.modal_scope_changed(&self.window_adapter_weak) {
            self.inner.update_if_active(|| {
                self.nodes.build_new_tree(&self.window_adapter_weak, self.global_property_tracker.as_ref())
            });
            return;
        }
        self.inner.update_if_active(|| {`],
    ['accesskit.rs', '    root_node_id: NodeId,\n    focused_node_tracker:', `    root_node_id: NodeId,
    published_modal: Option<ItemWeak>,
    current_modal: std::cell::RefCell<Option<ItemWeak>>,
    modal_scope_tracker: ModalScopeTracker,
    focused_node_tracker:`],
    ['accesskit.rs', 'impl NodeCollection {\n    fn focus_node', `type ModalScopeTracker = Pin<Box<PropertyTracker<false, AccessibilityPropertyDirtyHandler>>>;

fn belongs_to_modal(item: &ItemRc, scope: &ItemRc) -> bool {
    std::iter::successors(Some(item.clone()), |item| {
        item.parent_item(ParentItemTraversalMode::FindAllParents)
    }).any(|item| &item == scope)
}

fn is_modal_scope(item: &ItemRc) -> bool {
    item.accessible_string_property(AccessibleStringProperty::Modal).is_some_and(|value| value == "true")
        && modal_role(item).is_some()
}

fn modal_role(item: &ItemRc) -> Option<Role> {
    match item.accessible_string_property(AccessibleStringProperty::ModalRole)?.as_str() {
        "dialog" => Some(Role::Dialog),
        "alertdialog" => Some(Role::AlertDialog),
        _ => None,
    }
}

impl NodeCollection {
    fn modal_scope(&self, window: &Window, force: bool) -> Option<ItemRc> {
        let find = || {
            let root = WindowInner::from_pub(window).try_component().map(ItemRc::new_root);
            let mut selected: Option<ItemWeak> = None;
            if let Some(root) = root {
                root.visit_descendants::<()>(|item| {
                    if is_modal_scope(item) && item.is_visible() {
                        // The active/modal bindings resolve nested surfaces. When more than one
                        // sibling is active, use the last scope in the window's item-tree order.
                        selected = Some(item.downgrade());
                    }
                    std::ops::ControlFlow::Continue(())
                });
            }
            *self.current_modal.borrow_mut() = selected;
        };
        if force {
            self.modal_scope_tracker.as_ref().evaluate(find);
        } else {
            let _ = self.modal_scope_tracker.as_ref().evaluate_if_dirty(find);
        }
        self.current_modal.borrow().as_ref().and_then(ItemWeak::upgrade)
    }

    fn modal_scope_changed(&self, window: &Weak<WinitWindowAdapter>) -> bool {
        let current = window.upgrade().and_then(|window| self.modal_scope(window.window(), false));
        current.as_ref().map(ItemRc::downgrade) != self.published_modal
    }

    fn focus_node`],
    ['accesskit.rs', `                    .or_else(|| window_inner.try_component().map(ItemRc::new_root))
                    .map(|focus_item| self.find_node_id_by_item_rc(focus_item))`, `                    .filter(|focus| self.published_modal.as_ref().and_then(ItemWeak::upgrade)
                        .is_none_or(|scope| belongs_to_modal(focus, &scope)))
                    .or_else(|| self.published_modal.as_ref().and_then(ItemWeak::upgrade))
                    .or_else(|| window_inner.try_component().map(ItemRc::new_root))
                    .map(|focus_item| self.find_node_id_by_item_rc(focus_item))`],
    ['accesskit.rs', `        let mut nodes = Vec::new();

        let root_id = property_tracker.evaluate_as_dependency_root(|| {
            self.build_node_for_item_recursively(`, `        let mut nodes = Vec::new();
        let modal = self.modal_scope(window, true);
        self.published_modal = modal.as_ref().map(ItemRc::downgrade);

        let root_id = property_tracker.evaluate_as_dependency_root(|| {
            if let Some(scope) = modal {
                let scale = ScaleFactor::new(window.scale_factor());
                let modal_id = self.build_node_for_item_recursively(
                    scope, &mut nodes, &popups, scale, Default::default(), &window_adapter,
                );
                let id = self.encode_item_node_id(&root_item);
                let children = vec![modal_id];
                let tracker = Box::pin(PropertyTracker::default());
                let node = tracker.as_ref().evaluate(|| {
                    let mut node = self.build_node_without_children(&root_item, scale, Default::default());
                    node.set_children(children.clone());
                    node
                });
                self.all_nodes.push(CachedNode { id, children, tracker });
                nodes.push((id, node));
                return id;
            }
            self.build_node_for_item_recursively(`],
    ['accesskit.rs', '        let mut node = Node::new(role);', `        let role = modal_role(item).unwrap_or(role);
        let mut node = Node::new(role);
        if is_modal_scope(item) {
            node.set_modal();
        }`],
    ['accesskit.rs', `        self.inner.update_if_active(|| TreeUpdate {
            nodes: Vec::new(),
            tree: None,
            tree_id: TreeId::ROOT,
            focus: self.nodes.focus_node(&self.window_adapter_weak),
        })`, `        self.inner.update_if_active(|| {
            // Focus can enter a newly materialized submenu before a structural
            // reload is queued. Publish its nodes in the same update as focus.
            let Some(focus) = self.nodes.focus_node(&self.window_adapter_weak) else {
                return self.nodes.build_new_tree(&self.window_adapter_weak, self.global_property_tracker.as_ref());
            };
            TreeUpdate { nodes: Vec::new(), tree: None, tree_id: TreeId::ROOT, focus }
        })`],
    ['accesskit.rs', `        self.inner.update_if_active(|| {
            self.global_property_tracker.as_ref().evaluate_as_dependency_root(|| {`, `        self.inner.update_if_active(|| {
            let Some(focus) = self.nodes.focus_node(&self.window_adapter_weak) else {
                return self.nodes.build_new_tree(&self.window_adapter_weak, self.global_property_tracker.as_ref());
            };
            self.global_property_tracker.as_ref().evaluate_as_dependency_root(|| {`],
    ['accesskit.rs', '                    focus: self.nodes.focus_node(&self.window_adapter_weak),',
      '                    focus,'],
    ['accesskit.rs', `    fn focus_node(&mut self, window_adapter_weak: &Weak<WinitWindowAdapter>) -> NodeId {
        window_adapter_weak`, `    fn focus_node(&self, window_adapter_weak: &Weak<WinitWindowAdapter>) -> Option<NodeId> {
        let target = window_adapter_weak`],
    ['accesskit.rs', `                    .map(|focus_item| self.find_node_id_by_item_rc(focus_item))
            })
            .unwrap_or(self.root_node_id)`, `            });
        let Some(target) = target else { return Some(self.root_node_id) };
        self.registered_item_node_id(&nearest_accessible_item(target))
            .filter(|id| self.all_nodes.iter().any(|node| node.id == *id))`],
    ['accesskit.rs', `    fn find_node_id_by_item_rc(&mut self, mut item: ItemRc) -> NodeId {
        item = nearest_accessible_item(item);

        self.encode_item_node_id(&item)
    }

`, ''],
    ['accesskit.rs', '            focus: self.focus_node(window_adapter_weak),',
      '            focus: self.focus_node(window_adapter_weak).unwrap_or(root_id),'],
  ],
};

export const modalWidgets = [
  ['ui/overlays/layer.slint', '    in property <bool> modal;',
    '    in property <bool> modal;\n    in property <bool> alert-dialog-role;'],
  ['ui/overlays/layer.slint', '            accessible-role: AccessibleRole.groupbox;',
    `            accessible-role: AccessibleRole.groupbox;
            accessible-modal-role: !root.modal ? "" : root.alert-dialog-role ? "alertdialog" : "dialog";
            accessible-modal: root.modal && root.open && root.active-layer;`],
  ['ui/overlays/dialogs.slint', 'export component AlertDialog inherits Dialog {',
    'export component AlertDialog inherits Dialog {\n    alert-dialog-role: true;'],
];
