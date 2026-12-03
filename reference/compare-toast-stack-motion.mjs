import assert from 'node:assert/strict';
import {mkdir, readdir, readFile, writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {capturePlan, checkStackGeometry, indexFrames, validateAssets, validateBrowserTrace} from './toast-stack-validation.mjs';
import {readNative, scene} from './toast-stack-frames.mjs';

const fixture = fileURLToPath(new URL('.', import.meta.url));
const references = resolve(process.env.NOTIFICATIONS_REFERENCE_DIR ?? fixture);
const {PNG} = createRequire(join(references, 'package.json'))('pngjs');
const [browserDir, nativeDir] = process.argv.slice(2);
assert(browserDir && nativeDir && process.argv.length === 4,
  'Usage: node reference/compare-toast-stack-motion.mjs BROWSER_CAPTURE_DIRECTORY NATIVE_CAPTURE_DIRECTORY');
const reference = JSON.parse(await readFile(join(browserDir, 'stack-motion.json'), 'utf8'));
validateBrowserTrace(reference);
const frames = indexFrames(await readFile(join(nativeDir, 'frames.tsv'), 'utf8'));
const browserPlan = capturePlan(true);
validateAssets(await readdir(browserDir), '.png', browserPlan);
validateAssets(await readdir(nativeDir), '.rgba', frames);
const pngDir = join(nativeDir, 'png');
await mkdir(pngDir, {recursive: true});

const captures = {};
for (const [name, frame] of frames) {
  const native = readNative(await readFile(join(nativeDir, name + '.rgba')));
  assert.deepEqual([native.width, native.height], reference.reference.viewport, name);
  await writeFile(join(pngDir, name + '.png'), PNG.sync.write(native));
  captures[name] = {
    ...frame,
    browser: browserPlan.has(name) ? scene(PNG.sync.read(await readFile(join(browserDir, name + '.png')))) : null,
    // The promoted green fills a card underneath the fading blue snapshot.
    native: scene(native, {mixedGreen: name === 'reduced-dismissal-200'}),
  };
}
checkStackGeometry(captures, reference);

for (const mode of ['normal', 'reduced']) {
  const settled = captures[mode + '-expand-600'];
  const collapsed = captures[mode + '-collapse-600'];
  const reversed = captures[mode + '-reversal-600'];
  const arrival = captures[mode + '-arrival-600'];
  const dismissal = captures[mode + '-dismissal-600'];
  assert(settled.expanded && settled.focusedKey === 'lead' && settled.focusWithin);
  assert(!collapsed.expanded && collapsed.focusedKey === '' && collapsed.focusWithin);
  assert(!reversed.expanded && reversed.focusedKey === '' && reversed.focusWithin);
  assert(arrival.expanded && arrival.rows === 4 && arrival.focusedKey === 'lead');
  assert(!dismissal.expanded && dismissal.rows === 2 && dismissal.focusedKey === '');
  for (const variant of ['browser', 'native']) {
    const {lead, middle, old} = settled[variant].cards;
    assert(settled[variant].backdrop[0] < collapsed[variant].backdrop[0], mode + ' ' + variant + ' scrim');
    assert(old.box[1] < middle.box[1] && middle.box[1] < lead.box[1], mode + ' ' + variant);
    assert(lead.box[3] < collapsed[variant].cards.lead.box[3], mode + ' ' + variant);
    assert(arrival[variant].cards.lead.box[1] < lead.box[1], mode + ' ' + variant + ' newest toast leads after arrival');
    assert(dismissal[variant].cards.middle.box[1] > middle.box[1], mode + ' ' + variant + ' next toast leads after dismissal');
  }
}

const result = {
  reference: reference.reference,
  method: 'Flattened sRGB at 1320 × 600. Bounds enclose hue-qualified pixels. The reduced dismissal midpoint also detects green through the outgoing blue blend. Missing bounds indicate fewer than 20 qualifying pixels.',
  captures,
};
await writeFile(join(nativeDir, 'comparison.json'), JSON.stringify(result, null, 2) + '\n');
console.log('Compared ' + frames.size + ' native frames with Chromium, including the width trajectory and interrupted geometry.');
