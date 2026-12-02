import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {test} from 'node:test';
import {buildCoverage, matchInventory, platformVerification, serializeCoverage} from './coverage.mjs';

const json = path => JSON.parse(readFileSync(new URL('../' + path, import.meta.url), 'utf8'));
const inventory = json('research/exports.json');
const packageDir = process.env.CHROVELLEAF_S2_DIR ??
  fileURLToPath(new URL('../.project-local/s2/package/', import.meta.url));
const matrix = buildCoverage(packageDir);
const records = new Map(matrix.records.map(record => [record.name, record]));

test('covers every public component, part and named import exactly once', () => {
  const expected = inventory.filter(entry => entry.kind === 'component-or-part');
  assert.equal(matrix.inventory.count, expected.length);
  assert.equal(records.size, expected.length);
  assert.deepEqual(matrix.records.map(record => [record.name, record.entryPoints.map(ref => ref.entry)]),
    expected.map(entry => [entry.name, entry.imports]));
  for (const record of matrix.records) {
    assert.ok(record.source.line > 0, record.name);
    assert.ok(record.interactions.detail, record.name);
    assert.ok(record.theme.detail, record.name);
    if (record.kind === 'part') {
      assert.ok(records.has(record.parent), record.name);
      assert.ok(record.dependencies.some(dep => dep.name === record.parent && dep.public), record.name);
    }
  }
});

test('rejects missing, extra and duplicate records', () => {
  const scoped = [{name: 'Tab', kind: 'component-or-part'}, {name: 'TabProps', kind: 'type'}];
  assert.throws(() => matchInventory(scoped, []), /Missing: Tab/);
  assert.throws(() => matchInventory(scoped, [['Tab', {}], ['TabProps', {}]]), /Extra: TabProps/);
  assert.throws(() => matchInventory(scoped, [['Tab', {}], ['Tab', {}]]), /Duplicate coverage entry: Tab/);
  assert.throws(() => matchInventory([...scoped, scoped[0]], [['Tab', {}]]), /Duplicate component or part/);
});

test('preserves local variants, documented defaults, and part-level dependencies', () => {
  const divider = records.get('Divider');
  assert.deepEqual(divider.sizes.values, ['S', 'M', 'L']);
  assert.equal(divider.sizes.documentedDefault, 'M');
  assert.deepEqual(divider.variants.options.map(({name, values}) => [name, values]), [
    ['orientation', ['horizontal', 'vertical']],
    ['staticColor', ['white', 'black', 'auto']]
  ]);
  assert.deepEqual(divider.theme.schemes, ['light', 'dark']);
  assert.equal(divider.interactions.status, 'none');

  const avatar = records.get('Avatar');
  assert.ok(avatar.sizes.values.includes(112));
  assert.match(avatar.sizes.type, /\(number & \{\}\)/);
  const editableCell = records.get('EditableCell');
  assert.equal(editableCell.parent, 'Row');
  assert.ok(editableCell.states.values.some(state => state.name === 'isSaving'));
  assert.ok(editableCell.dependencies.some(dep => dep.name === 'CustomDialog'));
  assert.equal(records.get('TabPanel').parent, 'Tabs');
});

test('identifies inherited and direct re-export gaps with source evidence', () => {
  for (const name of ['Autocomplete', 'Collection', 'FileTrigger']) {
    const record = records.get(name);
    assert.equal(record.source.file.startsWith('exports/'), true);
    assert.equal(record.interactions.status, 'delegated');
    assert.equal(record.sizes.status, 'delegated');
    assert.equal(record.inheritedBehavior.length, 1);
    assert.equal(record.inheritedBehavior[0].status, 'unresolved');
    assert.ok(record.inheritedBehavior[0].packageVersion);
  }
  assert.ok(records.get('AccordionItem').inheritedBehavior.some(item =>
    item.status === 'unresolved' && item.record === 'Disclosure' && item.sources.length === 1
  ));
  for (const record of matrix.records) {
    for (const item of record.inheritedBehavior) {
      assert.ok(item.behavior && item.sources.length, record.name);
      if (item.record) assert.ok(records.has(item.record), item.record);
    }
  }
});

test('gives each execution target its own evidence and rejects unsupported claims', () => {
  const targets = [
    'windows-winit', 'macos-winit', 'linux-wslg-wayland', 'linux-wslg-xwayland',
    'linux-native-wayland', 'linux-native-x11'
  ];
  assert.deepEqual(matrix.targets, targets);
  for (const record of matrix.records) {
    assert.deepEqual(Object.keys(record.verification), targets);
    for (const entry of Object.values(record.verification)) {
      if (entry.status === 'untested') assert.deepEqual(entry.evidence, []);
      else assert.ok(entry.evidence.length, record.name);
    }
  }
  assert.throws(() => platformVerification({windows: {status: 'compiled', evidence: ['record.md']}}), /Unknown verification target/);
  assert.throws(() => platformVerification({'windows-winit': {status: 'compared', evidence: []}}), /requires a supported status and evidence/);
  assert.throws(() => platformVerification({'windows-winit': {status: 'pass', evidence: ['record.md']}}), /requires a supported status and evidence/);
  assert.equal(platformVerification({'windows-winit': {status: 'compiled', evidence: ['record.md']}})['macos-winit'].status, 'untested');
});

test('reproduces the checked-in JSON matrix', () => {
  const committed = readFileSync(new URL('../research/coverage.json', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  assert.deepEqual(JSON.parse(committed), matrix);
  assert.equal(committed, serializeCoverage(matrix));
});
