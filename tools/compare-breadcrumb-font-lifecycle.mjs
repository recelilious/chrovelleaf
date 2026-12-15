import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const [browserPath, tracePath, ...nativePaths] = process.argv.slice(2);
assert(browserPath && tracePath && nativePaths.length, 'Provide browser, instrumented browser and native reports');
const read = path => JSON.parse(readFileSync(path, 'utf8'));
const browser = read(browserPath);
const trace = read(tracePath);
assert.deepEqual(browser.upstream, read(new URL('../research/upstreams.json', import.meta.url)).s2);
assert.deepEqual(trace.upstream, browser.upstream);
assert.equal(trace.chromium, browser.chromium);

const ids = ['M', 'L'].flatMap(size => ['ltr', 'rtl'].flatMap(direction =>
  [200, 600].flatMap(width => ['present-height', 'present-width', 'assigned-before-size',
    'assigned-after-height', 'ready-size'].map(phase => `${size}/${direction}/${width}/${phase}/6`))));
ids.push('M/ltr/600/present-height/2', 'M/ltr/600/present-height/4',
  'L/rtl/360/present-height/6', 'L/rtl/600/present-height/9',
  ...[200, 600].flatMap(width => [1, 2].map(first => `M/rtl/${width}/arabic-batch-${first}/6`)));
ids.sort();
assert.deepEqual(Object.keys(browser.cases).sort(), ids, 'reference profiles');
assert.deepEqual(Object.keys(trace.cases).sort(), ids, 'instrumented profiles');

const keys = frame => frame.inline.map(row => row.key ?? 'folder');
const widths = frame => frame.hidden.rows.map(row => row.offset);
const fontWrites = frame => frame.writes.filter(write => write.cause === 'font-ready');
const box = ({x, y, width, height}) => [x, y, width, height];
const logicalStart = ([x, , width], [start, , extent], rtl) => rtl ? start + extent - x - width : x - start;
const bounds = [11, 4, 8, 8];
const phases = ['mounted', 'beforeCompletion', 'afterCompletion', 'populated',
  'secondPending', 'secondComplete', 'invalidated'];

function measuredSuffix(frame, count) {
  const [first, ...rows] = widths(frame).map(offset => offset + 1);
  if (first === undefined) return count;
  const total = rows.reduce((sum, width) => sum + width, first);
  if (count <= 4 && total <= frame.trail.offset - count * frame.gap) return count;
  const button = frame.hidden.folder;
  let room = frame.trail.offset - first - button.offset - Number.parseInt(button.marginStart, 10) - frame.gap;
  let admitted = 0;
  for (const width of rows.reverse()) {
    room -= width;
    if (room <= 0) break;
    room -= frame.gap;
    admitted++;
  }
  return Math.max(1, Math.min(2, admitted));
}

function checkFolder(ref, native, layout, label) {
  const inline = keys(layout);
  if (!inline.includes('folder')) {
    assert.equal(ref, null, label);
    assert.equal(native, null, label);
    return;
  }
  const hidden = layout.hidden.rows.map(row => row.key).filter(key => !inline.includes(key));
  assert.deepEqual(ref.keys, hidden, label);
  assert.deepEqual(native.keys, hidden, label);
  for (const result of [ref, native]) {
    assert.equal(result.first, hidden[0], label);
    assert.equal(result.last, hidden.at(-1), label);
    assert.equal(result.escaped, 'folder', label);
  }
  assert.deepEqual(ref.action, [{kind: 'action', value: hidden.at(-1)}, {kind: 'route', value: '#' + hidden.at(-1)}], label);
  assert.deepEqual(native.action, [hidden.at(-1)], label);
  assert.equal(native.restored, 'folder', label);
  assert(['body', 'folder'].includes(ref.restored), label);
}

for (const path of nativePaths) {
  const native = read(path);
  assert.deepEqual(Object.keys(native).sort(), ids, 'native profiles');
  const boxDelta = [0, 0, 0, 0];
  const activationFocus = [];
  let frames = 0;
  let geometries = 0;
  for (const name of ids) {
    const [size, direction, rawWidth, phase, rawCount] = name.split('/');
    const width = Number(rawWidth);
    const count = Number(rawCount);
    const rtl = direction === 'rtl';
    const arabic = phase.startsWith('arabic');
    const ready = phase === 'ready-size';
    const ref = browser.cases[name];
    const diagnosed = trace.cases[name];
    const client = native[name];
    const expectedPhases = [...phases, ...(arabic ? ['partialCompletion'] : []),
      ...(phase.endsWith('size') ? ['sameCount'] : [])].sort();
    assert.deepEqual(Object.keys(client.phases).sort(), expectedPhases, name);
    assert.equal(client.initialRegistrations.length, ready ? 0 : arabic ? 2 : 1, name);
    assert(client.initialRegistrations.every(faces => Number.isInteger(faces) && faces > 0), name);
    assert(client.laterRegistration > 0, name);
    assert.equal(client.measuredBefore.length, phase === 'assigned-after-height' ? 0 : count, name);
    assert.deepEqual(client.measuredBefore, client.measuredAfter, name);
    assert.deepEqual(widths(ref.beforeCompletion), widths(ref.afterCompletion), name);
    assert.equal(ref.beforeCompletion.fontStatus, ready ? 'loaded' : 'loading', name);
    assert.equal(ref.afterCompletion.fontStatus, 'loaded', name);
    assert.equal(client.phases.mounted.ready, ready, name);
    assert.equal(client.phases.beforeCompletion.ready, ready, name);
    assert.equal(client.phases.afterCompletion.ready, true, name);
    assert.equal(client.phases.secondPending.ready, false, name);
    assert.equal(client.phases.secondComplete.ready, true, name);
    const family = arabic ? 'Microsoft YaHei UI' : 'Arial';
    if (ref.fonts) {
      assert.deepEqual(ref.fonts.map(used => used.map(face => face.familyName)), Array.from({length: count}, () => [family]), name);
    }

    if (arabic) {
      assert.deepEqual(keys(ref.partialCompletion), keys(ref.beforeCompletion), name);
      assert.equal(ref.partialCompletion.fontStatus, 'loading', name);
      assert.equal(client.phases.partialCompletion.ready, false, name);
      assert.deepEqual(diagnosed.partialCompletion.writes, diagnosed.beforeCompletion.writes, name);
    }
    if (!ready) {
      assert.deepEqual(fontWrites(diagnosed.beforeCompletion), [], name);
      assert.deepEqual(fontWrites(diagnosed.afterCompletion),
        [{cause: 'font-ready', value: measuredSuffix(ref.afterCompletion, 0), collectionSize: 0}], name);
    }
    const secondBase = phase === 'present-width' ? 'invalidated' : 'populated';
    assert.deepEqual(keys(ref.secondPending), keys(ref[secondBase]), name);
    assert.deepEqual(keys(ref.secondComplete), keys(ref[secondBase]), name);
    assert.deepEqual(fontWrites(diagnosed.secondComplete), fontWrites(diagnosed[secondBase]), name);
    assert.deepEqual(client.phases.secondPending.inline, client.phases[secondBase].inline, name);
    assert.deepEqual(client.phases.secondComplete.inline, client.phases[secondBase].inline, name);
    assert.equal(ref.secondPending.fontStatus, 'loading', name);
    assert.equal(ref.secondComplete.fontStatus, 'loaded', name);

    if (phase.endsWith('size')) {
      assert(client.replacementWidth > client.measuredBefore[1], name);
      assert(widths(ref.sameCount)[1] > widths(ref.populated)[1], name);
      assert.deepEqual(keys(ref.sameCount), keys(ref.populated), name);
      assert.equal(ref.invalidated.hidden.rows.length, count + 1, name);
      assert.deepEqual(diagnosed.invalidated.writes.at(-1),
        {cause: 'collection-layout', value: measuredSuffix(ref.invalidated, count + 1), collectionSize: count + 1}, name);
    } else {
      const byWidth = phase === 'present-width';
      assert.equal(ref.invalidated.trail.width, width + Number(byWidth), name);
      assert.equal(ref.invalidated.trail.height, ref.populated.trail.height + (byWidth ? 0 : 8), name);
      assert.equal(diagnosed.invalidated.writes.at(-1).cause, 'resize', name);
    }
    for (const stage of expectedPhases) {
      const label = `${name} ${stage}`;
      const web = ref[stage];
      const actual = client.phases[stage];
      assert.deepEqual(keys(diagnosed[stage]), keys(web), label);
      assert.deepEqual(keys(actual), keys(web), label);
      assert.equal(web.direction, direction, label);
      assert.equal(actual.font, family, label);
      assert.equal(actual.overflow, web.hidden.rows.length - web.inline.filter(row => row.key).length, label);
      assert.deepEqual(actual.events, [], label);
      const extent = box(web.trail);
      assert.equal(actual.trail[2], web.trail.width, label);
      const height = (size === 'M' ? 32 : 40) +
        (stage === 'invalidated' && (phase.endsWith('height') || arabic) ? 8 : 0);
      assert.equal(actual.trail[3], height, label);
      assert.equal(web.trail.height, web.inline.length ? height : 0, label);
      let previousStart = -1;
      for (const [index, row] of actual.inline.entries()) {
        const webRow = web.inline[index];
        const observed = box(webRow.trigger ?? webRow);
        assert(row.rect.every(Number.isFinite) && row.rect[2] > 0 && row.rect[3] > 0, label);
        const start = logicalStart(row.rect, actual.trail, rtl);
        assert(start > previousStart, label);
        previousStart = start;
        const difference = [start - logicalStart(observed, extent, rtl),
          row.rect[1] - actual.trail[1] - (observed[1] - extent[1]),
          row.rect[2] - observed[2], row.rect[3] - observed[3]].map(Math.abs);
        difference.forEach((delta, index) => {
          assert(delta <= bounds[index], `${label} ${row.key} geometry ${difference}`);
          boxDelta[index] = Math.max(boxDelta[index], delta);
        });
        geometries++;
      }
      frames++;
    }
    for (const [field, layout] of [['firstFolder', ref.populated], ['finalFolder', ref.invalidated]]) {
      checkFolder(ref[field], client[field], layout, `${name} ${field}`);
      if (ref[field] && ref[field].restored !== client[field].restored) activationFocus.push(`${name} ${field}`);
    }
  }
  console.log(JSON.stringify({path, chromium: browser.chromium, profiles: ids.length, frames, geometries,
    maxBoxDelta: boxDelta, activationFocus}));
}
