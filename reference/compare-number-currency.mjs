// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {cases, phases, windowPhases} from './number-currency.mjs';

const [browserPath, nativeDirectory, flag, ...rest] = process.argv.slice(2);
assert(browserPath && nativeDirectory && (!flag || flag === '--window') && rest.length === 0,
  'Usage: node reference/compare-number-currency.mjs <browser JSON> <native directory> [--window]');

const read = path => readFile(path, 'utf8');
const {s2} = JSON.parse(await read(new URL('../research/upstreams.json', import.meta.url)));
const browser = JSON.parse(await read(browserPath));
assert.deepEqual(browser.reference, {version: s2.version, commit: s2.commit, chromium: '141.0.7390.37'});
const order = cases.flatMap(({id}) => phases(id).map(phase => [id, phase]));
assert.deepEqual(browser.rows.map(({id, phase}) => [id, phase]), order);
const rows = (await read(join(nativeDirectory, 'native-currency.tsv'))).trimEnd().split(/\r?\n/);
const expected = flag ? browser.rows.filter(({phase}) => windowPhases.includes(phase)) : browser.rows;
assert.equal(rows.length, expected.length);

const differences = [];
for (const [index, line] of rows.entries()) {
  const columns = line.split('\t');
  assert.equal(columns.length, 10);
  const [id, phase, text, model, events, slider, range, negative, mixed, near] = columns;
  const reference = expected[index];
  assert.deepEqual([id, phase], [reference.id, reference.phase]);
  assert(model && Number.isFinite(Number(model)), id + '/' + phase + ' native model');
  assert(events === '' || events.split(',').every(event => event && Number.isFinite(Number(event))),
    id + '/' + phase + ' native callbacks');
  const expectedState = {...reference, model: Math.fround(reference.model), events: reference.events.map(Math.fround)};
  const actualState = {text, model: Number(model), events: events ? events.split(',').map(Number) : [],
    slider, range, negative, mixed, near};
  for (const [property, actual] of Object.entries(actualState)) {
    if (JSON.stringify(actual) !== JSON.stringify(expectedState[property])) {
      differences.push({id, phase, property, expected: expectedState[property], actual});
    }
  }
}
const callbacks = await read(join(nativeDirectory, 'native-currency-callbacks.tsv'));
assert.equal(callbacks.replaceAll('\r\n', '\n'),
  'NumberField\tunits 1.125\tunits 7.125\t7.125\t1\nSlider\tslider 3\nRangeSlider\tcustom 3 / 7\n');
console.log(JSON.stringify({cases: cases.length, checkpoints: rows.length, differences}, null, 2));
assert.equal(differences.length, 0, 'Currency checkpoints must match the pinned S2 fixture');
