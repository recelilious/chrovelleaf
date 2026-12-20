import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile, writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const {PNG} = createRequire(join(resolve(process.env.TRANSFER_REFERENCE_DIR ?? here), 'package.json'))('pngjs');
const [browser, stock, candidate, destination, stockExecutable, candidateExecutable, mode] = process.argv.slice(2);
assert(candidateExecutable && (process.argv.length === 8 || (process.argv.length === 9 && mode === '--self-test')),
  'Usage: node reference/compare-dragpreview-multiline.mjs browser-dir stock-dir candidate-dir report.json stock-executable candidate-executable [--self-test]');

const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const browserReport = JSON.parse(await readFile(join(browser, 'browser.json'), 'utf8'));
const upstreams = JSON.parse(await readFile(join(here, '../research/upstreams.json'), 'utf8'));
assert.equal(browserReport.s2, upstreams.s2.commit, 'reference source revision');
assert.match(browserReport.chromium, /^141\./, 'reference browser revision');
assert(typeof browserReport.font === 'string' && browserReport.font.length > 0, 'reference font');
const caseNames = (await readFile(join(here, '../examples/transfer/ui/preview-multiline.txt'), 'utf8'))
  .trim().split(/\r?\n/).map(line => line.split('|')[0]);
assert.equal(caseNames.length, 16, 'fixture case count');
assert.equal(new Set(caseNames).size, caseNames.length, 'unique fixture case names');
const configurations = [];
for (const scale of [1, 1.25]) for (const theme of ['light', 'dark']) {
  for (const density of ['fine', 'coarse']) for (const direction of ['ltr', 'rtl']) {
    configurations.push(scale + '-' + [theme, density, direction].join('-'));
  }
}

function checkConfigurations(keys, label) {
  assert.deepEqual([...keys].sort(), [...configurations].sort(), label + ' configuration matrix');
}

function checkCases(cases, label) {
  assert.deepEqual(cases.map(sample => sample.name), caseNames, label + ' case order');
}

function checkNativeManifest(manifest, executableSha, label) {
  assert.equal(manifest.font, browserReport.font, label + ' font');
  assert(['win32', 'linux'].includes(manifest.platform), label + ' platform');
  assert.equal(manifest.binarySha256, executableSha, label + ' executable SHA-256');
  checkConfigurations(manifest.entries.map(({name, scale}) => scale + '-' + name), label);
  for (const {name, scale, basename} of manifest.entries) {
    assert.equal(basename, scale + '-' + name + '.rgba', label + ' raster association');
  }
}

async function nativeManifest(directory, executable, label) {
  const manifest = JSON.parse(await readFile(join(directory, 'native.json'), 'utf8'));
  const executableBytes = await readFile(executable);
  const magic = executableBytes.subarray(0, 4);
  const format = magic.subarray(0, 2).toString() === 'MZ' ? 'win32' :
    magic.equals(Buffer.from([0x7f, 0x45, 0x4c, 0x46])) ? 'linux' : null;
  assert.equal(format, manifest.platform, label + ' executable platform');
  const executableSha = hash(executableBytes);
  checkNativeManifest(manifest, executableSha, label);
  if (mode) {
    assert.throws(() => checkNativeManifest({...manifest, font: 'Substituted'}, executableSha, label), /font/);
    assert.throws(() => checkNativeManifest(manifest, '0'.repeat(64), label), /executable SHA-256/);
    assert.throws(() => checkNativeManifest({...manifest, entries: Array(16).fill(manifest.entries[0])},
      executableSha, label), /configuration matrix/);
  }
  return {platform: manifest.platform, binarySha256: manifest.binarySha256, frames: {}};
}

function recordFrame(frames, base, raw) {
  const sha = hash(raw);
  assert(!Object.values(frames).includes(sha), base + ' duplicate raster');
  frames[base] = sha;
}
async function nativeCapture(directory, base, scale, phase) {
  const raw = await readFile(join(directory, base + '.rgba'));
  recordFrame(phase.frames, base, raw);
  const first = raw.indexOf(10), second = raw.indexOf(10, first + 1);
  const [width, height, actualScale] = raw.subarray(0, first).toString().split(' ').map(Number);
  assert.equal(actualScale, scale, base);
  const heights = JSON.parse(raw.subarray(first + 1, second).toString());
  assert.equal(heights.length, caseNames.length, base);
  assert(heights.every(height => height > 0), base + ' missing native layout measurement');
  const data = raw.subarray(second + 1);
  assert.equal(data.length, width * height * 4, base);
  await writeFile(join(directory, base + '.png'), PNG.sync.write({width, height, data}));
  return {width, height, heights, data};
}

function inkBands(image, sample, slot, scale, dark) {
  const {front, badge} = sample;
  const x = badge && sample.direction === 'rtl' ? badge.x + badge.width + 3 : front.x + 8;
  const end = badge && sample.direction === 'ltr' ? badge.x - 3 : front.x + front.width - 8;
  const origin = Math.round(front.y * scale);
  // Partition the slot between reference line centers. A detached accent
  // contributes to the same line as its stem, and the median is measured
  // from pixels in each individual renderer.
  return slot.lines.map(({y, height}) => {
    const start = Math.round((y + (height - slot.lineHeight) / 2) * scale);
    const stop = Math.round((y + (height + slot.lineHeight) / 2) * scale);
    const rows = [];
    const columns = new Set();
    let pixels = 0;
    let left = image.width, right = -1;
    for (let row = start; row < stop; row++) {
      let ink = 0;
      for (let column = Math.ceil(x * scale); column < Math.floor(end * scale); column++) {
        const p = (row * image.width + column) * 4;
        const [r, g, b] = image.data.subarray(p, p + 3);
        if (dark ? Math.min(r, g, b) < 155 : Math.max(r, g, b) > 140) continue;
        ink++;
        columns.add(column);
        left = Math.min(left, column);
        right = Math.max(right, column);
      }
      if (ink) rows.push({row: row - origin, ink});
      pixels += ink;
    }
    if (!rows.length) return null;
    let remaining = (pixels + 1) / 2;
    const median = rows.find(row => (remaining -= row.ink) <= 0).row;
    return {top: rows[0].row, bottom: rows.at(-1).row, median, left, right, columns: columns.size, occupiedRows: rows.length, pixels};
  });
}

function compareSlot(web, before, after, sample, slot, scale, dark, label) {
  const browserBands = inkBands(web, sample, slot, scale, dark);
  const stockBands = inkBands(before, sample, slot, scale, dark);
  const candidateBands = inkBands(after, sample, slot, scale, dark);
  const lineOffsets = candidateBands.map((ink, i) => {
    const key = label + '/' + slot.name + '/line-' + (i + 1);
    const expected = browserBands[i];
    assert(expected && ink, key + ' painted line missing');
    const sameText = expected.right - expected.left + 1;
    const edgeTolerance = Math.max(Math.ceil(5 * scale), Math.ceil(sameText * .04));
    assert(Math.abs(ink.left - expected.left) <= edgeTolerance &&
      Math.abs(ink.right - expected.right) <= edgeTolerance, key + ' ink edges');
    // Raster thresholds differ between Slint and Chromium antialiasing.
    // Require body in both axes while allowing the measured coverage variation.
    assert(ink.pixels >= expected.pixels * .55 && ink.pixels <= expected.pixels * 3.5
      && ink.occupiedRows >= Math.max(4, expected.occupiedRows * .65),
      key + ' foreground pixels');
    assert(ink.columns >= expected.columns * .75 && ink.columns <= expected.columns * 2.2,
      key + ' ink coverage');
    const anchor = ink.median - expected.median;
    const advance = (ink.median - candidateBands[0].median) - (expected.median - browserBands[0].median);
    assert(Math.abs(anchor) <= 2, key + ' absolute ink row');
    assert(Math.abs(advance) <= 2, key + ' accumulated advance');
    return {anchor, advance};
  });
  return {name: slot.name, browserBands, stockBands, candidateBands, lineOffsets};
}

function sameFront(before, after, front, scale) {
  const left = Math.round(front.x * scale);
  const right = Math.round((front.x + front.width) * scale);
  for (let row = Math.round(front.y * scale); row < Math.round((front.y + front.height) * scale); row++) {
    const start = (row * before.width + left) * 4;
    const end = (row * before.width + right) * 4;
    if (!before.data.subarray(start, end).equals(after.data.subarray(start, end))) return false;
  }
  return true;
}

function siblingRow(image, sample, scale) {
  const {marker, host} = sample;
  for (let y = Math.round(host.y * scale); y < Math.round((host.y + 180) * scale); y++) {
    for (let x = Math.ceil(marker.x * scale); x < Math.floor((marker.x + marker.width) * scale); x++) {
      const p = (y * image.width + x) * 4;
      const [r, g, b] = image.data.subarray(p, p + 3);
      if (r - g > 30 && r - b > 10) return y;
    }
  }
  assert.fail(sample.name + ' following sibling marker missing');
}

function rejectCorruptRasters(web, stockImage, image, sample) {
  const [label, description] = sample.slots;
  const clear = (altered, line, pitch, left, right) => {
    const first = Math.round(line.y + (line.height - pitch) / 2);
    const stop = Math.round(line.y + (line.height + pitch) / 2);
    const bg = (Math.round(sample.front.y + 5) * image.width + Math.round(sample.front.x + 40)) * 4;
    const color = image.data.subarray(bg, bg + 4);
    for (let y = first; y < stop; y++) for (let x = left; x <= right; x++) {
      color.copy(altered.data, (y * image.width + x) * 4);
    }
  };
  const corrupt = () => ({...image, data: Buffer.from(image.data)});
  const ink = inkBands(image, sample, label, 1, false)[0];
  const missing = corrupt();
  clear(missing, label.lines[0], label.lineHeight, ink.left, ink.right);
  assert.throws(() => compareSlot(web, stockImage, missing, sample, label, 1, false, 'missing ID'),
    /painted line missing/);

  const first = inkBands(image, sample, description, 1, false)[0];
  const clipped = corrupt();
  clear(clipped, description.lines[0], description.lineHeight, first.right - 23, first.right);
  assert.throws(() => compareSlot(web, stockImage, clipped, sample, description, 1, false, 'clipped word'),
    /ink edges|ink coverage/);

  const line = corrupt();
  clear(line, description.lines[0], description.lineHeight, first.left, first.right);
  const origin = Math.round(sample.front.y);
  for (let x = first.left; x <= first.right; x++) {
    const p = ((origin + first.median) * image.width + x) * 4;
    line.data.set([80, 80, 80, 255], p);
  }
  assert.throws(() => compareSlot(web, stockImage, line, sample, description, 1, false, 'thin line'),
    /foreground pixels/);
}

checkConfigurations(browserReport.reports.map(({name, dpr}) => dpr + '-' + name), 'browser');
const stockPhase = await nativeManifest(stock, stockExecutable, 'stock');
const candidatePhase = await nativeManifest(candidate, candidateExecutable, 'candidate');
assert.equal(stockPhase.platform, candidatePhase.platform, 'native platform');
assert.notEqual(stockPhase.binarySha256, candidatePhase.binarySha256, 'same stock and candidate executable');

if (mode) {
  assert.throws(() => checkConfigurations(Array(16).fill(configurations[0]), 'repeated stages'),
    /configuration matrix/);
  assert.throws(() => checkCases(Array(16).fill({name: caseNames[0]}), 'repeated cases'),
    /case order/);
  const frames = {};
  recordFrame(frames, configurations[0], Buffer.from('copied image'));
  assert.throws(() => recordFrame(frames, configurations[1], Buffer.from('copied image')), /duplicate raster/);
}
const results = [];
const browserFrames = {};
for (const {name, dpr, cases, coarse, fineHover} of browserReport.reports) {
  checkCases(cases, name);
  const base = dpr + '-' + name;
  const bytes = await readFile(join(browser, base + '.png'));
  recordFrame(browserFrames, base, bytes);
  const web = PNG.sync.read(bytes);
  const before = await nativeCapture(stock, base, dpr, stockPhase);
  const after = await nativeCapture(candidate, base, dpr, candidatePhase);
  assert.deepEqual([before.width, before.height, after.width, after.height],
    [web.width, web.height, web.width, web.height]);
  const [theme, density, direction] = name.split('-');
  assert.equal(coarse, density === 'coarse', base);
  assert.equal(fineHover, density === 'fine', base);
  for (const [i, sample] of cases.entries()) {
    const label = base + '/' + sample.name;
    assert.equal(sample.direction, direction, label);
    assert.deepEqual(sample.slots.map(slot => slot.name),
      sample.description ? ['label', 'description'] : ['label'], label);
    assert.deepEqual(sample.slots.map(slot => slot.lines.length),
      sample.description ? [sample.lines, sample.descriptionLines] : [sample.lines], label);
    const beforeHeight = before.heights[i], afterHeight = after.heights[i];
    const browserSibling = siblingRow(web, sample, dpr);
    const stockSibling = siblingRow(before, sample, dpr);
    const candidateSibling = siblingRow(after, sample, dpr);
    assert.equal(afterHeight, sample.front.height, label + ' preferred height');
    assert(Math.abs(candidateSibling - browserSibling) <= 1, label + ' sibling raster');
    const singleLine = sample.slots.every(slot => slot.lines.length === 1);
    const singleLineUnchanged = singleLine ? sameFront(before, after, sample.front, dpr) : null;
    if (singleLine) assert(singleLineUnchanged, label + ' stock single-line pixels');
    const slotResults = sample.slots.map(slot =>
      compareSlot(web, before, after, sample, slot, dpr, theme === 'dark', label));
    if (mode && base === '1-light-fine-ltr' && sample.name === 'glyph-description-11') {
      rejectCorruptRasters(web, before, after, sample);
    }
    results.push({name, dpr, sample, beforeHeight, afterHeight, browserSibling, stockSibling,
      candidateSibling, slotResults, singleLineUnchanged});
  }
}
await writeFile(destination, JSON.stringify({reference: browserReport.s2, chromium: browserReport.chromium,
  font: browserReport.font, browserFrames, stock: stockPhase, candidate: candidatePhase,
  negativeChecks: mode ? ['configuration', 'case order', 'duplicate raster', 'font', 'executable',
    'missing ID', 'clipped word', 'thin line'] : [], results}, null, 2) + '\n');
console.log('Verified ' + results.length + ' multiline geometry and raster cases' +
  (mode ? ' and rejected repeated stages/cases, font or executable substitutions, missing ID, clipped word, and thin-line mutations' : ''));
