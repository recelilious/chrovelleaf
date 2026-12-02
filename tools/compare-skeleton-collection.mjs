import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';

const [browserDirectory, ...nativeDirectories] = process.argv.slice(2);
assert(browserDirectory && nativeDirectories.length,
  'Usage: node tools/compare-skeleton-collection.mjs <browser-directory> <native-directory> [...]');
const read = path => JSON.parse(readFileSync(path, 'utf8'));
const browser = read(join(browserDirectory, 'skeleton-collection.json'));
assert.deepEqual(browser.s2, read(new URL('../research/upstreams.json', import.meta.url)).s2);
assert.deepEqual(browser.viewport, {width: 740, height: 550});
assert.equal(browser.dpr, 2);
assert.equal(browser.focusedDuringPending, 'grid');
assert.deepEqual(browser.collection, {skipped: true, pendingActivations: 0, readyFocus: true, readyActivations: 1});
for (const path of nativeDirectories) {
  assert.deepEqual(read(join(path, 'collection-part.json')), browser.collection, path);
}
console.log(`Compared the SkeletonCollection child outcome on ${nativeDirectories.length} native targets.`);
