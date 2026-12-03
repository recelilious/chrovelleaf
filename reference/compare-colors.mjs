import assert from 'node:assert/strict';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const reference = fileURLToPath(new URL('.', import.meta.url));
const [browserArgument, nativeArgument, dependencyArgument = reference, ...selectedProfiles] = process.argv.slice(2);
assert(browserArgument && nativeArgument,
  'Usage: node reference/compare-colors.mjs <browser-directory> <native-directory> [dependency-directory] [profiles...]');
const browserDirectory = resolve(browserArgument);
const nativeDirectory = resolve(nativeArgument);
const load = createRequire(join(resolve(dependencyArgument), 'package.json'));
const {PNG} = load('pngjs');
const readJson = async path => JSON.parse(await readFile(path, 'utf8'));
const browser = await readJson(join(browserDirectory, 'browser.json'));
const upstreams = await readJson(new URL('../research/upstreams.json', import.meta.url));
assert.deepEqual(browser.upstream, upstreams.s2);
const fixtureProfiles = ['light', 'dark', 'rtl', 'disabled'];
const profiles = selectedProfiles.length ? selectedProfiles : fixtureProfiles;
assert(profiles.every(profile => fixtureProfiles.includes(profile)), 'Unknown color fixture profile');
assert.equal(new Set(profiles).size, profiles.length, 'Duplicate color fixture profile');

function pixel(image, x, y) {
  assert(x >= 0 && x < image.width && y >= 0 && y < image.height,
    `Pixel (${x}, ${y}) is outside ${image.width} × ${image.height}`);
  const offset = (y * image.width + x) * 4;
  return [...image.data.subarray(offset, offset + 4)];
}
function maximumDifference(first, second) {
  for (const channels of [first, second]) {
    assert(Array.isArray(channels) && channels.length === 4 && channels.every(Number.isFinite),
      'Expected three finite color channels and one alpha channel');
  }
  return Math.max(...first.map((value, index) => Math.abs(value - second[index])));
}
function tags(events) {
  return (events ?? []).map(({type, id}) => type + ':' + id);
}
async function readImage(directory, name) {
  const image = PNG.sync.read(await readFile(join(directory, name + '.png')));
  assert.deepEqual([image.width, image.height], [624, 470], name + ' fixture viewport');
  return image;
}
function comparePixel(report, name, x, y, upstream, native, tolerance) {
  const fromBrowser = pixel(upstream, x, y);
  const fromNative = pixel(native, x, y);
  const delta = maximumDifference(fromBrowser, fromNative);
  assert(delta <= tolerance, name + ' ' + JSON.stringify({fromBrowser, fromNative, delta, tolerance}));
  report[name] = {x, y, upstream: fromBrowser, native: fromNative, delta, tolerance};
}

const groups = {
  'area-outside': 'ColorArea', 'area-keys': 'ColorArea', 'area-host': 'ColorArea',
  'wheel-bottom': 'ColorWheel', 'wheel-center': 'ColorWheel', 'wheel-wrap': 'ColorWheel',
  'wheel-prepare-home': 'ColorWheel', 'wheel-home': 'ColorWheel',
  'wheel-prepare-end': 'ColorWheel', 'wheel-end': 'ColorWheel', 'wheel-at-zero': 'ColorWheel',
  'wheel-prepare-edge': 'ColorWheel', 'wheel-inner-edge': 'ColorWheel', 'wheel-outer-edge': 'ColorWheel',
  'wheel-inside-track': 'ColorWheel', 'wheel-host-maximum': 'ColorWheel',
  'wheel-end-at-maximum': 'ColorWheel', 'wheel-home-at-maximum': 'ColorWheel',
  'slider-quarter': 'ColorSlider', 'slider-keys': 'ColorSlider',
  'hex-carry': 'ColorField', 'hex-shorthand': 'ColorField', 'hex-incomplete': 'ColorField',
  'channel-commit': 'ColorField',
};
const fieldValues = {
  'hex-carry': '#000100',
  'hex-shorthand': '#AA33FF',
  'hex-incomplete': '#AA33FF',
  'channel-commit': '72\u00a0%',
};

const report = {};
for (const profile of profiles) {
  const upstream = browser.profiles[profile];
  assert(upstream, 'Missing browser profile ' + profile);
  const native = await readJson(join(nativeDirectory, profile + '.json'));
  const states = Object.keys(groups).filter(state => profile !== 'disabled' || !Object.hasOwn(fieldValues, state));
  if (profile !== 'disabled') states.push('picker-selected');
  for (const state of states) {
    assert(Object.hasOwn(upstream.values, state) && Object.hasOwn(native.values, state),
      `Missing ${profile} color state ${state}`);
    if (!Object.hasOwn(fieldValues, state)) {
      const browserKey = state === 'picker-selected' ? 'fields' : state;
      assert(Array.isArray(upstream.events[browserKey]) && Array.isArray(native.events[state]),
        `Missing ${profile} event sequence ${state}`);
    }
  }
  assert.equal(native.scale, 1);
  const testResult = report[profile] = {behavior: {}, pixels: {}, intentionalDifferences: {}};
  for (const [state, value] of Object.entries(fieldValues)) {
    const expected = profile === 'disabled' ? undefined : value;
    assert.equal(upstream.values[state], expected, `${profile} ColorField reference ${state}`);
    assert.equal(native.values[state], expected, `${profile} ColorField native ${state}`);
  }
  for (const [state, expected] of Object.entries(upstream.values)) {
    const observed = native.values[state];
    if (state === 'picker-selected') {
      assert.equal(expected, 1);
      assert.equal(observed, 'duplicate');
      testResult.intentionalDifferences[state] = {upstream: expected, native: observed};
      continue;
    }
    assert.deepEqual(observed, expected, profile + ' ' + state);
    const expectedEvents = upstream.events[state] ?? [];
    const actualEvents = native.events[state] ?? [];
    assert.deepEqual(tags(actualEvents), tags(expectedEvents), profile + ' ' + state + ' event order');
    expectedEvents.forEach((event, index) => {
      assert.equal(actualEvents[index].space, event.space, state + ' ' + event.type + ' space');
      assert(maximumDifference(actualEvents[index].value, event.channels) < 0.002,
        state + ' ' + event.type + ' channels: ' + JSON.stringify([actualEvents[index].value, event.channels]));
    });
    testResult.behavior[state] = {control: groups[state], value: observed, events: tags(actualEvents)};
  }
  if (profile !== 'disabled') {
    assert.deepEqual(tags(native.events['picker-selected']), tags(upstream.events.fields));
  }

  const upstreamImage = await readImage(browserDirectory, profile);
  const nativeImage = await readImage(nativeDirectory, profile);
  assert.deepEqual([nativeImage.width, nativeImage.height], [upstreamImage.width, upstreamImage.height]);
  const samples = [
    ['area upper quarter', 72, 80, 4], ['area center', 120, 128, 4], ['area lower quarter', 168, 176, 4],
    ['alpha track upper', 64, 283, 5], ['alpha track lower', 64, 291, 5], ['alpha next quadrant', 75, 291, 5],
    ['vertical lightness', 499, 80, 5],
    ['semitransparent gray tile', 260, 285, 3], ['semitransparent white tile', 268, 285, 3],
    ['transparent slash', 316, 296, 2],
    ['wheel center', 350, 128, 2], ['wheel north', 350, 44, 8], ['wheel south', 350, 212, 8],
    ['wheel east', 434, 128, 8], ['wheel west', 266, 128, 8],
  ];
  if (profile === 'light' || profile === 'dark') {
    samples.push(['selected outline', 489, 281, 2], ['selected swatch fill', 505, 296, 2]);
  }
  for (const [name, x, y, tolerance] of samples) {
    comparePixel(testResult.pixels, name, x, y, upstreamImage, nativeImage, tolerance);
  }
  if (profile !== 'disabled') {
    const upstreamDrag = await readImage(browserDirectory, profile + '-drag');
    const nativeDrag = await readImage(nativeDirectory, profile + '-drag');
    comparePixel(testResult.pixels, 'area drag thumb interior', 72, 80, upstreamDrag, nativeDrag, 2);
    comparePixel(testResult.pixels, 'area drag loupe interior', 72, 35, upstreamDrag, nativeDrag, 2);
    const upstreamKeys = await readImage(browserDirectory, profile + '-keyboard');
    const nativeKeys = await readImage(nativeDirectory, profile + '-keyboard');
    const maximumX = profile === 'rtl' ? 24 : 216;
    comparePixel(testResult.pixels, 'alpha keyboard thumb interior', maximumX, 292, upstreamKeys, nativeKeys, 2);
  }
}
await mkdir(nativeDirectory, {recursive: true});
await writeFile(join(nativeDirectory, 'comparison.json'), JSON.stringify(report, null, 2) + '\n');
console.log('Compared sampled color pixels and event sequences for ' + profiles.join(', '));
