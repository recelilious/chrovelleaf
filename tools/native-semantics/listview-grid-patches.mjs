// SPDX-License-Identifier: Apache-2.0

export const listViewGridExtensions = {
  'i-slint-compiler': [
    ['typeregister.rs', '        ("accessible-table-role", Type::Int32),',
      `        ("accessible-table-role", Type::Int32),
        ("accessible-grid-item-key", Type::String),
        ("accessible-list-view-grid", Type::Bool),
        ("accessible-list-view-checkbox-focus", Type::Bool),
        ("accessible-grid-multiselectable", Type::Bool),
        ("accessible-action-focus-grid", noarg_callback_type()),`],
  ],
  'i-slint-core': [
    ['accessibility.rs', '    SortDirection,\n}',
      '    SortDirection,\n    GridItemKey,\n    GridMultiselectable,\n    ListViewGrid,\n    ListViewCheckboxFocus,\n}'],
    ['accessibility.rs', '    DeselectRow,\n', '    DeselectRow,\n    FocusGrid,\n'],
    ['accessibility.rs', '        const DeselectRow = 1 << 9;',
      '        const DeselectRow = 1 << 9;\n        const FocusGrid = 1 << 10;'],
    ['accessibility.rs', '        if candidate.is_accessible() {',
      `        // A reusable ListViewItem only projects its cell inside a ListView.
        // Promote the wrapper's accessible descendants in standalone rows.
        let transparent_grid_cell = candidate.accessible_string_property(AccessibleStringProperty::TableRole)
            .is_some_and(|role| role == "6");
        if candidate.is_accessible() && !transparent_grid_cell {`],
  ],
  'i-slint-backend-winit': [
    ['accesskit.rs', '                text_state: Default::default(),',
      `                text_state: Default::default(),
                grid_item_ids: Default::default(),
                grid_item_targets: Default::default(),
                next_grid_item_id: 1,`],
    ['accesskit.rs', '                Some(4) => Role::ColumnHeader,',
      '                Some(4) => Role::ColumnHeader,\n                Some(5) => Role::Grid,'],
    ['accesskit.rs', '        let mut node = Node::new(role);',
      `        let mut node = Node::new(role);
        if role == Role::Grid
            && item.accessible_string_property(AccessibleStringProperty::ListViewGrid)
                .is_some_and(|value| value == "true")
        {
            node.set_list_view_grid();
        }
        if role == Role::Grid
            && item.accessible_string_property(AccessibleStringProperty::GridMultiselectable)
                .is_some_and(|value| value == "true")
        {
            node.set_multiselectable();
        }`],
    ['accesskit.rs', '        if supported.contains(SupportedAccessibilityAction::Default) {',
      `        if supported.contains(SupportedAccessibilityAction::FocusGrid)
            && !node.is_disabled()
            && (role != Role::Row || cfg!(any(target_os = "windows", target_os = "linux")))
        {
            node.add_action(Action::Focus);
        }
        if supported.contains(SupportedAccessibilityAction::Default) {`],
    ['accesskit.rs', `                return self
                    .nodes
                    .item_rc_for_node_id(request.target_node)
                    .map(DeferredAccessKitAction::SetFocus);`,
      `                let item = self.nodes.item_rc_for_node_id(request.target_node)?;
                if item.supported_accessibility_actions().contains(SupportedAccessibilityAction::FocusGrid) {
                    if item.accessible_string_property(AccessibleStringProperty::TableRole)
                        .is_some_and(|role| role == "1")
                        && (!cfg!(any(target_os = "windows", target_os = "linux"))
                            || item.accessible_string_property(AccessibleStringProperty::Enabled)
                                .is_some_and(|enabled| enabled == "false"))
                    {
                        return None;
                    }
                    return Some(DeferredAccessKitAction::InvokeAccessibleAction(item, AccessibilityAction::FocusGrid));
                }
                return Some(DeferredAccessKitAction::SetFocus(item));`],
    ['accesskit.rs', 'struct NodeCollection {',
      `// Reserve the top bit of a regular node ID. Text-run IDs can still encode
// regular parents, and physical slots cannot alias a retired collection item.
const GRID_ITEM_NODE_TAG: u64 = 1 << (NODE_ID_PARENT_BITS - 1);

#[derive(Clone, Eq, Hash, PartialEq)]
struct GridItemKey {
    grid: NodeId,
    key: SharedString,
}

struct NodeCollection {`],
    ['accesskit.rs', `                                            i_slint_core::accessibility::accessible_descendents(&parent)
                                                .nth(position)`,
      `                                            let row = i_slint_core::accessibility::accessible_descendents(&parent)
                                                .nth(position)?;
                                            Some(Self::list_view_focus_checkbox(&parent, &row).unwrap_or(row))`],
    ['accesskit.rs', 'impl NodeCollection {',
      `impl NodeCollection {
    fn list_view_focus_checkbox(grid: &ItemRc, row: &ItemRc) -> Option<ItemRc> {
        use i_slint_core::accessibility::accessible_descendents;
        use AccessibleStringProperty::{GridItemKey, ListViewCheckboxFocus, ListViewGrid, TableRole};

        if !grid.accessible_string_property(ListViewGrid).is_some_and(|value| value == "true")
            || !grid.accessible_string_property(ListViewCheckboxFocus).is_some_and(|value| value == "true")
            || !row.accessible_string_property(TableRole).is_some_and(|role| role == "1")
        {
            return None;
        }

        // Follow the delegate's named cell and selection checkbox. Row contents
        // can contain other controls, and the same row slot can serve new keys.
        let row_id = row.accessible_string_property(GridItemKey)?;
        let key = row_id.strip_prefix("row/").filter(|key| !key.is_empty())?;
        let cell = accessible_descendents(row).find(|item| {
            item.accessible_string_property(TableRole).is_some_and(|role| role == "2")
                && item.accessible_string_property(GridItemKey)
                    .is_some_and(|id| id.strip_prefix("cell/") == Some(key))
        })?;
        accessible_descendents(&cell).find(|item| {
            item.accessible_role() == i_slint_core::items::AccessibleRole::Checkbox
                && item.accessible_string_property(GridItemKey)
                    .is_some_and(|id| id.strip_prefix("checkbox/") == Some(key))
        })
    }

    fn grid_owner_and_key(item: &ItemRc) -> Option<(ItemRc, SharedString)> {
        let key = item.accessible_string_property(AccessibleStringProperty::GridItemKey)?;
        if key.is_empty() {
            return None;
        }
        let mut parent = item.parent_item(ParentItemTraversalMode::StopAtPopups);
        while let Some(item) = parent {
            if item.accessible_string_property(AccessibleStringProperty::TableRole)
                .is_some_and(|role| role == "5")
            {
                return Some((item, key));
            }
            parent = item.parent_item(ParentItemTraversalMode::StopAtPopups);
        }
        None
    }
`],
    ['accesskit.rs', '    all_nodes: Vec<CachedNode>,',
      `    all_nodes: Vec<CachedNode>,
    grid_item_ids: HashMap<GridItemKey, NodeId>,
    grid_item_targets: HashMap<NodeId, (GridItemKey, NodeId)>,
    next_grid_item_id: u64,`],
    ['accesskit.rs', '    fn item_rc_for_node_id(&self, id: NodeId) -> Option<ItemRc> {',
      `    fn item_rc_for_node_id(&self, id: NodeId) -> Option<ItemRc> {
        if id.0 & GRID_ITEM_NODE_TAG == 0 {
            return self.physical_item_for_node_id(id);
        }

        let (known, physical) = self.grid_item_targets.get(&id)?;
        let item = self.physical_item_for_node_id(*physical)?;
        let (grid, key) = Self::grid_owner_and_key(&item)?;
        (key == known.key && self.physical_item_for_node_id(known.grid)? == grid).then_some(item)
    }

    fn physical_item_for_node_id(&self, id: NodeId) -> Option<ItemRc> {`],
    ['accesskit.rs', '    fn registered_item_node_id(&self, item: &ItemRc) -> Option<NodeId> {',
      `    fn registered_item_node_id(&self, item: &ItemRc) -> Option<NodeId> {
        let physical = self.registered_physical_item_node_id(item)?;
        let Some((grid, key)) = Self::grid_owner_and_key(item) else { return Some(physical) };
        let key = GridItemKey { grid: self.registered_physical_item_node_id(&grid)?, key };
        let id = *self.grid_item_ids.get(&key)?;
        (self.grid_item_targets.get(&id)?.1 == physical).then_some(id)
    }

    fn registered_physical_item_node_id(&self, item: &ItemRc) -> Option<NodeId> {`],
    ['accesskit.rs', '    fn encode_item_node_id(&mut self, item: &ItemRc) -> NodeId {',
      `    fn encode_item_node_id(&mut self, item: &ItemRc) -> NodeId {
        let physical = self.encode_physical_item_node_id(item);
        let Some((grid, key)) = Self::grid_owner_and_key(item) else { return physical };
        let key = GridItemKey { grid: self.encode_physical_item_node_id(&grid), key };
        let id = *self.grid_item_ids.entry(key.clone()).or_insert_with(|| {
            assert!(self.next_grid_item_id < GRID_ITEM_NODE_TAG, "collection node IDs exhausted");
            let id = NodeId(GRID_ITEM_NODE_TAG | self.next_grid_item_id);
            self.next_grid_item_id += 1;
            id
        });
        self.grid_item_targets.insert(id, (key, physical));
        id
    }

    fn encode_physical_item_node_id(&mut self, item: &ItemRc) -> NodeId {`],
    ['accesskit.rs', '        NodeId((component_id as u64) << NODE_ID_INDEX_BITS | (index as u64 & NODE_ID_INDEX_MASK))',
      `        let id = (component_id as u64) << NODE_ID_INDEX_BITS | (index as u64 & NODE_ID_INDEX_MASK);
        assert!(id < GRID_ITEM_NODE_TAG, "physical node IDs exhausted");
        NodeId(id)`],
    ['accesskit.rs', '        self.all_nodes.clear();\n        let mut nodes',
      '        self.all_nodes.clear();\n        self.grid_item_targets.clear();\n        let mut nodes'],
    ['accesskit.rs', '        self.root_node_id = root_id;\n        self.forget_destroyed_components();',
      `        self.root_node_id = root_id;
        self.grid_item_ids.retain(|_, id| self.grid_item_targets.contains_key(id));
        self.forget_destroyed_components();`],
    ['accesskit.rs', '        let window = window_adapter.window();\n\n        if self.nodes.modal_scope_changed(&self.window_adapter_weak) {',
      `        let window = window_adapter.window();

        // A reused Slint slot may now represent a different model key, even if
        // its item count and item tree are unchanged. Rebuild the child IDs.
        if self.nodes.modal_scope_changed(&self.window_adapter_weak)
            || self.nodes.grid_item_targets.keys().any(|id| self.nodes.item_rc_for_node_id(*id).is_none())
        {`],
  ],
  accesskit: [
    ['src/lib.rs', '    Offscreen,\n}', '    Offscreen,\n    ListViewGrid,\n}'],
    ['src/lib.rs', '    (Offscreen, is_offscreen, set_offscreen, clear_offscreen)',
      `    (Offscreen, is_offscreen, set_offscreen, clear_offscreen),
    /// Whether the widget supplies ListView grid semantics.
    (ListViewGrid, is_list_view_grid, set_list_view_grid, clear_list_view_grid)`],
  ],
  accesskit_windows: [
    ['src/node.rs', '    node.role() == Role::Table && node.data().row_count().is_some()',
      '    matches!(node.role(), Role::Table | Role::Grid) && node.data().row_count().is_some()'],
  ],
};

export const listViewGridWidgets = checkboxFocus => [
  ['ui/controls/list-view.slint', '    accessible-id: grid-row ? "row/" + row-data.key : "";',
    `    accessible-id: grid-row ? "row/" + row-data.key : "";
    accessible-table-role: grid-row ? 1 : 0;
    accessible-row-index: grid-row ? row-index : -1;
    accessible-grid-item-key: self.accessible-id;`],
  ['ui/controls/list-view.slint', '    cell := Rectangle {',
    `    cell := Rectangle {
        accessible-role: groupbox;
        accessible-table-role: root.grid-row ? 2 : 6;
        accessible-row-index: root.grid-row ? root.row-index : -1;
        accessible-column-index: root.grid-row ? 0 : -1;
        accessible-id: root.grid-row ? "cell/" + root.row-data.key : "";
        accessible-grid-item-key: self.accessible-id;
        accessible-enabled: root.active-row;
        accessible-label: (root.show-checkbox && root.active-row ? @tr("Select {0}", root.row-data.label) + " " : "")
            + root.row-data.label + (root.row-data.description == "" ? "" : " " + root.row-data.description);`],
  ['ui/controls/list-view.slint', '            accessible-id: root.grid-row ? "checkbox/" + root.row-data.key : "";',
    `            accessible-id: root.grid-row ? "checkbox/" + root.row-data.key : "";
            accessible-grid-item-key: self.accessible-id;`],
  ['ui/controls/list-view.slint', '    accessible-role: list;\n    accessible-label: accessible-name;',
    `    accessible-role: table;
    accessible-table-role: 5;
    accessible-list-view-grid: true;${checkboxFocus ? '\n    accessible-list-view-checkbox-focus: checkbox-focus-visible;' : ''}
    accessible-row-count: count;
    accessible-column-count: 1;
    accessible-grid-multiselectable: selection-mode == CollectionSelectionMode.multiple;
    accessible-delegate-focus: focused ? provider-focus-index : -1;
    accessible-action-focus-grid => { if (enabled) { grab-focus(); } }
    accessible-label: accessible-name;`],
  ['ui/controls/list-view.slint', '    private property <bool> pointer-focusing;',
    `    private property <bool> pointer-focusing;
    private property <bool> provider-only-focus;
    private property <{ index: int, key: string }> provider-row: { index: -1, key: "" };
    private property <bool> provider-row-valid: is-current-focus-row(provider-row.index, provider-row.key)
        && provider-row.index >= first-realized && provider-row.index < first-realized + realized-count;
    private property <int> provider-focus-index: provider-only-focus
        ? (provider-row-valid ? provider-row.index : -1) : focused-index;

    pure function is-current-focus-row(index: int, key: string) -> bool {
        return enabled && index >= 0 && index < count && key != ""
            && collection.rows[index].key == key && !collection.rows[index].disabled;
    }

    function clear-provider-focus() {
        provider-only-focus = false;
        provider-row = { index: -1, key: "" };
    }

    function focus-provider-row(index: int, key: string) {
        if (handles-native-row-focus) {
            if (emit-input(CollectionIntent.enter-view, index, key, "", {})
                && focused-index == index && is-current-focus-row(index, key)) {
                ${checkboxFocus ? 'clear-checkbox-focus();\n                ' : ''}clear-provider-focus();
                keyboard-focus = true;
                pointer-focusing = true;
                keys.focus();
                pointer-focusing = false;
                scroll-to(index);
            }
        } else {
            provider-row = { index: index, key: key };
            if (provider-row-valid) {
                ${checkboxFocus ? 'clear-checkbox-focus();\n                ' : ''}if (focused && !provider-only-focus) { simple(CollectionIntent.leave-view); }
                provider-only-focus = true;
                keyboard-focus = true;
                pointer-focusing = true;
                keys.focus();
                pointer-focusing = false;
                scroll-to(index);
            }
        }
    }

    changed provider-row-valid => {
        if (!provider-row-valid) { provider-row = { index: -1, key: "" }; }
    }`],
  ['ui/controls/list-view.slint', checkboxFocus ? '    public function grab-focus() { clear-checkbox-focus(); keys.focus(); }'
    : '    public function grab-focus() { keys.focus(); }',
    `    public function grab-focus() {
        ${checkboxFocus ? 'clear-checkbox-focus();\n        ' : ''}if (provider-only-focus && keys.has-focus) {
            clear-provider-focus();
            keyboard-focus = true;
            simple(CollectionIntent.enter-view);
            scroll-to(focused-index);
        } else {
            keys.focus();
        }
    }`],
  ['ui/controls/list-view.slint', '    function pointer-focus-row() {',
    `    function pointer-focus-row() {
        clear-provider-focus();`],
  // Match the leave event in both the original and directional focus-lost handlers.
  ['ui/controls/list-view.slint', 'root.simple(CollectionIntent.leave-view);',
    `root.clear-provider-focus();
        root.simple(CollectionIntent.leave-view);`],
  ['ui/controls/list-view.slint', '        key-pressed(event) => {\n            let key = event.text;',
    `        key-pressed(event) => {
            // Direct-only focus keeps the ordinary Tab stop without dispatching row input.
            if (root.provider-only-focus) { return reject; }
            let key = event.text;`],
  ['ui/controls/list-view.slint', '        key-released(event) => {\n            if (event.text == Key.Return) {',
    `        key-released(event) => {
            if (root.provider-only-focus) { return reject; }
            if (event.text == Key.Return) {`],
  ['ui/controls/list-view.slint', '            grid-row: true;',
    `            grid-row: true;
            accessible-action-focus-grid => {
                if (root.enabled && !self.row-data.disabled) {
                    root.focus-provider-row(self.row-index, self.row-data.key);
                }
            }
            accessible-action-select-row => { self.set-native-selection(true); }
            accessible-action-deselect-row => { self.set-native-selection(false); }
            function set-native-selection(selected: bool) {
                if (root.enabled && self.selectable && !self.row-data.disabled && self.selected != selected) {
                    root.emit-input(CollectionIntent.checkbox, self.row-index, self.row-data.key, "", {});
                }
            }`],
  ['ui/controls/list-view.slint',
    `            focus-visible: root.keyboard-focus-visible${checkboxFocus ? ' && !root.checkbox-focus-visible' : ''} && root.focused-index == self.row-index;`,
    `            focus-visible: root.keyboard-focus-visible${checkboxFocus ? ' && !root.checkbox-focus-visible' : ''} && root.provider-focus-index == self.row-index;`],
  ['ui/controls/list-view.slint', '    if keyboard-focus-visible && focused-index < 0: Rectangle {',
    '    if keyboard-focus-visible && provider-focus-index < 0: Rectangle {'],
];
