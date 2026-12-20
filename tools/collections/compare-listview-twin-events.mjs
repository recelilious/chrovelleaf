// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';

const [browserWayland, browserX11, nativeWayland, nativeX11] = process.argv.slice(2);
assert(nativeX11, 'Pass the two Chromium JSON reports and the two native probe directories in Wayland/XWayland order');
const load = path => JSON.parse(readFileSync(path, 'utf8'));
const sha256 = path => createHash('sha256').update(readFileSync(path)).digest('hex');
const phases = ['left', 'right', 'unchanged', 'leftClear', 'rightClear', 'both', 'clear'];
const parentType = 'object:selection-changed';
const limits = {wayland: '/mnt/wslg/runtime-dir/wayland-0', x11: '/mnt/wslg/.X11-unix/X0'};

const compared = [['wayland', browserWayland, nativeWayland], ['x11', browserX11, nativeX11]].map(([protocol, file, directory]) => {
  const browser = load(file);
  assert.equal(browser.ready.browser, '141.0.7390.37');
  assert.equal(browser.ready.spectrum, '1.8.2');
  assert.deepEqual(browser.stages.map(stage => stage.phase), phases);
  assert.equal(new Set(browser.grids).size, 2);
  const receiptPath = join(directory, 'probe.json');
  const eventPath = join(directory, 'events.jsonl');
  const native = load(receiptPath);
  assert.equal(native.protocol, protocol);
  assert.equal(native.projectedSocket, limits[protocol]);
  assert(native.connect.startsWith(`${native.pid} `) && native.connect.endsWith(' = 0'));
  assert.deepEqual(native.stages.map(stage => stage.phase), phases);
  const trace = readFileSync(eventPath, 'utf8').split(/\r?\n/).filter(Boolean).map(line => JSON.parse(line));
  const grids = [native.grids.left, native.grids.right];
  assert.equal(new Set(grids).size, 2);
  assert.notEqual(native.alpha.left, native.alpha.right);

  const stages = native.stages.map((stage, index) => {
    const pin = browser.stages[index];
    assert.deepEqual(pin.other, []);
    assert.deepEqual(stage.pair, pin.pair);
    assert.deepEqual(stage.members, pin.members);
    assert(stage.copyFocused && stage.active);
    assert.deepEqual(stage.rowPaths, native.alpha);
    const [start, end] = stage.eventRange;
    assert(start >= 0 && end >= start && end <= trace.length);
    assert.equal(start, index === 0 ? 0 : native.stages[index - 1].eventRange[1]);
    const events = trace.slice(start, end);
    assert(events.every((event, i) => i === 0 || event.ns >= events[i - 1].ns));
    const count = (events, paths) => {
      const parents = events.filter(event => event.type === parentType);
      assert(parents.every(event => paths.includes(event.path)), 'An unrelated object emitted a parent selection event');
      return paths.map(path => parents.filter(event => event.path === path).length);
    };
    assert.deepEqual(count(pin.events, browser.grids), pin.counts, `Chromium raw events during ${stage.phase}`);
    assert.deepEqual(count(events, grids), pin.counts, `${protocol} actual parent events during ${stage.phase}`);
    assert.deepEqual(stage.counts, pin.counts, `${protocol} receipt conflicts with the raw events`);
    return {phase: stage.phase, selected: stage.pair, members: stage.members,
      browserParentCounts: pin.counts, nativeParentCounts: stage.counts};
  });
  assert.equal(native.stages.at(-1).eventRange[1], trace.length);
  return {protocol, executableSha256: native.image.sha256, stages,
    receipts: {chromium: sha256(file), native: sha256(receiptPath), events: sha256(eventPath),
      connect: sha256(join(directory, 'client.connect'))}};
});

console.log(JSON.stringify(compared, null, 2));
