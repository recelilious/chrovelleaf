// SPDX-License-Identifier: Apache-2.0

export const tabsPanelExtensions = {
  'i-slint-compiler': [
    ['typeregister.rs', '        ("accessible-read-only", Type::Bool),',
      '        ("accessible-read-only", Type::Bool),\n        ("accessible-compact-tab-panel", Type::Bool),']
  ],
  'i-slint-core': [
    ['accessibility.rs', '    ReadOnly,\n', '    ReadOnly,\n    CompactTabPanel,\n']
  ],
  'i-slint-backend-winit': [
    ['accesskit.rs', '                    i_slint_core::items::AccessibleRole::TabPanel => Role::TabPanel,',
      `                    i_slint_core::items::AccessibleRole::TabPanel => {
                        if item.accessible_string_property(AccessibleStringProperty::CompactTabPanel)
                            .is_some_and(|compact| compact == "true")
                        {
                            Role::Group
                        } else {
                            Role::TabPanel
                        }
                    },`]
  ]
};

export const tabsPanelWidgets = [
  ['ui/controls/tabs.slint', '    accessible-role: tab-panel;\n    accessible-label: accessible-name;',
    '    accessible-role: tab-panel;\n    accessible-compact-tab-panel: root.compact;\n    accessible-label: accessible-name;']
];
