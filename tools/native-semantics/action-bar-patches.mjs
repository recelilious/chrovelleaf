// SPDX-License-Identifier: Apache-2.0

export const actionBarExtensions = {
  'i-slint-compiler': [
    ['typeregister.rs',
      '        ("accessible-checked", Type::Bool),',
      '        ("accessible-checked", Type::Bool),\n        ("accessible-expose-when-clipped", Type::Bool),'],
  ],
  'i-slint-core': [
    ['accessibility.rs',
      '    ValueStep,\n',
      '    ValueStep,\n    ExposeWhenClipped,\n'],
    ['item_tree.rs',
      '    /// Returns true if this item is visible or only clipped away by a `Flickable`.',
      `    /// Whether an accessibility provider should expose this item.
    pub fn is_visible_to_accessibility(&self) -> bool {
        self.is_visible()
            || (self.accessible_string_property(crate::accessibility::AccessibleStringProperty::ExposeWhenClipped)
                .is_some_and(|expose| expose == "true")
                && self.is_visible_or_clipped_by_flickable())
    }

    /// Returns true if this item is visible or only clipped away by a \`Flickable\`.`],
  ],
  'i-slint-backend-winit': [
    ['accesskit.rs',
      '        if !item.is_visible() || matches!(disclosure.as_deref(), Some("panel-closed" | "region-closed")) {',
      '        if !item.is_visible_to_accessibility() || matches!(disclosure.as_deref(), Some("panel-closed" | "region-closed")) {'],
  ],
};

export const actionBarWidgets = [
  ['ui/controls/action-groups.slint',
    '    reduced-motion: bool,',
    '    reduced-motion: bool,\n    keep-clipped-accessibility: bool,'],
  ['ui/controls/action-groups.slint',
    '        visible: !root.is-radio;',
    '        visible: !root.is-radio;\n        accessible-expose-when-clipped: root.styling.keep-clipped-accessibility;'],
  ['ui/controls/action-groups.slint',
    '    in property <[ActionItem]> items;\n    in property <string> accessible-name;',
    '    in property <[ActionItem]> items;\n    in property <string> accessible-name;\n    in property <bool> keep-clipped-accessibility;'],
  ['ui/controls/action-groups.slint',
    '        reduced-motion: reduced-motion, static-color: static-color,',
    '        reduced-motion: reduced-motion,\n        keep-clipped-accessibility: keep-clipped-accessibility, static-color: static-color,'],
  ['ui/controls/action-groups.slint',
    '    accessible-role: groupbox;\n    accessible-label: accessible-name;',
    '    accessible-role: groupbox;\n    accessible-label: accessible-name;\n    accessible-expose-when-clipped: keep-clipped-accessibility;'],
  ['ui/controls/action-bar.slint',
    '            actions := ActionButtonGroup {',
    '            actions := ActionButtonGroup {\n                keep-clipped-accessibility: root.presented && !root.shown;'],
  ['ui/controls/action-bar.slint',
    '            clear := CloseButton {',
    '            clear := CloseButton {\n                accessible-expose-when-clipped: root.presented && !root.shown;'],
  ['ui/controls/action-bar.slint',
    '            count := Text {',
    '            count := Text {\n                accessible-expose-when-clipped: root.presented && !root.shown;'],
];
