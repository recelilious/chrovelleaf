import assert from 'node:assert/strict';
import {mkdir, readFile, readdir, writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {readNative, scene} from './toast-stack-frames.mjs';
import {checkCard, checkRetentionTimes, indexFrames, validateAssets} from './toast-stack-validation.mjs';

const fixture = fileURLToPath(new URL('.', import.meta.url));
const references = resolve(process.env.NOTIFICATIONS_REFERENCE_DIR ?? fixture);
const {PNG} = createRequire(join(references, 'package.json'))('pngjs');
const [browserDir, nativeDir] = process.argv.slice(2);
assert(browserDir && nativeDir && process.argv.length === 4,
  'Usage: node reference/compare-toast-retention.mjs BROWSER_DIRECTORY NATIVE_DIRECTORY');

const reference = JSON.parse(await readFile(join(browserDir, 'stack-retention.json'), 'utf8'));
assert.deepEqual(reference.samples, [0, 120, 260, 400]);
const modes = ['normal', 'reduced'];
const operations = {
  remove: ['remove'], replace: ['remove', 'replacement'], arrival: ['arrival'],
  repeat: ['arrival', 'remove', 'replacement'],
};
const rows = { 'remove-remove': 2, 'replace-remove': 2, 'replace-replacement': 3,
  'arrival-arrival': 4, 'repeat-arrival': 4, 'repeat-remove': 3, 'repeat-replacement': 4 };
const nativePlan = new Map();
const browserPlan = new Map();
const episodes = [];
for (const mode of modes) {
  for (const [scenario, names] of Object.entries(operations)) {
    const timeline = reference.scenarios[mode][scenario];
    assert.deepEqual(timeline.map(step => step.operation), names);
    for (const step of timeline) {
      assert.equal(step.before.time, 120);
      assert.deepEqual(step.after.map(sample => sample.time), reference.samples);
      const prefix = [mode, scenario, step.operation].join('-');
      episodes.push(prefix);
      for (const plan of [nativePlan, browserPlan]) {
        plan.set(prefix + '-before-120', 120);
        for (const ms of reference.samples) plan.set(prefix + '-' + ms, ms);
      }
      nativePlan.set(prefix + '-520', 520);
    }
  }
}
const frames = indexFrames(await readFile(join(nativeDir, 'frames.tsv'), 'utf8'), nativePlan);
for (const prefix of episodes) checkRetentionTimes(frames, prefix);
validateAssets(await readdir(browserDir), '.png', browserPlan);
validateAssets(await readdir(nativeDir), '.rgba', nativePlan);
const pngDir = join(nativeDir, 'png');
await mkdir(pngDir, {recursive: true});
const captures = {};
for (const [name, frame] of frames) {
  const native = readNative(await readFile(join(nativeDir, name + '.rgba')));
  assert.deepEqual([native.width, native.height], reference.reference.viewport);
  const browser = browserPlan.has(name) ? PNG.sync.read(await readFile(join(browserDir, name + '.png'))) : null;
  if (browser) assert.deepEqual([browser.width, browser.height], reference.reference.viewport);
  captures[name] = {...frame, native: scene(native), browser: browser && scene(browser)};
  await writeFile(join(pngDir, name + '.png'), PNG.sync.write(native));
}

const box = (cards, color) => cards[color]?.box ?? null;
const geometry = card => [card.x, card.y, card.width, card.height];
const colorFor = message => ({'Changes saved': 'lead', 'Second message': 'middle', 'Older message': 'old'})[message];
const measurements = {};
for (const mode of modes) {
  for (const scenario of Object.keys(operations)) {
    for (const step of reference.scenarios[mode][scenario]) {
      const episode = scenario + '-' + step.operation;
      const prefix = mode + '-' + episode;
      const at = (ms, source = 'native') => captures[prefix + '-' + ms][source].cards;
      const end = captures[prefix + '-520'];
      assert.equal(end.rows, rows[episode]);
      assert.equal(end.expanded, scenario !== 'remove');
      assert(end.focusWithin);
      for (const ms of [0, 120, 260, 400, 520]) assert.equal(captures[prefix + '-' + ms].actions, 0);
      const result = measurements[prefix] = {};
      for (const card of step.after.at(-1).boxes) {
        const color = colorFor(card.message);
        // The repeated replacement and the surviving middle row share green.
        // An aggregate color mask cannot assign those two shapes to keys.
        if (color && !(episode === 'repeat-replacement' && color === 'middle')) {
          checkCard(box(at(520), color), [geometry(card)], [14, 4, 24, 7], prefix + ' settled ' + card.message);
        }
      }
      if (step.removed.length) {
        const card = step.removed[0];
        const color = colorFor(card.message);
        assert(color, prefix + ' needs a distinctive outgoing color');
        const start = geometry(card);
        const times = [0, 120, 260];
        const early = times.map(ms => box(at(ms), color)).filter(Boolean);
        const browser = times.map(ms => box(at(ms, 'browser'), color)).filter(Boolean);
        assert(early.some(bounds => bounds[2] >= card.width / 2 && bounds[3] >= 12), prefix + ' outgoing paint missing');
        assert(browser.length, prefix + ' browser outgoing paint missing');
        const old = early.find(bounds => bounds[2] >= card.width / 2 && bounds[3] >= 12);
        const allowed = mode === 'reduced' ? [18, 13, 48, card.height] : [18, 20, 48, card.height];
        const prior = captures[prefix + '-before-120'].native.cards[color]?.box;
        const initial = scenario === 'repeat'
          ? reference.scenarios[mode].repeat[0].before.boxes.find(item => item.message === card.message) : null;
        const coalesced = initial && prior && Math.abs(prior[1] - initial.y) <= 12
          && Math.abs(old[1] - initial.y) < Math.abs(old[1] - start[1]);
        const source = coalesced ? geometry(initial) : start;
        // Bottom placement slides a departing card by its full height plus the pinned 12 px inset.
        const edge = [source[0], source[1] + source[3] + 12, source[2], source[3]];
        const positions = mode === 'reduced' ? [source] : [source, edge, ...browser];
        checkCard(old, positions, allowed, prefix + ' outgoing ' + card.message);
        if (mode === 'normal') {
          assert(early.some(bounds => bounds[1] > source[1] + 8 && bounds[1] <= edge[1] + 10),
            prefix + ' missing outward travel');
        }
        assert.equal(box(at(520), color), null, prefix + ' outgoing paint lingered');
        result.removed = {message: card.message, buttons: card.buttons, browserSource: start, nativeSource: source,
          coalesced: Boolean(coalesced), precedingNativePaint: prior,
          early: times.map(ms => ({elapsedMs: captures[prefix + '-' + ms].elapsedMs, box: box(at(ms), color)}))};
      } else if (step.operation === 'arrival') {
        const before = step.before.boxes.find(card => card.message === 'Changes saved');
        const after = step.after.at(-1).boxes.find(card => card.message === 'Changes saved');
        const early = [0, 120, 260].map(ms => box(at(ms), 'lead')).filter(Boolean);
        if (mode === 'normal') {
          assert(early.some(bounds => bounds[1] > after.y + 5 && bounds[1] < before.y - 5),
            prefix + ' surviving lead did not interpolate between rows');
        } else {
          assert(early.some(bounds => bounds[1] + bounds[3] >= before.y + before.height - 10),
            prefix + ' missing the previous static row paint');
        }
        result.survivingLead = {from: geometry(before), to: geometry(after), early};
      } else {
        const stale = scenario === 'repeat' ? 'lead' : 'middle';
        assert.equal(box(at(120), stale), null, prefix + ' resurrected the previous removed toast');
        result.retiredPrevious = stale;
      }
    }
  }
}
await writeFile(join(nativeDir, 'retention-comparison.json'), JSON.stringify({
  reference: reference.reference, captures, measurements,
}, null, 2) + '\n');
console.log('Compared ' + frames.size + ' native retained-paint frames across both motion preferences.');
