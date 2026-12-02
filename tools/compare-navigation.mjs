import assert from 'node:assert/strict';
import {existsSync, readFileSync, writeFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {join, resolve} from 'node:path';

const [referenceDir, nativeDir, dependencies] = process.argv.slice(2).map(value => resolve(value));
assert(referenceDir && nativeDir && dependencies,
  'Usage: node tools/compare-navigation.mjs REFERENCE NATIVE REFERENCE_DEPENDENCIES');
const {PNG} = createRequire(join(dependencies, 'package.json'))('pngjs');
const read = path => JSON.parse(readFileSync(path, 'utf8'));
const reference = read(join(referenceDir, 'reference.json'));
assert.deepEqual(reference.upstream, read(new URL('../research/upstreams.json', import.meta.url)).s2);
const nativeFile = join(nativeDir, 'native.json');
const native = existsSync(nativeFile) ? read(nativeFile) : Object.assign({},
  ...Object.keys(reference.profiles).map(name => read(join(nativeDir, `native-${name}.json`))));
const referenceNarrow = reference.profiles.narrow;
const nativeNarrow = native.narrow.trace;

assert(referenceNarrow.currentCrumbRendered);
assert.deepEqual(referenceNarrow.menu, ['Documents', 'Shared', 'Reports', 'Summary']);
assert.equal(native.narrow.start.overflow, referenceNarrow.menu.length);
assert.equal(nativeNarrow.expanded.navFocus, referenceNarrow.expanded.focus.toLowerCase());
assert.equal(nativeNarrow.rail.panelWidth, referenceNarrow.rail.panel.width);
assert.equal(nativeNarrow.rail.navRows, referenceNarrow.rail.nav.length);
assert.equal(nativeNarrow.removed.tagFocus, referenceNarrow.removed.focus);
assert(referenceNarrow.tagKeys, 'Missing the pinned tag keyboard trace');
assert.deepEqual(nativeNarrow.tagKeys, referenceNarrow.tagKeys);
const labels = ['Standalone parts', 'Content', 'Activity', 'Auxiliary item'];
assert.deepEqual(referenceNarrow.sideParts.labels, labels);
assert.deepEqual(nativeNarrow.sideParts.labels, labels);
assert.deepEqual(referenceNarrow.sideParts.routes, ['#activity']);
assert.deepEqual(nativeNarrow.sideParts.routes, referenceNarrow.sideParts.routes,
  'Standalone SideNavItemLink navigation callback sequence');
const linkHeights = [referenceNarrow.sideParts.height, nativeNarrow.sideParts.height];
assert.deepEqual(linkHeights, [32, 32]);
const routed = nativeNarrow.events.find(([kind]) => kind === 'route');
assert(routed && referenceNarrow.route.events.some(([kind, target]) => kind === 'route' && target === `#${routed[1]}`));

const commonEvents = new Set(['expanded', 'panel', 'selected', 'removed']);
const nativeEvents = nativeNarrow.events.filter(([event]) => commonEvents.has(event))
  .map(([event, value]) => [event, event === 'panel' ? value === 'true' : value]);
assert.deepEqual(nativeEvents, referenceNarrow.removed.events.filter(([event]) => commonEvents.has(event)));
for (const [name, {start}] of Object.entries(native)) {
  const web = reference.profiles[name].start;
  assert.equal(start.panelWidth, web.panel.width, name);
  assert.equal(start.navRows - 1, web.nav.length, name); // Native placement count includes the header.
  assert.equal(start.visibleTags, web.tags.length, name);
  assert.equal(start.measuredTags, 5, name);
}

const states = [
  ...Object.keys(native).map(name => `${name}-idle`),
  'narrow-expanded', 'narrow-rail', 'narrow-selected', 'narrow-removed',
];
function pixels(path) { return PNG.sync.read(readFileSync(path)); }
function countDifferences(name) {
  const left = pixels(join(referenceDir, name + '.png'));
  const right = pixels(join(nativeDir, name + '.png'));
  assert.deepEqual([left.width, left.height], reference.viewport);
  assert.deepEqual([right.width, right.height], reference.viewport);
  let pixelsDifferent = 0;
  for (let i = 0; i < left.data.length; i += 4) {
    if (left.data[i] !== right.data[i] || left.data[i + 1] !== right.data[i + 1]
        || left.data[i + 2] !== right.data[i + 2]) pixelsDifferent++;
  }
  return pixelsDifferent;
}
const summary = {
  chromium: reference.version, logicalViewport: reference.viewport,
  states: Object.fromEntries(states.map(name => [name, {differentPixels: countDifferences(name)}])),
  browserLastCrumbRendered: Object.fromEntries(Object.entries(reference.profiles)
    .map(([name, trace]) => [name, trace.currentCrumbRendered])),
  commonEvents: nativeEvents,
  tagKeys: nativeNarrow.tagKeys,
  sideParts: {labels, linkHeights, routes: nativeNarrow.sideParts.routes},
};
writeFileSync(join(nativeDir, 'comparison.json'), JSON.stringify(summary, null, 2) + '\n');
console.log('Matched shared directional focus, navigation and tag events, rail width and profile counts. Recorded pixel differences.');
