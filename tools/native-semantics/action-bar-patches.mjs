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
      `    /// Whether this item opts into remaining accessible when a Flickable clips it.
    pub fn retain_accessibility_when_clipped(&self) -> bool {
        self.accessible_string_property(crate::accessibility::AccessibleStringProperty::ExposeWhenClipped)
            .is_some_and(|expose| expose == "true")
            && self.is_visible_or_clipped_by_flickable()
    }

    /// Returns true if this item is visible or only clipped away by a \`Flickable\`.`],
  ],
  'i-slint-backend-winit': [
    ['accesskit.rs',
      `        if !item.is_visible() || matches!(disclosure.as_deref(), Some("panel-closed" | "region-closed")) {
            node.set_hidden();
        }`,
      `        if matches!(disclosure.as_deref(), Some("panel-closed" | "region-closed")) {
            node.set_hidden();
        } else if !item.is_visible() {
            if item.retain_accessibility_when_clipped() {
                node.set_offscreen();
            } else {
                node.set_hidden();
            }
        }`],
    ['accesskit.rs',
      '            DeferredAccessKitAction::SetFocus(item) => {',
      `            DeferredAccessKitAction::SetFocus(item) => {
                // Windows Invoke may first focus the already focused control.
                // A pointer focus walk would skip its clipped focus scope.
                if cfg!(target_os = "windows") && !item.is_visible()
                    && item.retain_accessibility_when_clipped()
                {
                    let focused = WindowInner::from_pub(window).focus_item.borrow().upgrade();
                    if core::iter::successors(focused, |candidate| {
                        candidate.parent_item(ParentItemTraversalMode::StopAtPopups)
                    }).any(|candidate| &candidate == item) {
                        return;
                    }
                }`],
  ],
  accesskit: [
    ['src/lib.rs', '    IsSuggestion,\n}', '    IsSuggestion,\n    Offscreen,\n}'],
    ['src/lib.rs', '    (IsSuggestion, is_suggestion, set_is_suggestion, clear_is_suggestion)',
      `    (IsSuggestion, is_suggestion, set_is_suggestion, clear_is_suggestion),
    /// Whether this exposed node is outside the displayed viewport or fully clipped.
    (Offscreen, is_offscreen, set_offscreen, clear_offscreen)`],
  ],
  accesskit_windows: [
    ['src/node.rs', '    fn is_enabled(&self) -> bool {',
      `    fn offscreen(&self) -> Option<bool> {
        self.node.data().is_offscreen().then_some(true)
    }

    fn is_enabled(&self) -> bool {`],
    ['src/node.rs', '    (UIA_IsEnabledPropertyId, is_enabled),',
      '    (UIA_IsEnabledPropertyId, is_enabled),\n    (UIA_IsOffscreenPropertyId, offscreen),'],
  ],
  accesskit_atspi_common: [
    ['src/node.rs', '            atspi_state.insert(State::Visible | State::Showing);',
      `            atspi_state.insert(State::Visible);
            if !state.data().is_offscreen() {
                atspi_state.insert(State::Showing);
            }`],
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
    '    private property <bool> moving;',
    `    private property <bool> moving;
    // A reversed exit starts inside the viewport transition. Keep the same nodes until they re-enter.
    private property <bool> retain-clipped-actions: root.collection-hosted && root.presented
        && (!root.shown || (root.moving && root.from < 1));`],
  ['ui/controls/action-bar.slint',
    '            actions := ActionButtonGroup {',
    '            actions := ActionButtonGroup {\n                keep-clipped-accessibility: root.retain-clipped-actions;'],
  ['ui/controls/action-bar.slint',
    '            clear := CloseButton {',
    '            clear := CloseButton {\n                accessible-expose-when-clipped: root.retain-clipped-actions;'],
  ['ui/controls/action-bar.slint',
    `            count := Text {
                text: root.displayed-count-text;
                width: self.preferred-width;
                height: parent.height;`,
    `            count := Text {
                accessible-expose-when-clipped: root.retain-clipped-actions;
                text: root.displayed-count-text;
                width: self.preferred-width;
                height: self.preferred-height;
                y: (parent.height - self.height) / 2;`],
];
