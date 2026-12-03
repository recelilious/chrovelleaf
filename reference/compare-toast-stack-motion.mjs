import assert from 'node:assert/strict';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const fixture = fileURLToPath(new URL('.', import.meta.url));
const references = resolve(process.env.NOTIFICATIONS_REFERENCE_DIR ?? fixture);
const {PNG} = createRequire(join(references, 'package.json'))('pngjs');
const [browserDir, nativeDir] = process.argv.slice(2);
assert(browserDir && nativeDir && process.argv.length === 4,
  'Usage: node reference/compare-toast-stack-motion.mjs BROWSER_CAPTURE_DIRECTORY NATIVE_CAPTURE_DIRECTORY');
const reference = JSON.parse(await readFile(join(browserDir, 'stack-motion.json'), 'utf8'));
const [, ...frames] = (await readFile(join(nativeDir, 'frames.tsv'), 'utf8')).trim().split(/\r?\n/);
const pngDir = join(nativeDir, 'png');
await mkdir(pngDir, {recursive: true});

function readNative(bytes) {
  const header = bytes.indexOf(10);
  const [width, height] = bytes.subarray(0, header).toString().trim().split(' ').map(Number);
  assert(width > 0 && height > 0 && bytes.length === header + 1 + width * height * 4);
  return {width, height, data: bytes.subarray(header + 1)};
}

function scene(image) {
  return {
    backdrop: Array.from(image.data.subarray(4 * (300 * image.width + 20), 4 * (300 * image.width + 20) + 3)),
    cards: geometry(image),
  };
}

function geometry(image) {
  const colors = Object.fromEntries(['lead', 'middle', 'old'].map(
    key => [key, {left: Infinity, top: Infinity, right: -1, bottom: -1, count: 0}],
  ));
  for (let y = Math.floor(image.height * 0.4); y < image.height; y++) {
    for (let x = Math.floor(image.width * 0.32); x < Math.ceil(image.width * 0.68); x++) {
      const i = 4 * (y * image.width + x);
      const r = image.data[i];
      const g = image.data[i + 1];
      const b = image.data[i + 2];
      const key = b > r + 25 && b > g + 16 ? 'lead'
        : g > r + 25 && g > b + 12 ? 'middle'
          : r > g + 25 && r > b + 25 ? 'old' : null;
      if (!key) continue;
      const bounds = colors[key];
      bounds.left = Math.min(bounds.left, x);
      bounds.top = Math.min(bounds.top, y);
      bounds.right = Math.max(bounds.right, x);
      bounds.bottom = Math.max(bounds.bottom, y);
      bounds.count++;
    }
  }
  return Object.fromEntries(Object.entries(colors).map(([key, {left, top, right, bottom, count}]) =>
    [key, count >= 20 ? {box: [left, top, right - left + 1, bottom - top + 1], pixels: count} : null]));
}

async function browserGeometry(name) {
  try {
    return scene(PNG.sync.read(await readFile(join(browserDir, name + '.png'))));
  } catch (error) {
    if (error.code !== 'ENOENT' || !/-(?:arrival|dismissal|reversal)-(100|300)$/.test(name)) throw error;
    return null;
  }
}

const captures = {};
for (const frame of frames) {
  const [name, requested, elapsed, expanded, focused, focusedKey, rows, actions] = frame.split('\t');
  const native = readNative(await readFile(join(nativeDir, name + '.rgba')));
  assert.deepEqual([native.width, native.height], reference.reference.viewport, name);
  await writeFile(join(pngDir, name + '.png'), PNG.sync.write(native));
  captures[name] = {
    requestedMs: Number(requested),
    elapsedMs: Number(elapsed),
    expanded: expanded === 'true',
    focusWithin: focused === 'true',
    focusedKey,
    rows: Number(rows),
    actions: Number(actions),
    browser: await browserGeometry(name),
    native: scene(native),
  };
}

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
  method: 'Flattened sRGB at 1320 × 600. Bounds enclose hue-qualified pixels, including translucent regions. Missing bounds indicate fewer than 20 qualifying pixels.',
  captures,
};
await writeFile(join(nativeDir, 'comparison.json'), JSON.stringify(result, null, 2) + '\n');
console.log('Compared ' + frames.length + ' native frames with available Chromium samples and checked the semantic and geometric endpoints.');
