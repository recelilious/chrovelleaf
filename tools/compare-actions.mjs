import assert from 'node:assert/strict';
import {readFile, writeFile} from 'node:fs/promises';
import {basename, join, resolve} from 'node:path';

const [browserFile, ...platformDirs] = process.argv.slice(2);
assert(browserFile && platformDirs.length,
  'Usage: node tools/compare-actions.mjs <browser.json> <native-platform-directory> [...]');
const json = async path => JSON.parse(await readFile(path, 'utf8'));
const browser = await json(browserFile);
assert.deepEqual(browser.s2, (await json(new URL('../research/upstreams.json', import.meta.url))).s2);

async function frame(directory, name) {
  const data = await readFile(join(directory, name + '.rgba'));
  const body = data.indexOf(10) + 1;
  const [width, height, scale] = data.toString('ascii', 0, body - 1).split(' ').map(Number);
  assert.equal(data.byteLength - body, width * height * 4, name + ' bitmap length');
  assert(scale > 0);
  return {
    width, height, scale,
    pixel(x, y) {
      const offset = body + (Math.round(y * scale) * width + Math.round(x * scale)) * 4;
      return Array.from(data.subarray(offset, offset + 4));
    }
  };
}

// Probe the middle of each painted face above the text baseline. Typography and
// antialiased corners are intentionally outside these flat-color assertions.
const probes = [
  ['action idle', 'idle', 'action-M', 'fill', 55, 24],
  ['action hover', 'hover', 'action-M', 'fill', 55, 24],
  ['action pressed', 'down', 'action-M', 'fill', 55, 25],
  ['action focus', 'focus', 'action-M', 'above', 55, 17],
  ['action disabled', 'disabled', 'action-disabled', 'fill', 55, 24, 'idle'],
  ['action static white', 'idle', 'action-static', 'fill', 236, 24],
  ['toggle idle', 'idle', 'toggle', 'fill', 55, 94],
  ['toggle selected', 'selected', 'toggle-selected', 'fill', 55, 94, 'idle'],
  ['toggle emphasized', 'idle', 'toggle-emphasized', 'fill', 145, 94],
  ['link button idle', 'idle', 'link-button', 'fill', 310, 94],
  ['link button disabled', 'idle', 'link-disabled', 'fill', 404, 94],
  ['button group horizontal', 'idle', 'cancel', 'fill', 385, 219],
  ['button group stacked link', 'overflow', 'continue', 'fill', 388, 263],
  ['segment indicator', 'segment', 'many', 'fill', 257, 220],
  ['action bar count', 'idle', 'bar', 'fill', 420, 314],
  ['action bar all', 'all', 'bar', 'fill', 420, 314],
];

const summary = {browser: browser.browser, profile: browser.profile, platforms: {}};
let failed = 0;
for (const platform of platformDirs) {
  const result = summary.platforms[basename(resolve(platform))] = {};
  for (const [scheme, evidence] of Object.entries(browser.schemes)) {
    const images = new Map();
    const rows = result[scheme] = [];
    for (const [description, nativeFrame, id, point, x, y, referenceFrame = nativeFrame] of probes) {
      if (!images.has(nativeFrame)) images.set(nativeFrame, await frame(join(platform, scheme), nativeFrame));
      const image = images.get(nativeFrame);
      const expected = evidence.pixels[referenceFrame][id][point];
      const actual = image.pixel(x, y);
      const error = Math.max(...actual.map((channel, index) => Math.abs(channel - expected[index])));
      rows.push({description, expected, actual, maxChannelError: error, scale: image.scale});
      if (error > 3) failed++;
    }
  }
}
const report = join(resolve(browserFile, '..'), 'native-comparison.json');
await writeFile(report, JSON.stringify(summary, null, 2) + '\n');
if (failed) {
  for (const [platform, schemes] of Object.entries(summary.platforms)) {
    for (const [scheme, rows] of Object.entries(schemes)) {
      for (const row of rows.filter(row => row.maxChannelError > 3)) {
        console.error(platform, scheme, row.description, 'expected', row.expected, 'observed', row.actual);
      }
    }
  }
}
console.log(`${probes.length * 2 * platformDirs.length - failed} matched, ${failed} differed. ${report}`);
process.exitCode = Number(failed > 0);
