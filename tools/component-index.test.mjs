import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, unlinkSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join, resolve} from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {generateComponentIndex} from './component-index.mjs';
import {readDeliveryStatus, readPublicExports} from './delivery-status.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = path => readFileSync(join(root, path), 'utf8');
const json = path => JSON.parse(read(path));

test('linked checkouts run the delivery and index commands', t => {
  const temp = mkdtempSync(join(tmpdir(), 'chrovelleaf-linked-'));
  t.after(() => rmSync(temp, {recursive: true, force: true}));
  const linked = join(temp, 'linked checkout');
  symlinkSync(root, linked, 'junction');
  const run = (name, flag) => execFileSync(process.execPath, [join(linked, 'tools', name), flag], {encoding: 'utf8'});
  const result = JSON.parse(run('delivery-status.mjs', '--json'));
  assert.equal(result.publicCount, readDeliveryStatus(root, readPublicExports(root)).status.publicCount);
  assert.match(run('component-index.mjs', '--check'), /Validated docs\/components\.md/);
  assert.match(run('release-acceptance.mjs', '--check'), /Validated \d+ release acceptance records/);
});

const rows = markdown => [...markdown.matchAll(/^\| `([\w-]+)` \|/gm)].map(match => match[1]);

test('the checked-in guide reproduces every current upstream control and exact alias', () => {
  const expected = readDeliveryStatus(root).status.controls.filter(control => control.exported).map(control => control.name).sort();
  const markdown = generateComponentIndex(root);
  const names = rows(markdown).sort();
  assert.deepEqual(names, expected);
  assert.equal(markdown, generateComponentIndex(root));
  assert.equal(markdown, read('docs/components.md').replace(/\r\n/g, '\n'));
  for (const [name, internal] of [['Text', 'SpectrumText'], ['Image', 'IdentityImage']]) {
    assert.equal(readPublicExports(root).get(name).sourceName, internal);
    assert.ok(names.includes(name));
    assert.ok(!names.includes(internal));
  }
  assert.match(markdown, /\| `Collection` \| Model \(struct\) \|/);
  if (expected.length === 137) assert.match(markdown, /137 of 137 pinned upstream entries through 136 components and 1 model struct/);
  for (const name of ['OverlayFocusHost', 'OverlayFocusBackground', 'SpectrumGlyph', 'Splitter', 'ScrollIndicator']) {
    assert.ok(markdown.includes('`' + name + '`'));
    assert.ok(!names.includes(name));
  }
});

test('both packaged entry guides link to the component index', () => {
  assert.match(read('README.md'), /\]\(docs\/components\.md\)/);
  assert.match(read('docs/build.md'), /\]\(components\.md\)/);
  assert.match(read('Cargo.toml'), /"\/docs\/components\.md"/);
  assert.equal(json('distribution-inventory.json').files['docs/components.md'].kind, 'documentation');
});

test('all family APIs and the editor lesson resolve inside the stock package', () => {
  const index = read('docs/components.md');
  const files = json('distribution-inventory.json').files;
  const docs = [...index.matchAll(/\[Family API\]\(([^)#]+)(?:#[^)]*)?\)/g)].map(m => m[1]);
  assert.deepEqual(docs.sort(), Object.values(json('project/component-index.json').families)
    .map(family => family.api.split('#')[0]).sort());
  for (const guide of [...docs, 'two-files/README.md', 'two-files/updates.md', 'two-files/choices.md',
    'editor-integration.md', 'splitter.md']) {
    assert.ok(index.includes('](' + guide), guide);
    assert.equal(files['docs/' + guide]?.kind, 'documentation', guide);
    assert.ok(!files['docs/' + guide].optional, guide);
  }
});

function fullWaveFixture(t) {
  const temp = resolve(tmpdir());
  const dir = mkdtempSync(join(temp, 'chrovelleaf-component-index-'));
  assert.equal(dirname(resolve(dir)), temp);
  t.after(() => rmSync(dir, {recursive: true, force: true}));

  function put(file, content) {
    const target = join(dir, file);
    mkdirSync(dirname(target), {recursive: true});
    writeFileSync(target, content);
  }

  const config = json('project/component-index.json');
  const matrix = json('research/coverage.json');
  const names = matrix.records.map(record => record.name);
  for (const record of matrix.records) {
    for (const target of matrix.targets) record.verification[target] = {status: 'untested', evidence: []};
  }
  const divider = matrix.records.find(record => record.name === 'Divider');
  divider.verification['windows-winit'] = {status: 'compared', evidence: ['docs/divider.md#local-platform-evidence']};

  put('research/coverage.json', JSON.stringify(matrix));
  for (const path of ['project/component-index.json', 'project/schedule.json', 'distribution-inventory.json']) {
    put(path, read(path));
  }
  put('ui/fixture.slint', names.map(name => 'export ' + (name === 'Collection' ? 'struct ' : 'component ') + name + ' {}').join('\n'));
  // Keep extra exports in dedicated modules so the synthetic shared module has
  // no extra component whose owning family would be ambiguous.
  put('ui/chrovelleaf.slint', 'export { ' + names.join(', ') + ' } from "fixture.slint";\n' +
    'export { NativeControl, Context } from "internal/glyph.slint";');
  put('ui/internal/glyph.slint', 'export component NativeControl {}\nexport struct Context {}');
  put('docs/build.md', '# Build');
  put('docs/two-files/README.md', '# Editor');
  put('docs/two-files/updates.md', '# Live updates');
  put('docs/two-files/choices.md', '# Control choices');
  put('docs/editor-integration.md', '# State');
  put('docs/splitter.md', '# Splitter');
  put('docs/editor-c03-c05.md', '# Editor integration contract');
  put('docs/scroll-indicator.md', '# ScrollIndicator');
  put('docs/platform-gaps.md', '# Platform observations');

  const documents = new Map();
  for (const {api, verification, differences, example} of Object.values(config.families)) {
    for (const ref of [api, verification, differences]) {
      const [file, id] = ref.split('#');
      if (!documents.has(file)) documents.set(file, new Set());
      if (id) documents.get(file).add('## ' + id.replaceAll('-', ' '));
    }
    const dir = 'examples/' + example.fixture;
    put(dir + '/Cargo.toml', '[package]');
    const target = example.args?.indexOf('--example') ?? -1;
    if (target >= 0) put(dir + '/examples/' + example.args[target + 1] + '.rs', 'fn main() {}');
  }
  for (const [file, headings] of documents) put('docs/' + file, '# Guide\n\n' + [...headings].join('\n\n'));
  return {dir, names, put};
}

test('all remaining families appear automatically when their upstream controls enter the public Slint file', t => {
  const {dir, names} = fullWaveFixture(t);
  const markdown = generateComponentIndex(dir);
  assert.match(markdown, new RegExp(names.length + ' of ' + names.length));
  assert.deepEqual(rows(markdown).sort(), names.sort());
  assert.match(markdown, /\| `Divider` \| Component \| Compared \| Untested \|/);
  assert.match(markdown, /--manifest-path examples\/transfer\/Cargo.toml --features chooser/);
  assert.match(markdown, /Additional native support component\*\* `NativeControl`/);
  assert.ok(!markdown.includes('`Context`'));
});

test('an absent example or changed guide heading fails generation', t => {
  const {dir, put} = fullWaveFixture(t);
  unlinkSync(join(dir, 'examples/consumer/examples/divider-matrix.rs'));
  assert.throws(() => generateComponentIndex(dir), /Missing component index link.*divider-matrix/);
  put('examples/consumer/examples/divider-matrix.rs', 'fn main() {}');
  put('docs/numbers-verification.md', '# Numeric results');
  assert.throws(() => generateComponentIndex(dir), /Missing component index link anchor.*numbers-verification/);
});
