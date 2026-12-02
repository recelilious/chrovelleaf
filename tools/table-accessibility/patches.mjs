// SPDX-License-Identifier: Apache-2.0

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
        ("accessible-sort-direction", Type::Int32),`],
  ],
  'i-slint-core': [
    ['accessibility.rs', '    ActiveOption,\n}',
      '    ActiveOption,\n    TableRole,\n    TreeLevel,\n    RowCount,\n    ColumnCount,\n    RowIndex,\n    ColumnIndex,\n    SortDirection,\n}'],
  ],
  'i-slint-backend-winit': [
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
  ],
  accesskit_windows: [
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
  ],
  accesskit_atspi_common: [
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
        accessible-column-index: root.semantics-column;`],
  ['ui/controls/table-parts.slint', '        accessible-label: root.column-data.accessible-label',
    `        accessible-table-role: root.semantics-role;
        accessible-row-index: root.semantics-row;
        accessible-column-index: root.semantics-column;
        accessible-sort-direction: root.sort-direction == TableSortDirection.ascending ? 1
            : root.sort-direction == TableSortDirection.descending ? 2 : 0;
        accessible-label: root.column-data.accessible-label`],
];
