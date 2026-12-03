// SPDX-License-Identifier: Apache-2.0

export const menuExtensions = {
  accesskit_atspi_common: [
    ['src/node.rs', '        if state.is_focusable(&filter) {',
      `        if let Some(expanded) = state.data().is_expanded() {
            atspi_state.insert(State::Expandable);
            if expanded {
                atspi_state.insert(State::Expanded);
            }
        }
        if state.is_focusable(&filter) {`]
  ],
  'i-slint-compiler': [
    ['typeregister.rs', '        ("accessible-action-expand", noarg_callback_type()),',
      `        ("accessible-action-expand", noarg_callback_type()),
        ("accessible-action-collapse", noarg_callback_type()),
        ("accessible-menu-kind", Type::Int32),
        ("accessible-editable-combo-box", Type::Bool),
        ("accessible-popup-kind", Type::String),
        ("accessible-suggestion-scope", Type::Bool),
        ("accessible-active-option", Type::Bool),`]
  ],
  'i-slint-core': [
    ['item_tree.rs', '    pub(crate) fn is_visible_or_clipped_by_flickable(&self) -> bool {',
      '    pub fn is_visible_or_clipped_by_flickable(&self) -> bool {'],
    ['accessibility.rs', '    Indeterminate,\n}',
      '    Indeterminate,\n    MenuKind,\n    EditableComboBox,\n    PopupKind,\n    SuggestionScope,\n    ActiveOption,\n}'],
    ['accessibility.rs', '    Expand,\n    /// This is currently unused',
      '    Expand,\n    Collapse,\n    /// This is currently unused'],
    ['accessibility.rs', '        const SetSelectionOffsets = 1 << 6;',
      '        const SetSelectionOffsets = 1 << 6;\n        const Collapse = 1 << 7;']
  ],
  'i-slint-backend-winit': [
    ['accesskit.rs', '            Action::Expand => AccessibilityAction::Expand,',
      '            Action::Expand => AccessibilityAction::Expand,\n            Action::Collapse => AccessibilityAction::Collapse,'],
    ['accesskit.rs', '            | Role::NumberInput\n    )',
      '            | Role::NumberInput\n            | Role::EditableComboBox\n    )'],
    ['accesskit.rs', 'struct NodeCollection {',
      `fn combo_active_option(editor: &ItemRc) -> Option<ItemRc> {
    use i_slint_core::item_tree::ParentItemTraversalMode::StopAtPopups;

    fn suggestion_scope(item: &ItemRc) -> bool {
        item.accessible_string_property(AccessibleStringProperty::SuggestionScope)
            .is_some_and(|value| value == "true")
    }

    fn active_child(item: &ItemRc) -> Option<ItemRc> {
        let mut child = item.first_child();
        while let Some(current) = child {
            child = current.next_sibling();
            if suggestion_scope(&current) || !current.is_visible_or_clipped_by_flickable() {
                continue;
            }
            if current.accessible_string_property(AccessibleStringProperty::ActiveOption)
                .is_some_and(|value| value == "true")
            {
                return Some(current);
            }
            if let Some(descendant) = active_child(&current) {
                return Some(descendant);
            }
        }
        None
    }

    if !editor.accessible_string_property(AccessibleStringProperty::EditableComboBox)
        .is_some_and(|value| value == "true")
    {
        return None;
    }
    let mut parent = editor.parent_item(StopAtPopups);
    while let Some(item) = parent {
        if suggestion_scope(&item) {
            return active_child(&item);
        }
        parent = item.parent_item(StopAtPopups);
    }
    None
}

struct NodeCollection {`],
    ['accesskit.rs',
      `                                i_slint_core::accessibility::accessible_focus_delegate_position(
                                    &parent,
                                )
                            })
                            .and_then(|position| {
                                i_slint_core::accessibility::accessible_descendents(&parent)
                                    .nth(position)
                            })`,
      `                                combo_active_option(&parent).or_else(|| {
                                    i_slint_core::accessibility::accessible_focus_delegate_position(&parent)
                                        .and_then(|position| {
                                            i_slint_core::accessibility::accessible_descendents(&parent)
                                                .nth(position)
                                        })
                                })
                            })`],
    ['accesskit.rs', '        let mut node = Node::new(role);',
      `        let menu_kind = item.accessible_string_property(AccessibleStringProperty::MenuKind);
        let role = match (role, menu_kind.as_deref()) {
            (Role::ListBox, Some("1")) => Role::Menu,
            (Role::ListBoxOption, Some("2")) => Role::MenuItem,
            (Role::ListBoxOption, Some("3")) => Role::MenuItemRadio,
            (Role::ListBoxOption, Some("4")) => Role::MenuItemCheckBox,
            (role, _) if is_text_input_role(role)
                && item.accessible_string_property(AccessibleStringProperty::EditableComboBox)
                    .is_some_and(|value| value == "true") => Role::EditableComboBox,
            (role, _) => role,
        };
        let mut node = Node::new(role);
        if let Some(popup) = item.accessible_string_property(AccessibleStringProperty::PopupKind) {
            match popup.as_str() {
                "menu" => node.set_has_popup(accesskit::HasPopup::Menu),
                "listbox" => node.set_has_popup(accesskit::HasPopup::Listbox),
                _ => (),
            }
        }`],
    ['accesskit.rs', '                | Role::ComboBox\n                | Role::ListBoxOption',
      '                | Role::ComboBox\n                | Role::EditableComboBox\n                | Role::ListBoxOption'],
    ['accesskit.rs',
      `            node.set_selected(
                item.accessible_string_property(AccessibleStringProperty::ItemSelected)
                    .is_some_and(|x| x == "true"),
            );`,
      `            let selected = item.accessible_string_property(AccessibleStringProperty::ItemSelected)
                .is_some_and(|value| value == "true");
            if matches!(role, Role::MenuItemCheckBox | Role::MenuItemRadio) {
                node.set_toggled(if selected { Toggled::True } else { Toggled::False });
            } else {
                node.set_selected(selected);
            }`],
    ['accesskit.rs', '            node.add_action(accesskit::Action::Expand);\n        }',
      `            node.add_action(accesskit::Action::Expand);
        }
        if supported.contains(SupportedAccessibilityAction::Collapse) {
            node.add_action(accesskit::Action::Collapse);
        }`]
  ]
};

export const menuWidgets = [
  ['ui/menus/menu.slint', '    accessible-role: AccessibleRole.list;',
    '    accessible-role: AccessibleRole.list;\n    accessible-menu-kind: root.command-menu ? 1 : 0;'],
  ['ui/menus/items.slint', '    accessible-role: list-item;',
    `    accessible-role: list-item;
    accessible-menu-kind: root.command-role;
    accessible-active-option: root.virtual-active;
    accessible-popup-kind: root.branch ? "menu" : "";
    accessible-action-collapse => {
        if (root.branch && root.expanded && root.interactive && root.row-data.enabled) { root.dismiss-branch(); }
    }`],
  ['ui/menus/trigger.slint', 'export component ComboBox inherits Picker {',
    'export component ComboBox inherits Picker {\n    accessible-role: groupbox;\n    accessible-suggestion-scope: true;'],
  ['ui/menus/trigger.slint', 'export component Autocomplete inherits ComboBox {',
    'export component Autocomplete inherits ComboBox {\n    accessible-role: none;'],
  ['ui/menus/trigger.slint', '            accessible-role: AccessibleRole.text-input;',
    `            accessible-role: AccessibleRole.text-input;
            accessible-editable-combo-box: !root.inline;
            accessible-popup-kind: root.inline ? "" : "listbox";
            accessible-action-collapse => { if (root.enabled) { root.close-menu(true, true); } }`],
  ['ui/menus/trigger.slint', '            accessible-role: AccessibleRole.button;',
    `            accessible-role: AccessibleRole.button;
            accessible-popup-kind: root.option-trigger ? "listbox" : "menu";
            accessible-action-collapse => { if (root.enabled) { root.close-menu(true, true); } }`]
];
