// SPDX-License-Identifier: Apache-2.0

// AccessKit's Click action activates the item. These private IDs let platform selection
// providers send the requested selection explicitly and retain Click for row activation.
const select = -12901;
const deselect = -12902;
const selectionDispatch = indent => [
  `let custom_id = if selected { ${select} } else { ${deselect} };`,
  'let data = node.data().custom_actions().iter().any(|action| action.id == custom_id)',
  '    .then_some(ActionData::CustomAction(custom_id));',
].map(line => ' '.repeat(indent) + line).join('\n');

export const adapters = {
  'i-slint-compiler': [
    ['typeregister.rs', '        ("accessible-active-option", Type::Bool),',
      `        ("accessible-active-option", Type::Bool),
        ("accessible-table-role", Type::Int32),
        ("accessible-tree-level", Type::Int32),
        ("accessible-row-count", Type::Int32),
        ("accessible-column-count", Type::Int32),
        ("accessible-row-index", Type::Int32),
        ("accessible-column-index", Type::Int32),
        ("accessible-focusable-table-cell", Type::Bool),
        ("accessible-sort-direction", Type::Int32),
        ("accessible-action-select-row", noarg_callback_type()),
        ("accessible-action-deselect-row", noarg_callback_type()),`],
  ],
  'i-slint-core': [
    ['accessibility.rs', '    ActiveOption,\n}',
      '    ActiveOption,\n    TableRole,\n    TreeLevel,\n    RowCount,\n    ColumnCount,\n    RowIndex,\n    ColumnIndex,\n    FocusableTableCell,\n    SortDirection,\n}'],
    ['accessibility.rs', '    Collapse,\n    /// This is currently unused',
      '    Collapse,\n    SelectRow,\n    DeselectRow,\n    /// This is currently unused'],
    ['accessibility.rs', '        const Collapse = 1 << 7;',
      '        const Collapse = 1 << 7;\n        const SelectRow = 1 << 8;\n        const DeselectRow = 1 << 9;'],
  ],
  'i-slint-backend-winit': [
    ['accesskit.rs', '        if matches!(\n            role,\n            Role::Button',
      `        if item.accessible_string_property(AccessibleStringProperty::FocusableTableCell)
            .is_some_and(|value| value == "true")
            && !node.is_disabled()
        {
            node.add_action(Action::Focus);
        }

        if matches!(
            role,
            Role::Button`],
    ['accesskit.rs', '                WindowInner::from_pub(window).set_focus_item(item, true, FocusReason::PointerClick);',
      `                let cell = item.accessible_string_property(AccessibleStringProperty::TableRole)
                    .is_some_and(|role| matches!(role.as_str(), "2" | "3" | "4"));
                if cell && (!item.accessible_string_property(AccessibleStringProperty::FocusableTableCell)
                    .is_some_and(|value| value == "true")
                    || item.accessible_string_property(AccessibleStringProperty::Enabled)
                        .is_some_and(|value| value == "false"))
                {
                    return;
                }
                let reason = if cell { FocusReason::Programmatic } else { FocusReason::PointerClick };
                WindowInner::from_pub(window).set_focus_item(item, true, reason);`],
    ['accesskit.rs', '            Action::Click => AccessibilityAction::Default,',
      `            Action::Click => AccessibilityAction::Default,
            Action::CustomAction => match request.data {
                Some(accesskit::ActionData::CustomAction(${select})) => AccessibilityAction::SelectRow,
                Some(accesskit::ActionData::CustomAction(${deselect})) => AccessibilityAction::DeselectRow,
                _ => return None,
            },`],
    ['accesskit.rs', '        let mut node = Node::new(role);',
      `        let index = |property| {
            item.accessible_string_property(property)
                .and_then(|value| value.parse::<usize>().ok())
        };
        let role = if index(AccessibleStringProperty::TreeLevel).is_some() && role == Role::ListBoxOption {
            Role::TreeItem
        } else {
            match index(AccessibleStringProperty::TableRole) {
                Some(1) => Role::Row,
                Some(2) => Role::GridCell,
                Some(3) => Role::RowHeader,
                Some(4) => Role::ColumnHeader,
                _ => role,
            }
        };
        let mut node = Node::new(role);
        if role == Role::TreeItem
            && let Some(level) = index(AccessibleStringProperty::TreeLevel).and_then(|level| level.checked_sub(1))
        {
            node.set_level(level);
        }
        if let Some(count) = index(AccessibleStringProperty::RowCount) {
            node.set_row_count(count);
        }
        if let Some(count) = index(AccessibleStringProperty::ColumnCount) {
            node.set_column_count(count);
        }
        if let Some(row) = index(AccessibleStringProperty::RowIndex) {
            node.set_row_index(row);
        }
        if let Some(column) = index(AccessibleStringProperty::ColumnIndex) {
            node.set_column_index(column);
        }
        match index(AccessibleStringProperty::SortDirection) {
            Some(1) => node.set_sort_direction(accesskit::SortDirection::Ascending),
            Some(2) => node.set_sort_direction(accesskit::SortDirection::Descending),
            _ => {}
        }`],
    ['accesskit.rs', '        if let Some(position_in_set) = item',
      '        if role != Role::TreeItem && let Some(position_in_set) = item'],
    ['accesskit.rs', '        if let Some(size_of_set) = item',
      '        if role != Role::Tree && let Some(size_of_set) = item'],
    ['accesskit.rs', '        if supported.contains(SupportedAccessibilityAction::Expand) {',
      `        let has_expand_state = node.is_expanded().is_some();
        if supported.contains(SupportedAccessibilityAction::Expand)
            && (role != Role::TreeItem || has_expand_state)
        {`],
    ['accesskit.rs', '        if supported.contains(SupportedAccessibilityAction::Collapse) {',
      `        if supported.contains(SupportedAccessibilityAction::Collapse)
            && (role != Role::TreeItem || has_expand_state)
        {`],
    ['accesskit.rs', '        let supported = item.supported_accessibility_actions();',
      `        let supported = item.supported_accessibility_actions();
        if node.is_selected().is_some() {
            for (flag, id, description) in [
                (SupportedAccessibilityAction::SelectRow, ${select}, "Select row"),
                (SupportedAccessibilityAction::DeselectRow, ${deselect}, "Deselect row"),
            ] {
                if supported.contains(flag) {
                    node.push_custom_action(accesskit::CustomAction { id, description: description.into() });
                }
            }
        }`],
  ],
  accesskit_windows: [
    ['src/node.rs', '    IRangeValueProvider,\n    IScrollItemProvider,',
      '    IRangeValueProvider,\n    IGridProvider,\n    IGridItemProvider,\n    ITableProvider,\n    ITableItemProvider,\n    IScrollItemProvider,'],
    ['src/node.rs', '    fn is_selection_pattern_supported(&self) -> bool {',
      `    fn is_grid_pattern_supported(&self) -> bool {
        table_grid(self.node)
    }

    fn is_grid_item_pattern_supported(&self) -> bool {
        table_cell(self.node) && containing_grid(*self.node).is_some()
    }

    fn is_table_pattern_supported(&self) -> bool {
        supports_table(self.node)
    }

    fn is_table_item_pattern_supported(&self) -> bool {
        supports_table_item(*self.node)
    }

    fn grid_row_count(&self) -> i32 {
        self.node.data().row_count().and_then(|count| i32::try_from(count).ok()).unwrap_or(0)
    }

    fn grid_column_count(&self) -> i32 {
        self.node.data().column_count().and_then(|count| i32::try_from(count).ok()).unwrap_or(0)
    }

    fn grid_row(&self) -> i32 {
        self.node.data().row_index().and_then(|row| i32::try_from(row).ok()).unwrap_or(-1)
    }

    fn grid_column(&self) -> i32 {
        self.node.data().column_index().and_then(|col| i32::try_from(col).ok()).unwrap_or(-1)
    }

    fn is_selection_pattern_supported(&self) -> bool {`],
    ['src/node.rs', 'patterns! {\n    (UIA_TogglePatternId',
      `fn table_grid(node: &NodeRef<'_>) -> bool {
    node.role() == Role::Table && node.data().row_count().is_some() && node.data().column_count().is_some()
}

fn table_cell(node: &NodeRef<'_>) -> bool {
    matches!(node.role(), Role::GridCell | Role::RowHeader | Role::ColumnHeader)
        && node.data().row_index().is_some() && node.data().column_index().is_some()
}

fn containing_grid(node: NodeRef<'_>) -> Option<NodeRef<'_>> {
    let row = node.parent()?;
    let grid = row.parent()?;
    (row.role() == Role::Row && table_grid(&grid)).then_some(grid)
}

// The prepared ListView is the one-column Grid projection. TableView has its
// own header semantics and uses Role::Table.
fn supports_table(node: &NodeRef<'_>) -> bool {
    table_grid(node) && (node.role() == Role::Table ||
        (node.role() == Role::Grid && node.data().column_count() == Some(1)))
}

fn supports_table_item(node: NodeRef<'_>) -> bool {
    table_cell(&node) && containing_grid(node).is_some_and(|grid| {
        grid.role() == Role::Table || (node.role() == Role::GridCell && supports_table(&grid))
    })
}

// The two UIA access paths (pattern methods and properties) share the same
// realized providers. No IPC to the application or virtual row realization.
fn table_headers(node: NodeRef<'_>, context: &Arc<Context>, role: Role) -> Result<Vec<IUnknown>> {
    let grid = if supports_table(&node) {
        node
    } else if supports_table_item(node) {
        containing_grid(node).ok_or_else(element_not_available)?
    } else {
        return Err(element_not_available());
    };
    if grid.role() == Role::Grid { return Ok(Vec::new()); }
    let row_index = if role == Role::ColumnHeader { Some(0) } else { node.data().row_index() };
    let column_index = if role == Role::ColumnHeader { node.data().column_index() } else { None };
    let mut headers = Vec::new();
    for row in grid.children().filter(|row| row.role() == Role::Row) {
        if row_index.is_some() && row.data().row_index() != row_index { continue; }
        for header in row.children().filter(|h| h.role() == role && table_cell(h)) {
            if header.id() == node.id() { continue; }
            if column_index.is_some() && header.data().column_index() != column_index { continue; }
            headers.push(header);
        }
        if row_index.is_some() { break; }
    }
    headers.sort_unstable_by_key(|h| (h.data().row_index(), h.data().column_index()));
    headers.into_iter().map(|h| context.get_or_create_platform_node(h.id())
        .into_interface::<IRawElementProviderSimple>().cast::<IUnknown>()).collect()
}

patterns! {
    (UIA_GridPatternId, IGridProvider, IGridProvider_Impl, is_grid_pattern_supported, (
        (UIA_GridRowCountPropertyId, RowCount, grid_row_count, i32),
        (UIA_GridColumnCountPropertyId, ColumnCount, grid_column_count, i32)
    ), (
        fn GetItem(&self, row: i32, column: i32) -> Result<IRawElementProviderSimple> {
            self.resolve_with_context(|grid, context| {
                let (row, column) = (usize::try_from(row).map_err(|_| E_INVALIDARG)?, usize::try_from(column).map_err(|_| E_INVALIDARG)?);
                if row >= grid.data().row_count().unwrap_or(0) || column >= grid.data().column_count().unwrap_or(0) {
                    return Err(E_INVALIDARG.into());
                }
                let cell = grid.children()
                    .find(|candidate| candidate.role() == Role::Row && candidate.data().row_index() == Some(row))
                    .and_then(|row| row.children().find(|candidate| {
                        table_cell(candidate) && candidate.data().column_index() == Some(column)
                    }))
                    .ok_or_else(element_not_available)?;
                Ok(context.get_or_create_platform_node(cell.id()).into_interface())
            })
        }
    )),
    (UIA_GridItemPatternId, IGridItemProvider, IGridItemProvider_Impl, is_grid_item_pattern_supported, (
        (UIA_GridItemRowPropertyId, Row, grid_row, i32),
        (UIA_GridItemColumnPropertyId, Column, grid_column, i32)
    ), (
        fn RowSpan(&self) -> Result<i32> { Ok(1) },
        fn ColumnSpan(&self) -> Result<i32> { Ok(1) },
        fn ContainingGrid(&self) -> Result<IRawElementProviderSimple> {
            self.resolve_with_context(|cell, context| {
                let grid = containing_grid(cell).ok_or_else(element_not_available)?;
                Ok(context.get_or_create_platform_node(grid.id()).into_interface())
            })
        }
    )),
    (UIA_TablePatternId, ITableProvider, ITableProvider_Impl, is_table_pattern_supported, (), (
        fn GetRowHeaders(&self) -> Result<*mut SAFEARRAY> {
            self.resolve_with_context(|node, ctx| {
                if !supports_table(&node) { return Err(element_not_available()); }
                Ok(safe_array_from_com_slice(&table_headers(node, ctx, Role::RowHeader)?))
            })
        },
        fn GetColumnHeaders(&self) -> Result<*mut SAFEARRAY> {
            self.resolve_with_context(|node, ctx| {
                if !supports_table(&node) { return Err(element_not_available()); }
                Ok(safe_array_from_com_slice(&table_headers(node, ctx, Role::ColumnHeader)?))
            })
        },
        fn RowOrColumnMajor(&self) -> Result<RowOrColumnMajor> {
            self.resolve(|node| {
                if !supports_table(&node) { return Err(element_not_available()); }
                Ok(RowOrColumnMajor_RowMajor)
            })
        }
    )),
    (UIA_TableItemPatternId, ITableItemProvider, ITableItemProvider_Impl, is_table_item_pattern_supported, (), (
        fn GetRowHeaderItems(&self) -> Result<*mut SAFEARRAY> {
            self.resolve_with_context(|node, ctx| {
                if !supports_table_item(node) { return Err(element_not_available()); }
                Ok(safe_array_from_com_slice(&table_headers(node, ctx, Role::RowHeader)?))
            })
        },
        fn GetColumnHeaderItems(&self) -> Result<*mut SAFEARRAY> {
            self.resolve_with_context(|node, ctx| {
                if !supports_table_item(node) { return Err(element_not_available()); }
                Ok(safe_array_from_com_slice(&table_headers(node, ctx, Role::ColumnHeader)?))
            })
        }
    )),
    (UIA_TogglePatternId`],
    ['src/node.rs', '                    UIA_ControllerForPropertyId => {',
      `                    UIA_TableRowOrColumnMajorPropertyId if supports_table(&node) => {
                        result = RowOrColumnMajor_RowMajor.0.into();
                    }
                    UIA_TableRowHeadersPropertyId | UIA_TableColumnHeadersPropertyId
                        if supports_table(&node) => {
                        let role = if property_id == UIA_TableRowHeadersPropertyId { Role::RowHeader } else { Role::ColumnHeader };
                        result = table_headers(node, context, role)?.into();
                    }
                    UIA_TableItemRowHeaderItemsPropertyId | UIA_TableItemColumnHeaderItemsPropertyId
                        if supports_table_item(node) => {
                        let role = if property_id == UIA_TableItemRowHeaderItemsPropertyId { Role::RowHeader } else { Role::ColumnHeader };
                        result = table_headers(node, context, role)?.into();
                    }
                    UIA_ControllerForPropertyId => {`],
    ['src/node.rs', '        if let Some(level) = self.node.level() {',
      `        let exposed_level = if self.node.role() == Role::TreeItem {
            self.node.level().and_then(|level| level.checked_add(1))
        } else {
            self.node.level()
        };
        if let Some(level) = exposed_level {`],
    ['src/node.rs', '        if let Some(rowindextext) = self.node.row_index_text() {',
      `        let data = self.node.data();
        for (name, value) in [
            ("rowcount", data.row_count()),
            ("colcount", data.column_count()),
            ("rowindex", data.row_index().and_then(|i| i.checked_add(1))),
            ("colindex", data.column_index().and_then(|i| i.checked_add(1))),
        ] {
            if let Some(value) = value {
                properties.write_usize_property(name, value).unwrap();
            }
        }

        if let Some(rowindextext) = self.node.row_index_text() {`],
    ['src/node.rs', '            | Role::TreeItem => self.node.is_selected().is_some(),',
      '            | Role::TreeItem\n            | Role::Row => self.node.is_selected().is_some(),'],
    ['src/node.rs', `            if selected == wrapper.is_selected() {
                return Ok(None);
            }
            Ok(Some(ActionRequest {
                action: Action::Click,
                target_tree,
                target_node,
                data: None,
            }))`,
      `            if selected == wrapper.is_selected() {
                return Ok(None);
            }
${selectionDispatch(12)}
            Ok(Some(ActionRequest {
                action: if data.is_some() { Action::CustomAction } else { Action::Click },
                target_tree,
                target_node,
                data,
            }))`],
  ],
  accesskit_atspi_common: [
    ['src/node.rs', "impl NodeWrapper<'_> {",
      `fn selection_request(node: &NodeRef<'_>, target_node: NodeId, target_tree: TreeId, selected: bool) -> ActionRequest {
${selectionDispatch(4)}
    ActionRequest {
        action: if data.is_some() { Action::CustomAction } else { Action::Click },
        target_tree,
        target_node,
        data,
    }
}

impl NodeWrapper<'_> {`],
    ...[true, false].map(selected => ['src/node.rs', `                if let Some(${selected}) = child.is_selected() {
                    Ok(true)
                } else if child.is_selectable() && child.is_clickable(&filter) {
                    let (target_node, target_tree) =
                        tree.state().locate_node(child.id()).ok_or(Error::Defunct)?;
                    context.do_action(ActionRequest {
                        action: Action::Click,
                        target_tree,
                        target_node,
                        data: None,
                    });`,
      `                if let Some(${selected}) = child.is_selected() {
                    Ok(true)
                } else if child.is_selectable() && child.is_clickable(&filter) {
                    let (target_node, target_tree) =
                        tree.state().locate_node(child.id()).ok_or(Error::Defunct)?;
                    context.do_action(selection_request(&child, target_node, target_tree, ${selected}));`]),
    ['src/node.rs', `                .nth(selected_child_index)
            {
                if child.is_clickable(&filter) {
                    let (target_node, target_tree) =
                        tree.state().locate_node(child.id()).ok_or(Error::Defunct)?;
                    context.do_action(ActionRequest {
                        action: Action::Click,
                        target_tree,
                        target_node,
                        data: None,
                    });`,
      `                .nth(selected_child_index)
            {
                if child.is_clickable(&filter) {
                    let (target_node, target_tree) =
                        tree.state().locate_node(child.id()).ok_or(Error::Defunct)?;
                    context.do_action(selection_request(&child, target_node, target_tree, false));`],
    ['src/node.rs', '        if self.0.role() == Role::Heading {',
      `        let data = self.0.data();
        for (name, value) in [
            ("rowcount", data.row_count()),
            ("colcount", data.column_count()),
            ("rowindex", data.row_index().and_then(|i| i.checked_add(1))),
            ("colindex", data.column_index().and_then(|i| i.checked_add(1))),
        ] {
            if let Some(value) = value {
                attributes.insert(name, value.to_string());
            }
        }
        if let Some(direction) = self.0.sort_direction() {
            attributes.insert("sort", match direction {
                accesskit::SortDirection::Ascending => "ascending",
                accesskit::SortDirection::Descending => "descending",
                accesskit::SortDirection::Other => "other",
            }.into());
        }
        if matches!(self.0.role(), Role::Heading | Role::TreeItem) {`],
  ],
};

export const controls = [
  ['ui/controls/tree-view.slint', '    accessible-expandable: item.has-children;',
    `    accessible-tree-level: max(1, item.level);
    accessible-action-select-row => {
        if (root.enabled && root.selectable && !root.selected) { root.toggle-selection(); }
    }
    accessible-action-deselect-row => {
        if (root.enabled && root.selectable && root.selected) { root.toggle-selection(); }
    }
    accessible-action-collapse => {
        if (root.enabled && root.item.has-children && root.item.expanded) { root.toggle-expansion(); }
    }
    accessible-expandable: item.has-children;`],
  ['ui/controls/table-view.slint', '    accessible-role: table;',
    `    accessible-role: table;
    accessible-row-count: row-count + 1;
    accessible-column-count: column-count;`],
  ['ui/controls/table-view.slint', '            footer: self.row-index >= root.rows.length;',
    `            accessible-table-role: 1;
            accessible-row-index: self.row-index + 1;
            accessible-action-select-row => { self.set-native-selected(true); }
            accessible-action-deselect-row => { self.set-native-selected(false); }
            function set-native-selected(selected: bool) {
                if (self.enabled && !self.footer && self.selectable && self.selected != selected) {
                    root.focus-header = false;
                    root.focused-column = -1;
                    root.point-focus();
                    root.send(CollectionIntent.checkbox, self.row-index, self.row-data.key, "", {});
                }
            }
            footer: self.row-index >= root.rows.length;`],
  ['ui/controls/table-view.slint', '                row-header: column.row-header;',
    `                row-header: column.row-header;
                semantics-role: column.row-header ? 3 : 2;
                semantics-row: model-row + 1;
                semantics-column: column-index;`],
  ['ui/controls/table-view.slint', '    header := TableHeader {',
    `    header := TableHeader {
        accessible-role: groupbox;
        accessible-table-role: 1;
        accessible-row-index: 0;`],
  ['ui/controls/table-view.slint', '            column-data: root.columns[column-index];',
    `            column-data: root.columns[column-index];
            semantics-role: 4;
            semantics-row: 0;
            semantics-column: column-index;`],
  ['ui/controls/table-parts.slint', '    in property <bool> cell-semantics: true;',
    `    in property <bool> cell-semantics: true;
    in property <int> semantics-role;
    in property <int> semantics-row: -1;
    in property <int> semantics-column: -1;`],
  ['ui/controls/table-parts.slint', '        accessible-role: text;',
    `        accessible-role: text;
        accessible-table-role: root.semantics-role;
        accessible-row-index: root.semantics-row;
        accessible-column-index: root.semantics-column;
        accessible-focusable-table-cell: root.cell-focus-enabled;`],
  ['ui/controls/table-parts.slint', '        accessible-label: root.column-data.accessible-label',
    `        accessible-table-role: root.semantics-role;
        accessible-row-index: root.semantics-row;
        accessible-column-index: root.semantics-column;
        accessible-focusable-table-cell: root.cell-focus-enabled;
        accessible-sort-direction: root.sort-direction == TableSortDirection.ascending ? 1
            : root.sort-direction == TableSortDirection.descending ? 2 : 0;
        accessible-label: root.column-data.accessible-label`],
];
