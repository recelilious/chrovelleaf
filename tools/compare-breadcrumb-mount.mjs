import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const [referencePath, nativePath, tracePath] = process.argv.slice(2);
assert(referencePath && nativePath, 'Provide mount.json and mount-native.json');
const read = path => JSON.parse(readFileSync(path, 'utf8'));
const reference = read(referencePath);
const native = read(nativePath);
const trace = tracePath && read(tracePath);
assert.deepEqual(reference.upstream, read(new URL('../research/upstreams.json', import.meta.url)).s2);
const expectedCases = ['M', 'L'].flatMap(size => [200, 600].flatMap(width =>
  ['present-ready', 'present-held', 'assigned-before-ready', 'assigned-after-ready']
    .map(phase => `${size}-${width}-${phase}`))).sort();
assert.deepEqual(Object.keys(reference.cases).sort(), expectedCases, 'browser mount cases');
assert.deepEqual(Object.keys(native).sort(), expectedCases, 'native mount cases');
if (trace) {
  assert.deepEqual(trace.upstream, reference.upstream);
  assert.deepEqual(Object.keys(trace.cases).sort(), expectedCases, 'instrumented browser mount cases');
}

const keys = frame => frame.inline.map(row => row.kind === 'folder' ? 'folder' : row.key);
const widths = frame => frame.hidden.rows.map(row => [row.offset, row.width]);
const remaining = [];
for (const [name, {phases, ax, folderKeys, afterResizeFolderKeys, activation}] of Object.entries(reference.cases)) {
  const [, width, ...phaseParts] = name.split('-');
  const phase = phaseParts.join('-');
  const window = native[name];
  const wide = width === '600';
  const expected = wide ? ['k0', 'folder', 'k4', 'k5'] : ['k0', 'folder', 'k5'];
  const hidden = wide ? ['k1', 'k2', 'k3'] : ['k1', 'k2', 'k3', 'k4'];
  const pendingAfterData = phase === 'present-held' || phase === 'assigned-before-ready';
  const nativePopulated = {visible: expected.length - 1, overflow: hidden.length};
  assert.deepEqual(keys(phases.afterResize), expected, name);
  assert.deepEqual(keys(phases.afterHeightResize), expected, name);
  assert.equal(phases.afterHeightResize.trail.width, Number(width), name);
  assert.equal(phases.afterHeightResize.trail.height, phases.settled.trail.height + 8, name);
  assert.deepEqual(window.tabOrder, expected.slice(0, -1), name);
  assert.deepEqual(window.coldFolderKeys, hidden, `${name} native before resize`);
  assert.deepEqual(window.afterHeightFolderKeys, hidden, `${name} native after height-only resize`);
  assert.deepEqual(window.afterResizeFolderKeys, hidden, `${name} native after resize`);
  assert.deepEqual(afterResizeFolderKeys, hidden, `${name} browser after resize`);
  assert.deepEqual(window.afterAssignment, nativePopulated, name);
  assert.deepEqual(window.settled, nativePopulated, name);
  assert.deepEqual(window.resized, nativePopulated, name);
  assert.deepEqual(window.beforeRegistration, window.afterRegistration, name);
  assert.deepEqual(window.measuredBeforeRegistration, window.measuredAfterRegistration, name);
  assert.equal(window.measuredBeforeRegistration.length, phase === 'assigned-after-ready' ? 0 : 6, name);
  assert.deepEqual(window.afterHeightResize, nativePopulated, name);
  assert.equal(window.widthAfterHeightResize, Number(width), name);
  assert.equal(window.heightAfterResize, window.heightBeforeResize + 8, name);
  assert.equal(window.registeredBeforeShow > 0, phase === 'present-ready', name);
  assert.equal(window.registeredAfterShow > 0, phase !== 'present-ready', name);

  if (phase.startsWith('present')) {
    assert.deepEqual(nativePopulated, window.beforeShow, name);
    assert.deepEqual(nativePopulated, window.afterShow, name);
    assert.deepEqual(nativePopulated, window.firstSnapshot, name);
  } else {
    assert.deepEqual(window.beforeShow, {visible: 0, overflow: 0}, name);
    assert.deepEqual(window.firstSnapshot, window.beforeShow, name);
  }
  if (pendingAfterData) {
    assert.equal(phases.beforeFontRelease.fontStatus, 'loading', name);
    assert.equal(phases.afterFontRelease.fontStatus, 'loaded', name);
    assert.deepEqual(widths(phases.beforeFontRelease), widths(phases.afterFontRelease), name);
    assert.deepEqual(keys(phases.beforeFontRelease), expected, name);
    assert.equal(phases.beforeFontRelease.inline[0].labelFont, phases.afterFontRelease.inline[0].labelFont, name);
  }
  if (wide && pendingAfterData) {
    assert.deepEqual(keys(phases.settled), ['k0', 'folder'], name);
    assert.deepEqual(folderKeys, [...hidden, 'k4', 'k5'], name);
    assert(ax.every(node => node.name !== 'Details'), name);
    assert.deepEqual(activation.filter(event => event.kind === 'action').map(event => event.value), ['k5']);
    assert.deepEqual(activation.filter(event => event.kind === 'route').map(event => event.value), ['#k5']);
    if (trace) {
      const diagnosed = trace.cases[name].phases;
      assert.deepEqual(keys(diagnosed.settled), keys(phases.settled), name);
      assert.deepEqual(keys(diagnosed.afterHeightResize), keys(phases.afterHeightResize), name);
      assert.deepEqual(diagnosed.afterFontRelease.writes.at(-1),
        {cause: 'font-ready', value: 0, collectionSize: 0}, name);
      assert.deepEqual(diagnosed.afterHeightResize.writes.at(-1),
        {cause: 'resize', value: 2, collectionSize: 6}, name);
    }
    remaining.push({name, browser: keys(phases.settled), native: expected, browserFolder: folderKeys,
      nativeFolder: window.coldFolderKeys, afterResizeFolder: afterResizeFolderKeys});
  } else {
    assert.deepEqual(keys(phases.settled), expected, name);
    assert.deepEqual(folderKeys, hidden, name);
    assert(ax.some(node => node.role === 'StaticText' && node.name === 'Details'), name);
  }
}
assert.equal(remaining.length, 4);
console.log(JSON.stringify({chromium: reference.chromium, cases: Object.keys(native).length, remaining}));
