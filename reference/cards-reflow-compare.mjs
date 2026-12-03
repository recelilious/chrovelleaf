import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';

const [browserDir, rustLayout, nativeDir] = process.argv.slice(2);
assert(nativeDir, 'Usage: node reference/cards-reflow-compare.mjs <browser-dir> <layout.json> <native-dir>');
const read = async path => JSON.parse(await readFile(path, 'utf8'));
const browser = await read(join(browserDir, 'cards-reflow-browser.json'));
const rust = await read(rustLayout);
const native = await read(join(nativeDir, 'cards-reflow-native.json'));
const steps = ['initial', 'narrow', 'arrow', 'beforeImage', 'afterImage', 'wide', 'wideArrow'];
const fields = ['x', 'y', 'width', 'height'];
const near = (a, b) => Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) < 0.01;

assert.equal(browser.chromium, '141.0.7390.37');
assert.deepEqual(native.viewport, browser.viewport);
for (const kind of ['grid', 'waterfall']) {
  let total = 0;
  let baselineMatches = 0;
  const reference = browser[kind];
  const {before, after} = native.layouts[kind];
  for (const [index, step] of steps.entries()) {
    const focus = ['a', 'a', 'c', 'c', 'c', 'c', kind === 'grid' ? 'f' : 'd'][index];
    assert.equal(reference[step].focus, focus, `${kind}/${step} reference focus`);
    assert.equal(after[step].focus, focus, `${kind}/${step} native focus`);
    assert(after[step].focusVisible, `${kind}/${step} native keyboard focus`);
    assert.deepEqual(reference[step].selected, ['a']);
    assert.deepEqual(after[step].selected, ['a']);
    assert.equal(after[step].eventCount, 1, `${kind}/${step} selection changed during reflow`);
    assert.equal(before[step].rows.a.natural, null, `${kind}/${step} measurement is opt-in`);
    assert(after[step].realized < Object.keys(after[step].rows).length, `${kind}/${step} viewport realizes only a band`);
    for (const [id, rect] of Object.entries(reference[step].rows)) {
      const current = rust[kind][step];
      const matches = phase => fields.every(field => near(rect[field], current[phase][id][field]));
      assert(matches('after'), `${kind}/${step}/${id} measured rectangles: ${JSON.stringify(rect)} versus ${JSON.stringify(current.after[id])}`);
      total++;
      if (matches('before')) baselineMatches++;
    }
  }
  for (const states of [reference, after]) {
    assert.equal(states.beforeImage.scroll, 88);
    assert.equal(states.afterImage.scroll, 88);
    assert(states.afterImage.rows.a.height > states.beforeImage.rows.a.height);
    assert(states.afterImage.rows.c.y > states.beforeImage.rows.c.y);
    assert.deepEqual([states.initial, states.narrow, states.wide].map(stage => stage.rows.a.width), [280, 238, 213]);
  }
  assert.equal(reference.initial.rows.b.titleLines, 2);
  assert.equal(reference.wide.rows.b.titleLines, 3);
  assert(after.narrow.rows.b.metadataHeight > after.initial.rows.b.metadataHeight, `${kind} native title wrap`);
  assert.equal(after.beforeImage.rows.a.imageHeight, 0);
  assert.equal(after.afterImage.rows.a.imageHeight, 168);
  if (kind === 'grid') {
    assert.equal(before.afterImage.rows.c.y, before.beforeImage.rows.c.y, 'baseline grid keeps the estimate');
    assert(near(after.afterImage.rows.a.height, after.afterImage.rows.b.height));
    assert(near(after.afterImage.rows.a.height, after.afterImage.rows.a.natural));
  } else {
    assert.notEqual(before.beforeImage.rows.c.x, before.afterImage.rows.c.x, 'baseline waterfall moves c across columns');
    assert.equal(after.afterImage.rows.c.x, after.beforeImage.rows.c.x);
    assert.equal(after.afterImage.rows.c.x, after.afterImage.rows.a.x);
    assert(near(after.afterImage.rows.c.y - after.beforeImage.rows.c.y,
      after.afterImage.rows.a.height - after.beforeImage.rows.a.height));
    assert.equal(reference.afterImage.rows.d.y, reference.beforeImage.rows.d.y);
  }
  console.log(`${kind}: browser-height rectangle matches ${baselineMatches}/${total} before, ${total}/${total} after. `
    + `${native.renderer} retained focus/selection/scroll, wrapped the title and moved c from y=${after.beforeImage.rows.c.y.toFixed(2)} to ${after.afterImage.rows.c.y.toFixed(2)} after the image loaded.`);
}
