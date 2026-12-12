// SPDX-License-Identifier: Apache-2.0

export const formValidationExtensions = {
  'i-slint-compiler': [
    ['typeregister.rs', '        ("accessible-placeholder-text", Type::String),',
      '        ("accessible-placeholder-text", Type::String),\n        ("accessible-form-part", Type::String),\n        ("accessible-form-required", Type::Bool),\n        ("accessible-form-invalid", Type::Bool),'],
  ],
  'i-slint-core': [
    ['accessibility.rs', '    ValueMinimum,', '    FormPart,\n    FormRequired,\n    FormInvalid,\n    ValueMinimum,'],
  ],
  'i-slint-backend-winit': [
    ['accesskit.rs', `        self.inner.update_if_active(|| TreeUpdate {
            nodes: Vec::new(),`,
      `        // Windows UIA snapshots the destination node when it raises the focus event.
        // Publish any dirty properties and the new focus in the same tree update.
        #[cfg(target_os = "windows")]
        if self.global_property_tracker.is_dirty() {
            self.rebuild_tree_of_dirty_nodes();
            return;
        }
        self.inner.update_if_active(|| TreeUpdate {
            nodes: Vec::new(),`],
    ['accesskit.rs', 'struct NodeCollection {',
      `fn form_part(item: &ItemRc) -> Option<i_slint_core::SharedString> {
    item.accessible_string_property(AccessibleStringProperty::FormPart)
}

fn form_help(editor: &ItemRc) -> Option<ItemRc> {
    let (field_part, help_part) = match form_part(editor).as_deref() {
        Some("editor") => (None, "help"),
        Some("clock-editor") => (Some("clock-field"), "clock-help"),
        _ => return None,
    };
    use i_slint_core::item_tree::ParentItemTraversalMode::StopAtPopups;
    let mut parent = editor.parent_item(StopAtPopups);
    while let Some(item) = parent {
        if field_part.is_some() && form_part(&item).as_deref() != field_part {
            parent = item.parent_item(StopAtPopups);
            continue;
        }
        // The compiler can wrap the help item for visibility. Its accessibility
        // node is still present in this field's descendants when hidden.
        let help = i_slint_core::accessibility::accessible_descendents(&item)
            .find(|child| form_part(child).as_deref() == Some(help_part));
        if help.is_some() || field_part.is_some() {
            return help;
        }
        parent = item.parent_item(StopAtPopups);
    }
    None
}

struct NodeCollection {`],
    ['accesskit.rs', '        let popup_children = popups',
      `        // The editor may be visited before its help sibling.
        if let Some(help) = form_help(&item) {
            self.encode_item_node_id(&help);
        }

        let popup_children = popups`],
    ['accesskit.rs', '        if item\n            .accessible_string_property(AccessibleStringProperty::Expandable)',
      `        if matches!(form_part(item).as_deref(), Some("editor" | "clock-editor")) {
            if item.accessible_string_property(AccessibleStringProperty::FormRequired)
                .is_some_and(|value| value == "true")
            {
                node.set_required();
            }
            if item.accessible_string_property(AccessibleStringProperty::FormInvalid)
                .is_some_and(|value| value == "true")
            {
                node.set_invalid(accesskit::Invalid::True);
            }
            if let Some(help) = form_help(item)
                && help.is_visible()
                && let Some(id) = self.registered_item_node_id(&help)
            {
                node.set_described_by(vec![id]);
            }
        }

        if item
            .accessible_string_property(AccessibleStringProperty::Expandable)`],
  ],
  accesskit_consumer: [
    ['src/node.rs', '    pub fn active_descendant(&self)',
      `    pub fn described_by(&self) -> impl Iterator<Item = NodeRef<'a>> + use<'a> {
        let state = self.tree_state;
        let id = self.id;
        self.data().described_by().iter()
            .filter_map(move |target| state.node_by_id(id.with_same_tree(*target)))
    }

    pub fn active_descendant(&self)`],
  ],
  accesskit_windows: [
    ['src/node.rs', '    fn is_required(&self) -> bool {',
      `    fn is_data_valid_for_form(&self) -> Option<bool> {
        let invalid = self.node.data().invalid().is_some();
        (self.node.is_text_input() || (self.node.role() == accesskit::Role::SpinButton && invalid))
            .then_some(!invalid)
    }

    fn is_required(&self) -> bool {`],
    ['src/node.rs', '    (UIA_IsRequiredForFormPropertyId, is_required),',
      '    (UIA_IsRequiredForFormPropertyId, is_required),\n    (UIA_IsDataValidForFormPropertyId, is_data_valid_for_form),'],
    ['src/node.rs', '                    UIA_ControllerForPropertyId => {',
      `                    UIA_DescribedByPropertyId => {
                        let providers: Vec<IUnknown> = node.described_by()
                            .filter(|target| filter(target) == FilterResult::Include)
                            .map(|target| context.get_or_create_platform_node(target.id()))
                            .map(|provider| provider.into_interface::<IRawElementProviderSimple>())
                            .filter_map(|provider| provider.cast::<IUnknown>().ok())
                            .collect();
                        result = providers.into();
                    }
                    UIA_ControllerForPropertyId => {`],
  ],
  accesskit_atspi_common: [
    ['src/node.rs', '        if state.is_required() {',
      `        if state.data().invalid().is_some() {
            atspi_state.insert(State::InvalidEntry);
        }
        if state.is_required() {`],
    ['src/node.rs', '                relations.insert(RelationType::LabelledBy, labels);\n            }',
      `                relations.insert(RelationType::LabelledBy, labels);
            }
            let descriptions: Vec<_> = node.described_by()
                .filter(|target| filter(target) == FilterResult::Include)
                .map(|target| target.id())
                .map(f)
                .collect();
            if !descriptions.is_empty() {
                relations.insert(RelationType::DescribedBy, descriptions);
            }`],
    ['src/node.rs', '                .map(f)\n                .collect();\n            if !labels.is_empty()',
      '                .map(&f)\n                .collect();\n            if !labels.is_empty()'],
  ],
};

export const clockFormValidationWidgets = [
  ['ui/dates/fields.slint', '    accessible-role: groupbox;',
    '    accessible-role: groupbox;\n    accessible-form-part: root.expose-field-help ? "clock-field" : "";'],
  ['ui/dates/fields.slint', '        accessible-label: root.field-help;',
    '        accessible-label: root.field-help;\n        accessible-form-part: "clock-help";'],
  ['ui/dates/segments.slint', '        accessible-description: root.help;',
    '        accessible-description: root.help;\n        accessible-form-part: root.clock-invalid ? "clock-editor" : "";\n        accessible-form-invalid: root.clock-invalid;'],
];

const field = 'ui/controls/text-fields.slint';
export const formValidationWidgets = [
  [field, `                        accessible-description: root.editor-status.is-empty ? root.help
                            : root.help.is-empty ? root.editor-status : root.editor-status + ". " + root.help;`,
    `                        accessible-description: root.help;
                        accessible-form-part: "editor";
                        accessible-form-required: root.required;
                        accessible-form-invalid: root.is-invalid;`],
  [field, '        wrap: word-wrap;\n        accessible-role: none;\n    }\n}',
    `        wrap: word-wrap;
        visible: !root.help.is-empty;
        accessible-role: AccessibleRole.text;
        accessible-label: root.help;
        accessible-form-part: "help";
    }
}`],
];
