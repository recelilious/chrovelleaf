import assert from 'node:assert/strict';
import {readFileSync, writeFileSync} from 'node:fs';

const [browserPath, nativePath, output, mode] = process.argv.slice(2);
assert(browserPath && nativePath && output, 'Provide browser, native and output paths');
assert(mode === undefined || mode === '--observe', 'Use --observe to report a baseline without assertions');
const enforce = mode !== '--observe';
const read = path => JSON.parse(readFileSync(path, 'utf8'));
const browser = read(browserPath);
const native = read(nativePath);
assert.deepEqual(browser.upstream, read(new URL('../research/upstreams.json', import.meta.url)).s2);
assert.deepEqual(Object.keys(native).sort(), Object.keys(browser.cases).sort());
assert.equal(Object.keys(native).length, 48);
const box = ({x, y, width, height}) => [x, y, width, height];
const start = ([x, , width], [left, , extent], rtl) => rtl ? left + extent - x - width : x - left;
const frames = [];
const observations = [];
const hitDifferences = [];
const clippedCaptions = [];
const advanceDifferences = [];

for (const [id, sample] of Object.entries(native)) {
  const reference = browser.cases[id];
  const rtl = id.split('/')[1] === 'rtl';
  for (const [phase, state] of Object.entries(sample.phases)) {
    const web = reference[phase];
    const host = box(web.host);
    const frame = {id, phase, host, list: box(web.trail), trail: state.trail, boxes: []};
    assert.deepEqual(state.inline.map(row => row.key), web.inline.map(row => row.key ?? 'folder'), id);
    const pair = (key, part, dom, slint) => {
      assert(dom && slint, `${id} ${phase} ${key}/${part}`);
      const a = box(dom);
      const b = slint;
      const delta = [
        start(b, state.trail, rtl) - start(a, host, rtl),
        b[1] - state.trail[1] - a[1] + host[1],
        b[2] - a[2],
        b[3] - a[3],
      ];
      frame.boxes.push({key, part, browser: a, native: b, delta});
      observations.push({id, phase, key, part, delta});
      if (enforce) assert(Math.abs(delta[0]) <= 0.125, `${id} ${phase} ${key}/${part} logical start ${delta[0]}`);
      return delta;
    };
    for (const [index, row] of state.inline.entries()) {
      const webRow = web.inline[index];
      const tag = `${id} ${phase} ${row.key}`;
      if (row.key === 'folder') {
        const button = pair(row.key, 'button', webRow.trigger, row.rect);
        const marker = state.separators.find(([x, , width]) => {
          const edge = rtl ? x + width : x;
          const buttonEdge = rtl ? row.rect[0] : row.rect[0] + row.rect[2];
          return Math.abs(edge - buttonEdge) < 0.05;
        });
        const separator = pair(row.key, 'separator', webRow.glyphBox, marker);
        const icon = pair(row.key, 'folder icon', webRow.iconBox, row.icon);
        if (enforce) {
          assert.deepEqual(button.slice(1), [0, 0, 0], `${tag} folder button block geometry and size`);
          assert.deepEqual(separator.slice(1), [0, 0, 0], `${tag} folder separator geometry`);
          assert.deepEqual(icon.slice(1), [0, 0, 0], `${tag} folder icon geometry`);
        }
      } else {
        const delta = pair(row.key, 'list item', webRow, row.rect);
        const indexInModel = web.hidden.rows.findIndex(item => item.key === row.key);
        const advanceDelta = state.advances[indexInModel] - webRow.textBox.width;
        frame.boxes.at(-1).caption = {browserTextRange: box(webRow.textBox), nativeTextBox: row.caption,
          advances: [webRow.textBox.width, state.advances[indexInModel]], advanceDelta};
        advanceDifferences.push(Math.abs(advanceDelta));
        if (delta[2] < -0.125 && webRow.kind === 'current') clippedCaptions.push({id, phase, key: row.key, widthDelta: delta[2]});
        if (enforce) {
          assert.equal(delta[1], 0, `${tag} row block start`);
          assert.equal(delta[3], 0, `${tag} row height`);
          assert(Math.abs(advanceDelta) <= 0.03125, `${tag} intrinsic caption advance`);
          if (Math.abs(delta[2]) > 0.125) {
            // The native caption elides at the host edge. S2's flex item is allowed to spill.
            assert.equal(webRow.kind, 'current', `${tag} row width`);
            assert(start(box(webRow), host, rtl) + webRow.width > host[2], `${tag} browser caption overflow`);
            assert(Math.abs(start(row.rect, state.trail, rtl) + row.rect[2] - state.trail[2]) < 0.01,
              `${tag} native clipping edge`);
          }
        }
        if (webRow.link) {
          const link = pair(row.key, 'link', webRow.link, row.link);
          const separator = pair(row.key, 'separator', webRow.glyphBox, row.separator);
          if (enforce) {
            assert.equal(link[1], 0, `${tag} text link block start`);
            assert(Math.abs(link[2]) <= 0.03125, `${tag} text link hit width`);
            assert.equal(link[3], 0, `${tag} text link hit height`);
            assert.deepEqual(separator.slice(1), [0, 0, 0], `${tag} separator geometry`);
          }
        }
      }
    }
    frames.push(frame);
    if (phase !== 'invalidated') continue;
    for (const key of ['k0', 'folder']) {
      const item = web.inline.find(row => (row.key ?? 'folder') === key);
      if (!item) {
        assert.equal(sample.pointerHits[key], undefined, id);
        continue;
      }
      const actual = sample.pointerHits[key];
      for (const [point, hit] of Object.entries(item.hitPoints)) {
        if (hit !== actual[point]) hitDifferences.push({id, key, point, browser: hit, native: actual[point]});
      }
    }
  }
}

const maxima = Object.fromEntries([...new Set(observations.map(box => box.part))].map(part => [
  part, [0, 1, 2, 3].map(axis => observations.filter(box => box.part === part)
    .reduce((max, box) => Math.abs(box.delta[axis]) > Math.abs(max.delta[axis]) ? box : max)),
]));
writeFileSync(output, JSON.stringify({chromium: browser.chromium, maxima, hitDifferences, clippedCaptions, frames}, null, 2) + '\n');
if (enforce) assert.deepEqual(hitDifferences, [], 'directed hit targets');
console.log(JSON.stringify({profiles: Object.keys(native).length, frames: frames.length,
  boxes: observations.length, hitDifferences: hitDifferences.length, clippedCaptions: clippedCaptions.length,
  maxAdvanceDelta: Math.max(...advanceDifferences),
  maxAbsoluteDelta: Object.fromEntries(Object.entries(maxima).map(([part, axes]) =>
    [part, axes.map((box, axis) => Math.abs(box.delta[axis]))]))}));
