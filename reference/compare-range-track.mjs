// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {cases, expectedRows} from './range-track.mjs';

const [browserFile, nativeFile, ...rest] = process.argv.slice(2);
assert(browserFile && nativeFile && !rest.length,
  'Usage: node reference/compare-range-track.mjs <browser JSON> <native TSV>');
const file = path => readFile(path, 'utf8');
const {s2} = JSON.parse(await file(new URL('../research/upstreams.json', import.meta.url)));
const browser = JSON.parse(await file(browserFile));
assert.deepEqual(browser.reference, {version: s2.version, commit: s2.commit, chromium: '141.0.7390.37'});
const horizontal = cases.filter(({axis}) => axis !== 'vertical');
assert.deepEqual(browser.rows, horizontal.flatMap(expectedRows), 'Complete ordered S2 checkpoints');
const native = (await file(nativeFile)).trimEnd().split(/\r?\n/).map(line => {
  const columns = line.split('\t');
  assert.equal(columns.length, 5, 'Native range-track columns');
  const [id, phase, owner, range, events] = columns;
  return {id, phase, owner, range: range.split(',').map(Number), events: events ? events.split(';').map(event => {
    const [kind, values] = event.split(':');
    return [kind, ...values.split(',').map(Number)];
  }) : []};
});
const nativeHorizontal = native.filter(({id}) => horizontal.some(test => test.id === id));
assert.deepEqual(nativeHorizontal, browser.rows, 'Horizontal native and S2 results');
assert.deepEqual(native, cases.flatMap(expectedRows), 'Complete ordered native checkpoints including vertical');
console.log(`Matched ${browser.rows.length} S2 and ${native.length - browser.rows.length} native vertical checkpoints`);
