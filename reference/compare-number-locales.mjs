// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {cases, phases} from './number-locales.mjs';

const files = process.argv.slice(2);
assert(files.length >= 2, 'Usage: node reference/compare-number-locales.mjs <browser JSON> <native TSV> [...]');
const reference = JSON.parse(await readFile(files[0], 'utf8'));
const {s2, numericCurrency} = JSON.parse(await readFile(new URL('../research/upstreams.json', import.meta.url), 'utf8'));
assert.deepEqual(reference.reference, {version: s2.version, commit: s2.commit, chromium: numericCurrency.chromiumVersion,
  ambientLocale: numericCurrency.chromiumLocale});
const order = cases.flatMap(({id}) => phases.map(phase => ({id, phase})));
const ids = rows => rows.map(({id, phase}) => ({id, phase}));
assert.deepEqual(ids(reference.rows), order, 'Incomplete or out-of-order browser checkpoints');

const readNative = async file => (await readFile(file, 'utf8')).trimEnd().split(/\r?\n/).map(line => {
  const fields = line.split('\t');
  assert.equal(fields.length, 8, line);
  const [id, phase, text, model, events, focused, slider, range] = fields;
  assert(Number.isFinite(Number(model)) && model !== '' && ['true', 'false'].includes(focused), line);
  const callbacks = events === '' ? [] : events.split(',').map(Number);
  assert(callbacks.every(Number.isFinite), line);
  return {id: Number(id), phase, text, model: Number(model), events: callbacks,
    focused: focused === 'true', slider, range};
});

for (const file of files.slice(1)) {
  const actual = await readNative(file);
  assert.deepEqual(ids(actual), order, file + ' has incomplete or out-of-order native checkpoints');
  const differences = Object.groupBy(reference.rows.flatMap((expected, index) => {
    const fields = ['text', 'model', 'events', 'focused', 'slider', 'range'].filter(key =>
      JSON.stringify(expected[key]) !== JSON.stringify(actual[index][key]));
    return fields.map(field => ({
      field, locale: cases[expected.id].locale, grouping: cases[expected.id].grouping, phase: expected.phase,
      expected: expected[field], actual: actual[index][field]
    }));
  }), difference => difference.field);
  for (const [field, rows] of Object.entries(differences)) {
    console.error(field + ' differences: ' + rows.length);
    for (const row of rows.slice(0, 30)) console.error(JSON.stringify(row));
  }
  if (Object.keys(differences).length) process.exitCode = 1;
  else console.log(file + ': ' + order.length + ' matched checkpoints across ' + cases.length + ' cases');
}
