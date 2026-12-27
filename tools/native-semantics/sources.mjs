// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {appendFileSync, closeSync, existsSync, mkdirSync, openSync, readFileSync, readdirSync, writeFileSync} from 'node:fs';
import {homedir} from 'node:os';
import {dirname, join} from 'node:path';
import {archiveIdentity, readPackageIdentity} from '../distribution/package-identity.mjs';
import {applyPointerGate} from '../overlay-pointer-gate/apply.mjs';
import {actionBarWidgets} from './action-bar-patches.mjs';
import {numberFieldFocusWidgets} from './numberfield-focus-patches.mjs';
import {clockFormValidationWidgets} from './form-validation-patches.mjs';
import {listViewGridWidgets} from './listview-grid-patches.mjs';
import {accessKitLicenses, applyChanges, isAccessKitPackage, upstream, widgets} from './patches.mjs';
import {applyFastPaint} from './fast-paint.mjs';
import {applyFastBindings} from './fast-bindings.mjs';
import {applyFastText} from './fast-text.mjs';
import {installAsciiSelector, installRuns, installFrameEllipsis} from './paragraph-runs.mjs';
import {windowsFlip, flipSource} from './windows-flip.mjs';


// A tightly sized stroke can paint its root. Derive it after the separator
// semantics patch so it shares the exact palette, sizing and accessible role.
// Keep the centering wrapper for every ordinary Divider, including snap mode.
export function dividerStrokeChanges(root) {
  const file = 'ui/controls/divider.slint';
  const source = readFileSync(join(root, file), 'utf8').replaceAll('\r\n', '\n');
  const header = 'export component Divider inherits Rectangle {';
  const start = source.indexOf(header);
  const box = source.indexOf('    Rectangle {\n        width: root.vertical ? root.thickness : parent.width;', start);
  const paint = source.indexOf('        background: ChrovelleafTheme.forced-colors', box);
  assert(start >= 0 && box > start && paint > box, 'Review the Divider stroke specialization');
  const body = source.slice(paint).trimEnd();
  assert(body.endsWith('\n    }\n}') && !/parent\.|\{/.test(body),
    'Expected one self-contained Divider paint block');
  const stroke = source.slice(start, box).replace(header, header.replace('Divider ', 'DividerStroke '))
    + body.slice(0, -'\n    }\n}'.length).replace(/^    /gm, '') + '\n}\n';
  return [
    [file, source, source.trimEnd() + '\n\n/// Exact bounds only. Supply the token thickness on the minor axis.\n' + stroke],
    ['ui/chrovelleaf.slint', 'export { Divider, DividerOrientation, DividerSize }',
      'export { Divider, DividerOrientation, DividerSize, DividerStroke }'],
  ];
}
export const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
// The full license comes from LICENSES/ at the same Slint revision as i-slint-common.
export const interFontLicenseSha256 = '8eea8287e5876b539670cadb82e99f9a7afddec6f6730811be1daf25d2e9bcfd';
const interFontLicense = new URL('licenses/OFL-1.1-RFN.txt', import.meta.url);
const interFont = 'sharedfontique/Inter-VariableFont.ttf';

function stageInterFontLicense(directory, license) {
  assert.equal(sha256(readFileSync(join(directory, interFont))),
    'c333e1de6d6241530a473f480cd1f59a2578cd509825828b89a751c09fb9b61c', 'Pinned Inter font digest differs');
  assert.equal(sha256(readFileSync(join(directory, interFont + '.license'))),
    'ca9503edfbd471111ee0beffef07104aa45c5ded6764ba3e8c1f381bcaa641c1', 'Pinned Inter copyright notice differs');
  const licenses = join(directory, 'LICENSES');
  mkdirSync(licenses, {recursive: true});
  writeFileSync(join(licenses, 'OFL-1.1-RFN.txt'), license);
}
function registryPin(name, {version, commit, sha256}) {
  const stem = `${name}-${version}`;
  return {name, version, commit, sha256, stem, file: `${stem}.crate`,
    url: `https://static.crates.io/crates/${name}/${stem}.crate`};
}
const sources = Object.entries(upstream).map(([name, pin]) => registryPin(name, pin));
const software = registryPin('i-slint-renderer-software', {
  version: '1.19.1', commit: upstream['i-slint-core'].commit,
  sha256: '5ec483856c0dc16a6ad3d9048162231db2e018a389625967ce975ad8025d9b33',
});
export const windowsPacketWinit = registryPin('winit', {
  version: '0.30.13', commit: 'e9809ef54b18499bb4f2cac945719ecc2a61061b',
  sha256: 'a6755fa58a9f8350bd1e472d4c3fcc25f824ec358933bba33306d0b63df5978d',
});
export const windowsPacketWinitLicenseSha256 = '6dc0e068dcf3a5bc8e054205b85b7720e1d49265bbc64bf515d2cf79197df69a';
const parleyPin = {version: '0.12.0', commit: '6e1143dda817360dd3a2a64f9133c6e5dfabd881'};
const textSources = [
  registryPin('parley', {...parleyPin, sha256: '61bd0c0c1737f0b3d3726dc06b225083af213b61913e4fbae1670613a106c6ce'}),
  registryPin('parley_engine', {...parleyPin, sha256: 'b74c0d373e462e504ad4436710a39f099e18e848e1ee711f70cd2dcd5a69b290'}),
];
export const registrySources = (includeSoftware, windowsUnicodePackets, incrementalText) => [
  ...sources, ...(includeSoftware ? [software] : []), ...(windowsUnicodePackets ? [windowsPacketWinit] : []),
  ...(incrementalText ? textSources : []),
];

export function verifyRegistryArchive(input) {
  assert.equal(sha256(readFileSync(input.archive)), input.sha256, `Archive checksum mismatch for ${input.stem}`);
}

export function verifyPreparedAccessKitNotices(destination) {
  const notices = accessKitLicenses();
  return registrySources(false).filter(input => isAccessKitPackage(input.name)).map(input => {
    const directory = join(destination, 'vendor', input.stem);
    const revision = JSON.parse(readFileSync(join(directory, '.cargo_vcs_info.json'), 'utf8')).git.sha1;
    assert.equal(revision, input.commit, 'Source revision mismatch for ' + input.stem);
    const files = notices.map(({file, bytes, upstream}) => {
      const staged = readFileSync(join(directory, file));
      assert.deepEqual(staged, bytes, 'The staged AccessKit notice differs: ' + input.name + '/' + file);
      return {path: file, sha256: sha256(staged), upstream};
    });
    return {name: input.name, version: input.version, revision, archiveSha256: input.sha256, files};
  });
}

export function cachedRegistryArchives(lockfile, includeSoftware = false, windowsUnicodePackets = false, incrementalText = false) {
  const cache = join(process.env.CARGO_HOME || join(homedir(), '.cargo'), 'registry', 'cache');
  const registries = readdirSync(cache, {withFileTypes: true}).filter(entry => entry.isDirectory());
  const locked = readFileSync(lockfile, 'utf8').replaceAll('\r\n', '\n').split('[[package]]\n');
  return registrySources(includeSoftware, windowsUnicodePackets, incrementalText).map(input => {
    assert(locked.some(entry => entry.startsWith(`name = "${input.name}"\nversion = "${input.version}"\n`)
      && entry.includes(`checksum = "${input.sha256}"\n`)), 'Consumer lock no longer matches ' + input.stem);
    const archive = registries.map(entry => join(cache, entry.name, input.file)).find(existsSync);
    assert(archive, `Cargo cache is missing ${input.file}. Run cargo fetch --locked for examples/consumer first.`);
    verifyRegistryArchive({...input, archive});
    return {...input, archive};
  });
}

function extract(archive, dir) {
  // Windows inbox tar can lose characters in path arguments. Pass the archive
  // as stdin and let the OS set the extraction directory before tar starts.
  const fd = openSync(archive, 'r');
  try {
    execFileSync('tar', ['-xzf', '-'], {cwd: dir, stdio: [fd, 'inherit', 'inherit']});
  } finally {
    closeSync(fd);
  }
}

function writeNotice(path, revision, changes) {
  writeFileSync(join(path, 'CHROVELLEAF-PATCH.md'),
    'Chrovelleaf modified this source for the optional native semantics overlay.\n'
    + 'Original Git revision: ' + revision + '\n'
    + 'Modified files: ' + [...new Set(changes.map(([file]) => file))].join(', ') + '\n');
}

export function prepareSources({archive, destination, registry, requirePointer = false, requireActionBar = false,
  dividerPlacement = false, windowsUnicodePackets = false, fastRendering = false, incrementalText = false,
  interLicensePath = interFontLicense}) {
  for (const {name} of textSources) {
    assert.equal(Boolean(registry?.some(input => input.name === name)), incrementalText, 'Check the selection for ' + name);
  }
  assert(!(dividerPlacement || fastRendering) || registry?.some(input => input.name === software.name),
    'Rendering options need the extended sources and the pinned software renderer');
  assert(Boolean(registry?.some(input => input.name === windowsPacketWinit.name)) === Boolean(windowsUnicodePackets),
    'The Windows Unicode packet selection and pinned winit source must agree');
  for (const input of registry ?? []) verifyRegistryArchive(input);
  let interLicense;
  if (registry?.some(input => input.name === 'i-slint-common')) {
    interLicense = readFileSync(interLicensePath);
    assert.equal(sha256(interLicense), interFontLicenseSha256, 'Pinned Inter OFL text differs');
  }
  const identity = archiveIdentity(archive);
  const {directory: chrovelleafDirectory} = identity;
  extract(archive, destination);
  const chrovelleaf = join(destination, chrovelleafDirectory);
  assert(existsSync(join(chrovelleaf, 'ui', 'chrovelleaf.slint')), `Expected the ${identity.archive} Cargo archive`);
  assert.equal(readPackageIdentity(chrovelleaf).version, identity.version, 'The archive filename and Cargo version differ');
  if (!registry) return identity;

  const vendor = join(destination, 'vendor');
  mkdirSync(vendor);
  for (const input of registry) {
    extract(input.archive, vendor);
    const directory = join(vendor, input.stem);
    const vcs = JSON.parse(readFileSync(join(directory, '.cargo_vcs_info.json'), 'utf8'));
    assert.equal(vcs.git.sha1, input.commit, 'Source revision mismatch for ' + input.stem);
    if (input.name === 'parley' || input.name === 'parley_engine') {
      assert.equal(vcs.path_in_vcs, input.name);
      const engine = input.name === 'parley_engine';
      if (engine) installRuns(directory);
      else installAsciiSelector(directory);
      const files = engine ? ['Cargo.toml', 'src/shape/shaper.rs', 'src/shape/shaped_text.rs', 'src/shape/chrovelleaf-runs.rs']
        : ['src/shape/mod.rs', 'src/shape/chrovelleaf-ascii.rs'];
      writeNotice(directory, input.commit, files.map(path => [path]));
      continue;
    }
    if (input.name === software.name) {
      assert.equal(vcs.path_in_vcs, 'internal/renderers/software');
      continue;
    }
    if (input.name === windowsPacketWinit.name) {
      applyWindowsUnicodePackets(directory);
      continue;
    }
    const {changes} = upstream[input.name];
    applyChanges(directory, changes);
    writeNotice(directory, input.commit, changes);
    if (input.name === 'i-slint-common') stageInterFontLicense(directory, interLicense);
    if (isAccessKitPackage(input.name)) {
      for (const {file, bytes} of accessKitLicenses()) writeFileSync(join(directory, file), bytes);
    }
  }

  const actionBar = readFileSync(join(chrovelleaf, 'ui/controls/action-bar.slint'), 'utf8');
  const supportsActionBarExit = actionBar.includes('out property <bool> presented:')
    && actionBar.includes('            actions := ActionButtonGroup {');
  assert(supportsActionBarExit || !requireActionBar, 'The actions archive must include collection exit clipping.');
  const numberField = join(chrovelleaf, 'ui/controls/number-field.slint');
  const fieldSource = existsSync(numberField) ? readFileSync(numberField, 'utf8') : '';
  const supportsRetainedPaint = fieldSource.includes('public function clear-retained-focus-paint()');
  const hasOutlineSetter = fieldSource.includes('public function set-retained-focus-outline(');
  const dateFields = join(chrovelleaf, 'ui/dates/fields.slint');
  const supportsClockFeedback = existsSync(dateFields)
    && readFileSync(dateFields, 'utf8').includes('in property <bool> expose-field-help;');
  const listView = readFileSync(join(chrovelleaf, 'ui/controls/list-view.slint'), 'utf8');
  const controlChanges = [
    ...widgets,
    ...(listView.includes('in property <bool> grid-row;')
      ? listViewGridWidgets(listView.includes('private property <bool> checkbox-focus-visible:')) : []),
    ...(supportsActionBarExit ? actionBarWidgets : []),
    ...(supportsRetainedPaint ? numberFieldFocusWidgets(hasOutlineSetter) : []),
    ...(supportsClockFeedback ? clockFormValidationWidgets : []),
  ];
  if (fastRendering) {
    // The geometry patch already marks both divider types. Use that same
    // marker for inlining, without turning a no-op visible binding into a
    // per-instance Clip. A caller's own visibility binding still lowers normally.
    const compiler = registry.find(input => input.name === 'i-slint-compiler');
    const compilerDir = join(vendor, compiler.stem);
    applyChanges(compilerDir, [['passes/inlining.rs', '            || prop == "visible"',
      '            || prop == "chrovelleaf-intrinsic-minor-size"\n            || prop == "visible"']]);
    appendFileSync(join(compilerDir, 'CHROVELLEAF-PATCH.md'),
      '\nChrovelleaf inlines exact-size separator components in passes/inlining.rs.\n');
    const file = 'ui/controls/divider.slint';
    const divider = readFileSync(join(chrovelleaf, file), 'utf8').replaceAll('\r\n', '\n');
    if (divider.includes('    visible: true;')) {
      const visible = divider.match(/^(?:    \/\/[^\n]*\n)*    visible: true;\n/m);
      assert(visible, 'Review the default Divider visibility binding');
      controlChanges.push([file, visible[0], '']);
    }
  }
  applyChanges(chrovelleaf, controlChanges);
  const stroke = dividerStrokeChanges(chrovelleaf);
  applyChanges(chrovelleaf, stroke);
  controlChanges.push(...stroke);
  const vcs = join(chrovelleaf, '.cargo_vcs_info.json');
  const revision = existsSync(vcs) ? JSON.parse(readFileSync(vcs, 'utf8')).git.sha1 : 'Unavailable';
  writeNotice(chrovelleaf, revision, controlChanges);
  const layer = readFileSync(join(chrovelleaf, 'ui/overlays/layer.slint'), 'utf8');
  const pointer = layer.includes('out property <bool> pointer-interactive:');
  assert(pointer || !requirePointer, 'This Chrovelleaf source does not support the composed Popover overlay');
  if (pointer) {
    applyPointerGate(destination, {
      core: `vendor/i-slint-core-${upstream['i-slint-core'].version}`,
      compiler: `vendor/i-slint-compiler-${upstream['i-slint-compiler'].version}`,
      chrovelleaf: chrovelleafDirectory,
    });
  }
  if (dividerPlacement) {
    applyDividerPlacement(destination, chrovelleafDirectory, revision);
  }
  if (fastRendering) {
    const renderer = join(vendor, software.stem);
    applyFastPaint(renderer);
    const core = join(vendor, registry.find(input => input.name === 'i-slint-core').stem);
    applyFastText(core, renderer);
    applyFastBindings(core);
    appendFileSync(join(core, 'CHROVELLEAF-PATCH.md'),
      '\nChrovelleaf reuses dependency storage in properties.rs and chrovelleaf-bindings.rs and the screen transform helper in partial_renderer.rs.\n');
    appendFileSync(join(core, 'CHROVELLEAF-PATCH.md'),
      '\nChrovelleaf added optional plain paragraph and line layout reuse in textlayout/sharedparley.rs, sharedparley/shaping.rs, sharedparley/layout.rs and sharedparley/chrovelleaf-shapes.rs.\n');
    appendFileSync(join(renderer, 'CHROVELLEAF-PATCH.md'),
      '\nChrovelleaf optimized Parley dispatch in lib.rs and fonts.rs, color table checks in fonts/vectorfont.rs and contiguous alpha masks in draw_functions.rs.\n');
    appendFileSync(join(renderer, 'CHROVELLEAF-PATCH.md'),
      '\nChrovelleaf optimized software rasterization in lib.rs. Original Git revision: ' + software.commit + '\n');
    const backend = registry.find(input => input.name === 'i-slint-backend-winit');
    const directory = join(vendor, backend.stem);
    applyChanges(directory, windowsFlip);
    writeFileSync(join(directory, 'renderer/windows-flip.rs'), flipSource(), {flag: 'wx'});
    appendFileSync(join(directory, 'CHROVELLEAF-PATCH.md'),
      '\nChrovelleaf added optional Windows presentation in Cargo.toml, renderer/sw.rs and renderer/windows-flip.rs.\n');
  }
  if (incrementalText) {
    const core = join(vendor, registry.find(input => input.name === 'i-slint-core').stem);
    installFrameEllipsis(core);
    appendFileSync(join(core, 'CHROVELLEAF-PATCH.md'),
      '\nChrovelleaf added frame-local ellipsis reuse in textlayout/sharedparley.rs, sharedparley/shaping.rs and sharedparley/layout.rs.\n');
  }
  return identity;
}

export function applyWindowsUnicodePackets(directory) {
  const {stem, commit} = windowsPacketWinit;
  const vcs = JSON.parse(readFileSync(join(directory, '.cargo_vcs_info.json'), 'utf8'));
  assert.equal(vcs.git.sha1, commit, 'Winit source revision');
  assert.equal(sha256(readFileSync(join(directory, 'LICENSE'))), windowsPacketWinitLicenseSha256, 'Winit notice digest');
  const patch = readFileSync(new URL(`../windows-unicode-packets/${stem}.patch`, import.meta.url), 'utf8')
    .replaceAll('\r\n', '\n');
  const options = {cwd: directory, input: patch, stdio: ['pipe', 'inherit', 'inherit'],
    env: {...process.env, GIT_CEILING_DIRECTORIES: dirname(directory)}};
  execFileSync('git', ['-c', 'core.autocrlf=false', 'apply', '--check', '-'], options);
  execFileSync('git', ['-c', 'core.autocrlf=false', 'apply', '-'], options);
  writeFileSync(join(directory, 'CHROVELLEAF-PATCH.md'), '# Windows Unicode keyboard packets\n\n'
    + `Original winit revision: ${commit}. Apache-2.0. See LICENSE.\n\n`
    + 'Chrovelleaf modified the Windows event loop, keyboard decoder, window and window state to assemble '
    + 'supplementary Unicode packets inside one focused editor.\n');
  return sha256(patch);
}

function applyDividerPlacement(destination, chrovelleafDirectory, revision) {
  const patch = readFileSync(new URL('./divider-placement-1.19.1.patch', import.meta.url), 'utf8')
    .replaceAll('\r\n', '\n');
  const options = {cwd: destination, input: patch, stdio: ['pipe', 'inherit', 'inherit'],
    env: {...process.env, GIT_CEILING_DIRECTORIES: dirname(destination)}};
  execFileSync('git', ['-c', 'core.autocrlf=false', 'apply', '--check', '-'], options);
  const widget = [
    'ui/controls/divider.slint',
    '    Rectangle {\n        width: root.vertical ? root.thickness : parent.width;',
    '    LogicalSnapRectangle {\n'
    + '        snap-logical-edges: (root.vertical ? self.height : self.width) >= SpectrumTokens.divider-thickness-l;\n'
    + '        width: root.vertical ? root.thickness : parent.width;',
  ];
  applyChanges(join(destination, chrovelleafDirectory), [widget]);
  execFileSync('git', ['-c', 'core.autocrlf=false', 'apply', '-'], options);
  for (const [directory, commit, files] of [
    [chrovelleafDirectory, revision, widget[0]],
    ['vendor/i-slint-compiler-1.19.1', software.commit, 'builtin_elements.rs'],
    ['vendor/i-slint-core-1.19.1', software.commit, 'item_rendering.rs, items.rs'],
    [`vendor/${software.stem}`, software.commit, 'lib.rs'],
  ]) {
    appendFileSync(join(destination, directory, 'CHROVELLEAF-PATCH.md'),
      '\nChrovelleaf modified this source for opt-in Divider software placement.\n'
      + `Original Git revision: ${commit}\nModified files: ${files}\n`);
  }
}
