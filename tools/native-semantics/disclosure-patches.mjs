// SPDX-License-Identifier: Apache-2.0

export const disclosureExtensions = {
  'i-slint-compiler': [
    ['typeregister.rs', '        ("accessible-action-expand", noarg_callback_type()),',
      '        ("accessible-action-expand", noarg_callback_type()),\n        ("accessible-disclosure-part", Type::String),']
  ],
  'i-slint-core': [
    ['accessibility.rs', '    PlaceholderText,\n    ReadOnly,',
      '    PlaceholderText,\n    DisclosurePart,\n    ReadOnly,']
  ],
  'i-slint-backend-winit': [
    ['accesskit.rs', 'struct NodeCollection {',
      `fn disclosure_part(item: &ItemRc) -> Option<i_slint_core::SharedString> {
    item.accessible_string_property(AccessibleStringProperty::DisclosurePart)
}

fn disclosure_scope(item: &ItemRc) -> Option<ItemRc> {
    use i_slint_core::item_tree::ParentItemTraversalMode::StopAtPopups;
    let mut parent = item.parent_item(StopAtPopups);
    while let Some(item) = parent {
        if disclosure_part(&item).as_deref() == Some("scope") {
            return Some(item);
        }
        parent = item.parent_item(StopAtPopups);
    }
    None
}

fn disclosure_pair(scope: &ItemRc) -> Option<(ItemRc, ItemRc)> {
    fn collect(item: &ItemRc, title: &mut Option<ItemRc>, panel: &mut Option<ItemRc>) -> bool {
        let mut child = item.first_child();
        while let Some(current) = child {
            child = current.next_sibling();
            match disclosure_part(&current).as_deref() {
                Some("scope") => (),
                Some("title") => {
                    if title.replace(current).is_some() { return false; }
                }
                Some("panel-open" | "panel-closed" | "region-open" | "region-closed") => {
                    if panel.replace(current).is_some() { return false; }
                }
                _ if !collect(&current, title, panel) => return false,
                _ => (),
            }
        }
        true
    }

    let (mut title, mut panel) = (None, None);
    if !collect(scope, &mut title, &mut panel) {
        return None;
    }
    Some((title?, panel?))
}

struct NodeCollection {`],
    ['accesskit.rs', '    fn alloc_component_id(&mut self) -> u32 {',
      `    fn registered_disclosure_id(&self, item: &ItemRc) -> Option<NodeId> {
        let component_ptr = ItemTreeRef::as_ptr(ItemTreeRc::borrow(item.item_tree()));
        let component_id = *self.component_ids.get(&component_ptr)? as u64;
        Some(NodeId(component_id << NODE_ID_INDEX_BITS | (item.index() as u64 & NODE_ID_INDEX_MASK)))
    }

    fn alloc_component_id(&mut self) -> u32 {`],
    ['accesskit.rs', '        let id = self.encode_item_node_id(&item);\n\n        let popup_children',
      `        let id = self.encode_item_node_id(&item);
        // Both members need IDs before either sibling emits a relationship.
        if disclosure_part(&item).as_deref() == Some("scope")
            && let Some((title, panel)) = disclosure_pair(&item)
        {
            self.encode_item_node_id(&title);
            self.encode_item_node_id(&panel);
        }

        let popup_children`],
    ['accesskit.rs', '        let mut node = Node::new(role);',
      `        let disclosure = disclosure_part(item);
        let role = if matches!(disclosure.as_deref(), Some("region-open" | "region-closed")) {
            Role::Region
        } else {
            role
        };
        let mut node = Node::new(role);`],
    ['accesskit.rs', '        if !item.is_visible() {\n            node.set_hidden();\n        }',
      `        if !item.is_visible() || matches!(disclosure.as_deref(), Some("panel-closed" | "region-closed")) {
            node.set_hidden();
        }
        if matches!(disclosure.as_deref(), Some("title" | "panel-open" | "region-open"))
            && let Some((title, panel)) = disclosure_scope(item).as_ref().and_then(disclosure_pair)
            && matches!(disclosure_part(&panel).as_deref(), Some("panel-open" | "region-open"))
            && panel.is_visible()
            && title.is_visible()
        {
            if *item == title && let Some(panel_id) = self.registered_disclosure_id(&panel) {
                node.set_controls(vec![panel_id]);
            } else if *item == panel && let Some(title_id) = self.registered_disclosure_id(&title) {
                node.set_labelled_by(vec![title_id]);
            }
        }`],
    ['accesskit.rs', '        if let Some(id) = item.accessible_string_property(AccessibleStringProperty::Id) {',
      `        if disclosure.as_deref() != Some("heading")
            && let Some(id) = item.accessible_string_property(AccessibleStringProperty::Id)
        {`]
  ],
  accesskit_windows: [
    ['src/node.rs', '                    UIA_ControllerForPropertyId => {',
      `                    UIA_LabeledByPropertyId => {
                        if let Some(label) = node.labelled_by().find(|label| filter(label) == FilterResult::Include)
                            && let Ok(provider) = context.get_or_create_platform_node(label.id())
                                .into_interface::<IRawElementProviderSimple>().cast::<IUnknown>()
                        {
                            result = provider.into();
                        }
                    }
                    UIA_ControllerForPropertyId => {`]
  ],
  accesskit_atspi_common: [
    ['src/node.rs', '                relations.insert(RelationType::ControllerFor, controls);\n            }',
      `                relations.insert(RelationType::ControllerFor, controls);
            }
            let labels: Vec<_> = node.labelled_by()
                .filter(|label| filter(label) == FilterResult::Include)
                .map(|label| label.id())
                .map(f)
                .collect();
            if !labels.is_empty() {
                relations.insert(RelationType::LabelledBy, labels);
            }`],
    ['src/node.rs', '                .map(f)\n                .collect();\n            if !controls.is_empty()',
      '                .map(&f)\n                .collect();\n            if !controls.is_empty()']
  ]
};

const file = 'ui/controls/disclosure.slint';
export const disclosureWidgets = [
  [file, 'export component Disclosure inherits VerticalLayout {',
    'export component Disclosure inherits VerticalLayout {\n    accessible-role: groupbox;\n    accessible-disclosure-part: "scope";'],
  [file, `    accessible-role: button;
    accessible-label: accessible-name;
    accessible-enabled: enabled;
    accessible-expandable: true;
    accessible-expanded: expanded;
    accessible-action-default => { press.activate-accessibly(); }
    accessible-action-expand => { if (!root.expanded) { press.activate-accessibly(); } }`,
  `    accessible-role: heading;
    accessible-label: accessible-name;
    accessible-heading-level: max(1, min(6, root.level));
    accessible-disclosure-part: "heading";`],
  [file, '    press := PressInteraction {', `    press := PressInteraction {
        accessible-role: button;
        accessible-label: root.accessible-label;
        accessible-description: root.accessible-description;
        accessible-id: root.accessible-id;
        accessible-enabled: root.enabled;
        accessible-expandable: true;
        accessible-expanded: root.expanded;
        accessible-action-default => { self.activate-accessibly(); }
        accessible-action-expand => { if (!root.expanded) { self.activate-accessibly(); } }
        accessible-action-collapse => { if (root.expanded) { self.activate-accessibly(); } }
        accessible-disclosure-part: "title";`],
  [file, `    if root.expanded && root.region: Rectangle {
        accessible-role: AccessibleRole.region;
        accessible-label: root.accessible-name;
    }
`, ''],
  [file, '        accessible-role: groupbox;\n        accessible-label: root.accessible-name;',
    `        accessible-role: groupbox;
        accessible-label: root.accessible-name;
        accessible-disclosure-part: root.region ? (root.expanded ? "region-open" : "region-closed")
            : (root.expanded ? "panel-open" : "panel-closed");`]
];
