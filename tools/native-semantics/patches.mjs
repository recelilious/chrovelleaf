// SPDX-License-Identifier: Apache-2.0

import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {actionBarExtensions} from './action-bar-patches.mjs';
import {disclosureFocusExtensions} from './disclosure-focus-patches.mjs';
import {disclosureExtensions, disclosureWidgets} from './disclosure-patches.mjs';
import {formValidationExtensions, formValidationWidgets} from './form-validation-patches.mjs';
import {listViewAtspiTableExtensions} from './listview-atspi-table-patches.mjs';
import {listViewGridExtensions} from './listview-grid-patches.mjs';
import {menuExtensions, menuWidgets} from './menu-patches.mjs';
import {modalExtensions, modalWidgets} from './modal-patches.mjs';
import {numberFieldFocusExtensions} from './numberfield-focus-patches.mjs';
import {tabsPanelExtensions, tabsPanelWidgets} from './tabs-panel-patches.mjs';
import {textReplacementChanges} from './text-replacement-patches.mjs';
import {windowsSkiaPerformance} from './windows-skia-performance.mjs';
import {windowsUiaPerformance} from './windows-uia-performance.mjs';
import {windowsWinitPerformance} from './windows-winit-performance.mjs';
import {adapters as tableExtensions, controls as tableWidgets} from '../table-accessibility/patches.mjs';

const slintCommit = '5d235f5fbf237c74d18c1c6af4dd1821fe46acd0';
const accessKitCommit = 'f3026222559c7f5f46d8f25cb7404de68eb149f0';
const slint = (sha256, changes) => ({version: '1.19.1', commit: slintCommit, sha256, changes});

export function isAccessKitPackage(name) {
  return name === 'accesskit' || name.startsWith('accesskit_');
}

export function accessKitLicenses() {
  const pins = {
    'LICENSE-APACHE': '62c7a1e35f56406896d7aa7ca52d0cc0d272ac022b5d2796e7d6905db8a3636a',
    'LICENSE-MIT': '23f18e03dc49df91622fe2a76176497404e46ced8a715d9d2b67a7446571cca3',
    'LICENSE.chromium': '845022e0c1db1abb41a6ba4cd3c4b674ec290f3359d9d3c78ae558d4c0ed9308',
  };
  return Object.entries(pins).map(([file, sha256]) => {
    const bytes = Buffer.from(readFileSync(new URL('licenses/' + file, import.meta.url), 'latin1')
      .replaceAll('\r\n', '\n'), 'latin1');
    assert.equal(createHash('sha256').update(bytes).digest('hex'), sha256, 'AccessKit license digest differs for ' + file);
    return {file, bytes, upstream: 'https://github.com/AccessKit/accesskit/blob/' + accessKitCommit + '/' + file};
  });
}

export const upstream = {
  'i-slint-common': slint('676891b286d16a92564780d48b8890f2eca3a49f02b5ecdaa0201e84cb9c10b0', [
    ['enums.rs', '                Search,\n            }\n\n            /// This enum represents the different values of the `accessible-live-region` property.',
      '                Search,\n                /// A non-interactive visual separator.\n                Separator,\n                /// A structural heading.\n                Heading,\n                /// A read-only measurement with a bounded range.\n                Meter,\n            }\n\n            /// This enum represents the different values of the `accessible-live-region` property.']
  ]),
  'i-slint-compiler': slint('1667da24d1930e9f28e41a987e74611c6c923598d7c67a338ed585ad8b43a900', [
    ['typeregister.rs',
      '        ("accessible-checked", Type::Bool),',
      '        ("accessible-checked", Type::Bool),\n        ("accessible-heading-level", Type::Int32),\n        ("accessible-indeterminate", Type::Bool),'],
    ['passes/default_geometry.rs',
      '                            w100 |= make_default_100(&e_width, &p_width);\n'
      + '                            h100 |= make_default_100(&e_height, &p_height);',
      `                            if crate::layout::binding_reference(elem, "chrovelleaf-intrinsic-minor-size").is_some() {
                                make_default_with_parent_limit(elem, &e_width, &p_width, "width");
                                make_default_with_parent_limit(elem, &e_height, &p_height, "height");
                            } else {
                                w100 |= make_default_100(&e_width, &p_width);
                                h100 |= make_default_100(&e_height, &p_height);
                            }`],
    ['passes/default_geometry.rs', '/// Generate a size property that covers the parent.',
      `/// Size a marked Rectangle from the parent within its own layout limits.
fn make_default_with_parent_limit(
    elem: &ElementRc,
    extent: &NamedReference,
    parent_extent: &NamedReference,
    axis: &str,
) {
    let minimum = NamedReference::new(elem, format_smolstr!("min-{axis}"));
    let maximum = NamedReference::new(elem, format_smolstr!("max-{axis}"));
    let capped = crate::builtin_macros::min_max_expression(
        Expression::PropertyReference(parent_extent.clone()),
        Expression::PropertyReference(maximum),
        MinMaxOp::Min,
    );
    let size = crate::builtin_macros::min_max_expression(
        Expression::PropertyReference(minimum),
        capped,
        MinMaxOp::Max,
    );
    extent.element().borrow_mut().set_binding_if_not_set(extent.name().clone(), || size);
}

/// Generate a size property that covers the parent.`]
  ]),
  'i-slint-core': slint('8764dedbc051cd5813c320dfe91e0c5be99169f171e1385c6fc183ae7e1b90ba', [
    ['accessibility.rs', '    ValueStep,\n}', '    ValueStep,\n    HeadingLevel,\n    Indeterminate,\n}']
  ]),
  'i-slint-backend-winit': slint('2d170c0918bd38f3afd3dcced2056f8741b8652867ab2554d58a47ad870eab09', [
    ['accesskit.rs',
      '                    i_slint_core::items::AccessibleRole::Search => Role::Search,',
      '                    i_slint_core::items::AccessibleRole::Search => Role::Search,\n                    i_slint_core::items::AccessibleRole::Separator => Role::Splitter,\n                    i_slint_core::items::AccessibleRole::Heading => Role::Heading,\n                    i_slint_core::items::AccessibleRole::Meter => Role::Meter,'],
    ['accesskit.rs',
      '            node.set_toggled(if is_checked { Toggled::True } else { Toggled::False });',
      `            let toggled = if role == Role::CheckBox
                && item
                    .accessible_string_property(AccessibleStringProperty::Indeterminate)
                    .is_some_and(|x| x == "true")
            {
                Toggled::Mixed
            } else if is_checked {
                Toggled::True
            } else {
                Toggled::False
            };
            node.set_toggled(toggled);`],
    ['accesskit.rs',
      '        if let Some(live) = item',
      `        if role == Role::Heading
            && let Some(level) = item
                .accessible_string_property(AccessibleStringProperty::HeadingLevel)
                .and_then(|level| level.parse::<usize>().ok())
                .and_then(|level| level.checked_sub(1))
        {
            node.set_level(level);
        }

        if let Some(live) = item`]
  ]),
  'i-slint-renderer-skia': slint('8cfe63a57dc99c4a502b5cd805458380a98bcd30c80b21260d40597026fea11b',
    windowsSkiaPerformance),
  accesskit: {
    version: '0.25.2',
    commit: accessKitCommit,
    sha256: '4e883d1d28c5fd5568c79ed2d2bd48d9f2fd3945c8974ed0f53690ceddb051be',
    changes: [],
  },
  accesskit_consumer: {
    version: '0.39.2',
    commit: accessKitCommit,
    sha256: 'f3da8f27636015191b2264ee1df681503170a632cafd832fdc1edfdd4e3a2fd3',
    changes: [],
  },
  accesskit_atspi_common: {
    version: '0.21.1',
    commit: accessKitCommit,
    sha256: '24f5baf62e34a4a6c30e3d697e4782f821a7337049c44c3b40576a27dfbb580d',
    changes: [
      ['src/node.rs', '        if let Some(html_id) = self.html_id() {',
        `        if self.0.role() == Role::Heading {
            if let Some(level) = self.0.level().and_then(|level| level.checked_add(1)) {
                attributes.insert("level", level.to_string());
            }
        }
        if let Some(html_id) = self.html_id() {`]
    ]
  },
  accesskit_unix: {
    version: '0.24.1',
    commit: accessKitCommit,
    sha256: '30d5192871228c54f1b0fb4a85cef000e11a3804f25d2165f14afa0daa67f3f6',
    changes: [],
  },
  accesskit_windows: {
    version: '0.35.2',
    commit: accessKitCommit,
    sha256: '498668b90da9995302a0055aaecad4756932333da2ddef6baee1c00844c430fc',
    changes: [
      ['src/node.rs', '    fn is_selection_pattern_supported(&self) -> bool {',
        `    fn heading_level(&self) -> Option<i32> {
        if self.node.role() != Role::Heading {
            return None;
        }
        self.level()
            .filter(|level| (1..=9).contains(level))
            .map(|level| HeadingLevel1.0 + level - 1)
    }

    fn is_selection_pattern_supported(&self) -> bool {`],
      ['src/node.rs', '    (UIA_LevelPropertyId, level),',
        '    (UIA_LevelPropertyId, level),\n    (UIA_HeadingLevelPropertyId, heading_level),']
    ]
  }
};

for (const [name, changes] of Object.entries(menuExtensions)) upstream[name].changes.push(...changes);
for (const [name, changes] of Object.entries(disclosureExtensions)) upstream[name].changes.push(...changes);
for (const [name, changes] of Object.entries(disclosureFocusExtensions)) upstream[name].changes.push(...changes);
for (const [name, changes] of Object.entries(tabsPanelExtensions)) upstream[name].changes.push(...changes);
for (const [name, changes] of Object.entries(tableExtensions)) upstream[name].changes.push(...changes);
for (const [name, changes] of Object.entries(formValidationExtensions)) upstream[name].changes.push(...changes);
for (const [name, changes] of Object.entries(actionBarExtensions)) upstream[name].changes.push(...changes);
for (const [name, changes] of Object.entries(modalExtensions)) upstream[name].changes.push(...changes);
for (const [name, changes] of Object.entries(numberFieldFocusExtensions)) upstream[name].changes.push(...changes);
for (const [name, changes] of Object.entries(listViewGridExtensions)) upstream[name].changes.push(...changes);
for (const [name, changes] of Object.entries(listViewAtspiTableExtensions)) upstream[name].changes.push(...changes);

upstream['i-slint-core'].changes.push(...textReplacementChanges);
upstream['i-slint-backend-winit'].changes.push(...windowsWinitPerformance);
upstream.accesskit_windows.changes.push(...windowsUiaPerformance);

export function applyChanges(root, changes) {
  for (const [file, original, replacement] of changes) {
    const path = join(root, file);
    const contents = readFileSync(path, 'utf8').replaceAll('\r\n', '\n');
    assert.equal(contents.split(original).length, 2, 'Patch must match exactly once in ' + file);
    writeFileSync(path, contents.replace(original, () => replacement));
  }
}

const textSemantics = (role, level = '', qualifier = 'self.') => `    if !${qualifier}hidden && !${qualifier}skeleton && ${qualifier}expose-accessibility: Rectangle {
        width: root.width;
        height: root.height;
        accessible-role: ${role};
        accessible-label: root.text;${level}
    }
`;

export const widgets = [
  ['ui/controls/divider.slint',
    '    // Slint 1.19.1 cannot expose a separator or its orientation (docs/divider.md).\n    accessible-role: none;',
    '    private property <bool> chrovelleaf-intrinsic-minor-size: true;\n'
    + '    accessible-role: separator;\n    accessible-orientation: vertical ? Orientation.vertical : Orientation.horizontal;'],
  ['ui/content/typography.slint', textSemantics('AccessibleRole.text', '', '') + '\n', ''],
  ['ui/content/typography.slint', 'export component SpectrumText inherits TextAppearance {}',
    'export component SpectrumText inherits TextAppearance {\n' + textSemantics('text') + '}'],
  ['ui/content/typography.slint', '    font-weight: 700;\n}',
    '    font-weight: 700;\n' + textSemantics('heading', '\n        accessible-heading-level: root.normalized-level;') + '}'],
  ['ui/content/typography.slint', '    font-family: self.settings.font-family == "" ? "monospace" : self.settings.font-family;\n}',
    '    font-family: self.settings.font-family == "" ? "monospace" : self.settings.font-family;\n' + textSemantics('text') + '}'],
  ['ui/indicators.slint', 'export component Meter inherits LinearIndicator {',
    'export component Meter inherits LinearIndicator {\n    accessible-role: meter;'],
  ['ui/selection.slint', '    accessible-role: checkbox;',
    '    accessible-role: checkbox;\n    accessible-indeterminate: mixed;\n    accessible-description: root.state-description;'],
  ...menuWidgets,
  ...disclosureWidgets,
  ...tabsPanelWidgets,
  ...tableWidgets,
  ...formValidationWidgets,
  ...modalWidgets,
];
