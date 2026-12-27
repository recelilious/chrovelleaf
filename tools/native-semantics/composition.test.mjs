// SPDX-License-Identifier: Apache-2.0

import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {readPackageIdentity} from '../distribution/package-identity.mjs';

const project = fileURLToPath(new URL('../../', import.meta.url));

test('standard and specialized fixtures use the same combined native semantics', t => {
  const scratch = mkdtempSync(join(tmpdir(), 'chrovelleaf-overlay-test-'));
  t.after(() => rmSync(scratch, {recursive: true, force: true}));
  const cargoTarget = join(scratch, 'target');
  execFileSync('cargo', ['package', '--offline', '--locked', '--no-verify', '--target-dir', cargoTarget],
    {cwd: project});
  const identity = readPackageIdentity(project);
  const archive = join(cargoTarget, 'package', identity.archive);
  const stage = join(scratch, 'standard');
  execFileSync(process.execPath, ['tools/native-semantics/prepare.mjs', 'extended', archive, stage],
    {cwd: project, env: {...process.env, GIT_CONFIG_COUNT: '1',
      GIT_CONFIG_KEY_0: 'core.autocrlf', GIT_CONFIG_VALUE_0: 'true'}});

  const staged = path => readFileSync(join(stage, path), 'utf8');
  const core = staged('vendor/i-slint-core-1.19.1/accessibility.rs');
  assert.match(core, /^    DisclosurePart,$/m);
  assert.match(core, /^    FormPart,$/m);
  assert.match(core, /^    CompactTabPanel,$/m);
  assert.match(core, /^    TableRole,$/m);
  assert.match(core, /^    ListViewCheckboxFocus,$/m);
  assert.match(core, /^    TreeLevel,$/m);
  assert.match(core, /^    Modal,$/m);
  assert.match(core, /^    ExposeWhenClipped,$/m);
  const bridge = staged('vendor/i-slint-backend-winit-1.19.1/accesskit.rs');
  const software = staged('vendor/i-slint-backend-winit-1.19.1/renderer/sw.rs');
  assert.match(software, /cfg!\(target_os = "windows"\)\s*&& std::env::var_os\("CHROVELLEAF_FULL_REDRAW"\)/);
  assert.match(software, /OsStr::new\("1"\)\)\s*\{\s*0\s*\} else \{\s*target_buffer.age\(\)/);
  assert.match(bridge, /node\.set_labelled_by\(vec!\[title_id\]\)/);
  assert.match(bridge, /node\.set_described_by\(vec!\[id\]\)/);
  assert.match(bridge, /#\[cfg\(target_os = "windows"\)\]\n        if self\.global_property_tracker\.is_dirty\(\) \{\n            self\.rebuild_tree_of_dirty_nodes\(\);\n            return;/);
  assert.match(staged('vendor/accesskit_consumer-0.39.2/src/node.rs'), /pub fn described_by\(/);
  assert.match(staged('vendor/accesskit_windows-0.35.2/src/node.rs'), /UIA_DescribedByPropertyId =>/);
  assert.match(staged('vendor/accesskit_windows-0.35.2/src/node.rs'),
    /\(UIA_TablePatternId, ITableProvider, ITableProvider_Impl, is_table_pattern_supported/);
  assert.match(staged('vendor/accesskit_windows-0.35.2/src/node.rs'),
    /\(UIA_TableItemPatternId, ITableItemProvider, ITableItemProvider_Impl, is_table_item_pattern_supported/);
  assert.match(staged('vendor/accesskit_windows-0.35.2/src/adapter.rs'), /fn drain_toggle_slice\(/);
  assert.match(staged('vendor/i-slint-backend-winit-1.19.1/event_loop.rs'), /fn queue_windows_redraw\(/);
  assert.match(staged('vendor/i-slint-renderer-skia-1.19.1/lib.rs'), /static CACHE: RefCell\</);
  assert.match(staged('vendor/accesskit_atspi_common-0.21.1/src/node.rs'), /RelationType::DescribedBy/);
  assert.match(staged('vendor/accesskit_atspi_common-0.21.1/src/node.rs'), /Interface::TableCell/);
  assert.match(staged('vendor/accesskit_unix-0.24.1/src/atspi/bus.rs'), /unregister_interface::<TableCellInterface>/);
  assert.match(staged('vendor/accesskit_unix-0.24.1/src/atspi/interfaces/selection.rs'),
    /fn get_row_column_span\(&self\) -> fdo::Result<\(i32, i32, i32, i32\)>/);
  assert.match(bridge, /node\.set_column_count\(count\)/);
  assert.match(bridge, /Some\(5\) => Role::Grid/);
  assert.match(bridge, /grid_item_ids\.get\(&key\)/);
  assert.match(bridge, /focused_node_tracker\s*\.as_ref\(\)\s*\.evaluate\(\|\| \{\s*combo_active_option\(&parent\)[\s\S]*?\.nth\(position\)\?;\s*Some\(Self::list_view_focus_checkbox\(&parent, &row\)\.unwrap_or\(row\)\)/);
  const checkboxDelegate = bridge.slice(bridge.indexOf('    fn list_view_focus_checkbox('),
    bridge.indexOf('    fn grid_owner_and_key('));
  for (const property of ['ListViewGrid', 'ListViewCheckboxFocus']) {
    assert(checkboxDelegate.includes(`!grid.accessible_string_property(${property})`));
  }
  for (const identity of ['row/', 'cell/', 'checkbox/']) {
    assert(checkboxDelegate.includes(`strip_prefix("${identity}")`));
  }
  assert.match(bridge, /node\.set_level\(level\)/);
  assert.match(bridge, /"alertdialog" => Some\(Role::AlertDialog\)/);
  assert.match(bridge, /if item\.retain_accessibility_when_clipped\(\)\s*\|\| \(cfg!\(target_os = "linux"\) && Self::grid_owner_and_key\(item\)\.is_some\(\)\s*&& item\.is_visible_or_clipped_by_flickable\(\)\)\s*\{\s*node\.set_offscreen\(\);/);
  assert.match(staged('vendor/accesskit-0.25.2/src/lib.rs'), /\(Offscreen, is_offscreen, set_offscreen, clear_offscreen\)/);
  assert.match(staged('vendor/accesskit_windows-0.35.2/src/node.rs'), /UIA_IsOffscreenPropertyId, offscreen/);
  assert.match(staged('vendor/accesskit_atspi_common-0.21.1/src/node.rs'), /!state\.data\(\)\.is_offscreen\(\)/);
  assert.match(staged(`${identity.directory}/ui/controls/disclosure.slint`), /accessible-disclosure-part: "title"/);
  assert.match(staged(`${identity.directory}/ui/controls/table-view.slint`), /accessible-column-count: column-count/);
  const listViewPath = 'ui/controls/list-view.slint';
  const listView = staged(`${identity.directory}/${listViewPath}`);
  assert.match(listView, /accessible-table-role: 5/);
  const sourceListView = readFileSync(join(project, listViewPath), 'utf8');
  if (sourceListView.includes('private property <bool> checkbox-focus-visible:')) {
    assert.match(listView, /accessible-list-view-checkbox-focus: checkbox-focus-visible;/);
    assert.match(listView, /&& focused-index == index && is-current-focus-row\(index, key\)\) \{\s*clear-checkbox-focus\(\);\s*clear-provider-focus\(\);/);
    assert.match(listView, /if \(provider-row-valid\) \{\s*clear-checkbox-focus\(\);\s*if \(focused && !provider-only-focus\)/);
    assert.match(listView, /public function grab-focus\(\) \{\s*clear-checkbox-focus\(\);\s*if \(provider-only-focus && keys.has-focus\)/);
    assert.match(listView, /focus-visible: root\.keyboard-focus-visible && !root\.checkbox-focus-visible && root\.provider-focus-index == self\.row-index;/);
    assert.match(listView, /checkbox-focused: root\.checkbox-focus-visible && root\.focused-index == self\.row-index;/);
  } else {
    assert.doesNotMatch(listView, /accessible-list-view-checkbox-focus|clear-checkbox-focus/);
    assert.match(listView, /focus-visible: root\.keyboard-focus-visible && root\.provider-focus-index == self\.row-index;/);
  }
  assert.match(staged(`${identity.directory}/ui/controls/tree-view.slint`), /accessible-tree-level: max\(1, item\.level\)/);
  assert.match(staged(`${identity.directory}/ui/controls/text-fields.slint`), /accessible-form-invalid: root\.is-invalid/);
  assert.match(staged(`${identity.directory}/ui/controls/table-parts.slint`), /accessible-focusable-table-cell: root\.cell-focus-enabled/);
  assert.match(staged(`${identity.directory}/ui/controls/action-bar.slint`), /keep-clipped-accessibility: root\.retain-clipped-actions;/);
  assert.match(staged(`${identity.directory}/ui/controls/action-groups.slint`), /accessible-expose-when-clipped: root\.styling\.keep-clipped-accessibility;/);
  assert.match(staged(`${identity.directory}/ui/overlays/popovers.slint`), /live-content-exit: true/);
  assert.match(staged(`${identity.directory}/ui/overlays/layer.slint`), /accessible-modal: root\.modal && root\.open && root\.active-layer/);
  assert.match(staged('vendor/i-slint-compiler-1.19.1/builtin_elements.rs'), /in property <bool> pointer-pass-through/);
  assert.match(staged('vendor/i-slint-core-1.19.1/window.rs'), /self\.notify_outside_focus_observers\(item\)/);
  assert.match(staged('vendor/i-slint-core-1.19.1/api.rs'), /pub fn set_clear_focus_on_unhandled_primary_press/);
  assert.match(staged('vendor/i-slint-core-1.19.1/window.rs'), /clear_focus_on_unhandled_primary_press: Cell::new\(false\)/);
  const focusItems = staged('vendor/i-slint-core-1.19.1/items/input_items.rs');
  assert.match(focusItems, /if \*reason != FocusReason::WindowActivation \{\n\s*WindowInner::from_pub\(window_adapter\.window\(\)\)\n\s*\.notify_outside_focus_observers\(self_rc\);\n\s*}\n\s*Self::FIELD_OFFSETS.focus_changed_event/);
  assert.match(staged(`${identity.directory}/ui/controls/number-field.slint`), /outside-focus-observer := FocusOutsideObserver/);
    assert.match(staged(`${identity.directory}/ui/controls/number-field.slint`),
      /if editor\.has-focus \{ outside-focus-observer\.remember-tab-origin\(\); \}\n\s*editor\.clear-focus\(\)/);
    const window = staged('vendor/i-slint-core-1.19.1/window.rs');
    assert.match(window, /\.or_else\(\|\| self\.take_numberfield_tab_start\(next_focus_item\)\)/);
    assert.match(window, /\.or_else\(\|\| self\.take_numberfield_tab_start\(previous_focus_item\)\)/);
    assert.match(window, /MouseEvent::Pressed \{ touch_finger_id: 0, \.\. \}\) \{\n\s*self\.update_retained_numberfield_outlines\(false\)/);
    assert.match(window, /self\.update_retained_numberfield_outlines\(true\)/);
    assert.match(staged(`${identity.directory}/ui/controls/number-field.slint`),
      /root\.has-retained-focus-paint && outside-focus-observer\.retained-outline/);
    assert.match(staged(`${identity.directory}/ui/controls/number-field.slint`),
      /outside-focus-observer\.retained-outline = visible;/);
  assert.doesNotMatch(staged('vendor/i-slint-core-1.19.1/input.rs'), /\r\n/,
    'Prepared pointer sources should have the same bytes with Windows checkout settings');
  const optedIn = join(scratch, 'divider-placement');
  execFileSync(process.execPath, ['tools/native-semantics/prepare.mjs', 'extended', archive, optedIn,
    '--divider-placement', '--performance', '--fast-rendering', '--incremental-text'], {cwd: project});
  const prepared = path => readFileSync(join(optedIn, path), 'utf8');
  for (const name of ['parley', 'parley_engine']) {
    const dir = 'vendor/' + name + '-0.12.0';
    assert(!existsSync(join(stage, dir)));
    assert.match(prepared(dir + '/CHROVELLEAF-PATCH.md'), /src\/shape/);
    assert.match(prepared(dir + '/LICENSE-MIT'), /Parley Authors/);
    assert.match(prepared(dir + '/LICENSE-APACHE'), /Apache License/);
  }
  assert.match(prepared('vendor/parley_engine-0.12.0/src/shape/shaper.rs'), /pass.take_run/);
  assert.match(prepared('vendor/parley-0.12.0/src/shape/mod.rs'), /use_ascii_selector/);
  assert.match(prepared('vendor/parley_engine-0.12.0/Cargo.toml'), /\[dependencies\.harfrust\]\nversion = "=0.12.0"/);
  assert(!existsSync(join(stage, 'vendor/i-slint-backend-winit-1.19.1/renderer/windows-flip.rs')));
  const presenter = prepared('vendor/i-slint-backend-winit-1.19.1/renderer/windows-flip.rs');
  const props = 'vendor/i-slint-core-1.19.1/properties.rs';
  assert.doesNotMatch(staged(props), /clear_dependencies|push_dependency/);
  assert.equal(prepared(props).match(/\.clear_dependencies\(\)/g)?.length, 2);
  assert.match(prepared(props), /dep_nodes\.push_dependency\(node\)/);
  assert.match(presenter, /history\.refine\(/);
  assert.match(presenter, /CHROVELLEAF_TIGHT_DAMAGE/);
  // Exercise the exact rectangle logic without creating a display or D3D device.
  const bounds = presenter.slice(presenter.indexOf('struct TextDamage {'), presenter.indexOf('impl Surface {'));
  assert(bounds.startsWith('struct TextDamage {') && bounds.includes('fn refine('));
  const probe = join(scratch, 'damage.rs');
  const binary = join(scratch, process.platform === 'win32' ? 'damage.exe' : 'damage');
  writeFileSync(probe, readFileSync(join(project, 'tools/native-semantics/text-damage.test.rs'), 'utf8')
    + '\n#[derive(Default)]\n' + bounds);
  execFileSync('rustc', ['--edition=2024', '--test', probe, '-o', binary]);
  execFileSync(binary);
  assert.match(presenter, /CHROVELLEAF_PRESENT"/);
  assert.match(presenter, /DXGI_SWAP_EFFECT_FLIP_DISCARD/);
  assert.match(presenter, /DXGI_SWAP_EFFECT_FLIP_SEQUENTIAL/);
  assert.match(presenter, /Ok\("flip-dirty"\) => Mode::Dirty/);
  assert.match(presenter, /Ok\("flip-warp"\) => Mode::Warp/);
  assert.match(presenter, /mode == Mode::Warp\s*\{\s*D3D_DRIVER_TYPE_WARP/);
  assert.match(presenter, /\.Present1\(/);
  assert.match(presenter, /CHROVELLEAF_FULL_REDRAW/);
  assert.match(prepared('vendor/i-slint-backend-winit-1.19.1/renderer/sw.rs'), /drop\(self.flip.take\(\)\)/);
  assert.match(prepared('vendor/i-slint-renderer-software-1.19.1/lib.rs'), /fast_paint_matches_the_general_rasterizer/);
  const parley = 'vendor/i-slint-core-1.19.1/textlayout/sharedparley';
  assert(!existsSync(join(stage, parley, 'chrovelleaf-shapes.rs')));
  assert.doesNotMatch(staged(parley + '.rs'), /plain_shapes/);
  assert.doesNotMatch(staged(parley + '.rs'), /frame_ellipsis/);
  assert.equal(prepared(parley + '.rs').match(/self\.frame_ellipsis = None;/g)?.length, 3);
  assert.match(prepared(parley + '/layout.rs'), /key == layout_builder/);
  assert.match(prepared(parley + '/chrovelleaf-shapes.rs'), /CHROVELLEAF_REUSE_TEXT/);
  assert.match(prepared(parley + '/layout.rs'), /para\.layout\.break_and_align\(/);
  assert.match(prepared(parley + '/shaping.rs'), /build_plain\(font_context, text, document\)/);
  assert.doesNotMatch(staged(parley + '/layout.rs'), /break_and_align/);
  assert.equal(prepared(parley + '.rs').match(/self\.plain_shapes\.clear\(\)/g)?.length, 2);
  assert.match(prepared(parley + '/shaping.rs'), /let plain = matches!\(&text, PlainOrStyledText::Plain/);
  assert.match(prepared('vendor/i-slint-renderer-software-1.19.1/lib.rs'),
    /!parley_disabled\(\) && fonts::no_bitmap_fonts\(\)/);
  assert.match(prepared('vendor/i-slint-renderer-software-1.19.1/draw_functions.rs'), /mask\) in line_buffer/);
  const divider = `${identity.directory}/ui/controls/divider.slint`;
  const geometry = 'vendor/i-slint-compiler-1.19.1/passes/default_geometry.rs';
  assert.match(staged(divider), /component Divider inherits Rectangle/);
  const stroke = staged(divider).split('export component DividerStroke inherits Rectangle {')[1];
  assert.ok(stroke);
  assert.doesNotMatch(stroke, /Rectangle\s*\{|LogicalSnapRectangle|parent\./);
  assert.match(stroke, /accessible-role: separator;/);
  assert.match(stroke, /accessible-orientation: vertical/);
  assert.match(stroke, /background: ChrovelleafTheme.forced-colors/);
  assert.match(stroke, /border-radius: min\(self.width, self.height\)/);
  assert.match(staged(`${identity.directory}/ui/chrovelleaf.slint`), /DividerStroke/);
  assert.match(stroke, /visible: true;/);
  assert.doesNotMatch(prepared(divider), /visible: true;/);
  assert.match(prepared('vendor/i-slint-compiler-1.19.1/passes/inlining.rs'), /prop == "chrovelleaf-intrinsic-minor-size"/);
  const fastStroke = prepared(divider).split('export component DividerStroke inherits Rectangle {')[1];
  assert.equal(fastStroke.trimStart(), stroke.slice(stroke.indexOf('in property <DividerSize>')));
  assert.match(staged(divider), /private property <bool> chrovelleaf-intrinsic-minor-size: true;/);
  assert.match(staged(geometry), /binding_reference\(elem, "chrovelleaf-intrinsic-minor-size"\)\.is_some\(\)/);
  assert.equal(prepared(geometry), staged(geometry));
  assert.match(staged(divider), /accessible-role: separator;/);
  assert.doesNotMatch(staged(divider), /LogicalSnapRectangle|absolute-position/);
  assert(!existsSync(join(stage, 'vendor/i-slint-renderer-software-1.19.1')));
  assert.match(prepared(divider), /accessible-role: separator;\n    accessible-orientation:/);
  assert.equal(prepared(divider).match(/LogicalSnapRectangle/g)?.length, 1);
  assert.doesNotMatch(prepared(divider), /absolute-position/);
  assert.match(prepared('consumer/Cargo.toml'), /i-slint-renderer-software = \{ path = "\.\.\/vendor\//);
  assert.match(prepared('vendor/i-slint-renderer-software-1.19.1/CHROVELLEAF-PATCH.md'), /Divider software placement/);
  assert.equal(prepared('vendor/i-slint-core-1.19.1/input.rs'), staged('vendor/i-slint-core-1.19.1/input.rs'));
  assert.equal(prepared('vendor/i-slint-backend-winit-1.19.1/accesskit.rs'), bridge);
  for (const [fixture, script, flags] of [
    ['tables', 'tools/table-accessibility/prepare.mjs', []],
    ['menus-consumer', 'tools/native-semantics/prepare.mjs', ['--menus']],
    ['consumer', 'tools/native-semantics/prepare.mjs', ['--overlays']],
    ['actions', 'tools/native-semantics/prepare.mjs', ['--actions']],
    ['numbers', 'tools/native-semantics/prepare.mjs', ['--numbers']],
    ['disclosure', 'tools/native-semantics/prepare.mjs', ['--disclosure-focus']],
  ]) {
    const alternate = join(scratch, fixture);
    execFileSync(process.execPath, [script, 'extended', archive, alternate, ...flags], {cwd: project});
    const manifest = readFileSync(join(alternate, 'consumer/Cargo.toml'), 'utf8');
    assert.match(manifest, /\[patch\.crates-io\]/);
    assert.doesNotMatch(manifest, /path = "\.\.\/\.\."/);
    if (fixture === 'numbers') {
      for (const file of ['currency-cases.tsv', 'locale-cases.tsv', 'range-track-cases.tsv']) {
        assert.deepEqual(readFileSync(join(alternate, 'consumer', file)),
          readFileSync(join(project, 'examples/numbers', file)));
      }
    }
    if (fixture === 'disclosure') {
      for (const file of ['main.slint', 'accordion-parts.slint', 'tabs-overflow.slint', 'src/disclosure_focus.rs']) {
        assert.equal(readFileSync(join(alternate, 'consumer', file), 'utf8'),
          readFileSync(join(project, 'examples/disclosure', file), 'utf8'));
      }
    }
    for (const path of ['vendor/i-slint-backend-winit-1.19.1/accesskit.rs',
      'vendor/i-slint-backend-winit-1.19.1/event_loop.rs', 'vendor/accesskit_windows-0.35.2/src/adapter.rs',
      'vendor/i-slint-renderer-skia-1.19.1/lib.rs',
      'vendor/i-slint-backend-winit-1.19.1/CHROVELLEAF-PATCH.md', `${identity.directory}/ui/controls/table-view.slint`,
      `${identity.directory}/ui/controls/text-fields.slint`, `${identity.directory}/ui/controls/table-parts.slint`,
      'vendor/i-slint-core-1.19.1/input.rs', 'vendor/i-slint-core-1.19.1/CHROVELLEAF-PATCH.md',
      'vendor/i-slint-core-1.19.1/api.rs', 'vendor/i-slint-core-1.19.1/window.rs',
      'vendor/i-slint-core-1.19.1/item_tree.rs', `${identity.directory}/ui/controls/action-bar.slint`,
      `${identity.directory}/ui/overlays/popovers.slint`]) {
      assert.equal(readFileSync(join(alternate, path), 'utf8'), staged(path), path);
    }
  }
  assert.doesNotMatch(presenter, /CHROVELLEAF_CHECK_FLIP/);
  execFileSync(process.execPath, ['tools/performance/trace-softbuffer.mjs', optedIn], {cwd: project});
  assert.match(prepared('vendor/i-slint-backend-winit-1.19.1/renderer/windows-flip.rs'),
    /CHROVELLEAF_CHECK_FLIP/);
});
