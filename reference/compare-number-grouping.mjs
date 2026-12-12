// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {isDeepStrictEqual} from 'node:util';
import {groupingCheckpoints} from './number-grouping.mjs';

const order = groupingCheckpoints();
const fieldChecks = {
  text: value => typeof value === 'string',
  model: Number.isFinite,
  events: value => Array.isArray(value) && value.every(Number.isFinite),
  focused: value => typeof value === 'boolean',
  slider: value => typeof value === 'string',
  range: value => typeof value === 'string',
};
const fields = Object.entries(fieldChecks);

function validateRows(rows, source) {
  assert(Array.isArray(rows), `${source}: expected a rows array`);
  assert.equal(rows.length, order.length, `${source}: expected ${order.length} ordered checkpoints`);
  for (const [index, {id, phase}] of order.entries()) {
    const row = rows[index];
    const location = `${source}: checkpoint ${index + 1} (${id}/${phase})`;
    assert(row && typeof row === 'object' && !Array.isArray(row), `${location}: expected a row object`);
    assert.equal(row.id, id, `${location}: unexpected case ID`);
    assert.equal(row.phase, phase, `${location}: unexpected phase`);
    for (const [name, valid] of fields) {
      assert(Object.hasOwn(row, name) && valid(row[name]), `${location}: missing or invalid ${name}`);
    }
  }
}

const decimal = /^-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?$/;

function numeric(token, location, field) {
  const value = Number(token);
  assert(decimal.test(token) && Number.isFinite(value), `${location}: invalid ${field} token ${JSON.stringify(token)}`);
  return value;
}

function parseNative(trace, path) {
  // Keep whitespace in the text columns, including the last field at EOF.
  return trace.replace(/\r?\n$/, '').split(/\r?\n/).map((line, index) => {
    const location = `${path}:${index + 1}`;
    const columns = line.split('\t');
    assert.equal(columns.length, 8, `${location}: expected 8 TSV columns`);
    const [id, phase, text, model, events, focused, slider, range] = columns;
    const caseId = Number(id);
    assert(Number.isSafeInteger(caseId) && String(caseId) === id, `${location}: invalid case ID`);
    assert(focused === 'true' || focused === 'false', `${location}: invalid focused token`);
    return {id: caseId, phase, text, model: numeric(model, location, 'model'),
      events: events === '' ? [] : events.split(',').map(token => numeric(token, location, 'events')),
      focused: focused === 'true', slider, range};
  });
}

const [browser, ...native] = process.argv.slice(2);
assert(browser && native.length, 'Usage: node reference/compare-number-grouping.mjs <browser JSON> <native TSV> [...]');
const {reference, rows} = JSON.parse(await readFile(browser, 'utf8'));
const {s2, numericCurrency} = JSON.parse(await readFile(new URL('../research/upstreams.json', import.meta.url), 'utf8'));
assert.deepEqual(reference, {version: s2.version, commit: s2.commit, chromium: numericCurrency.chromiumVersion,
  ambientLocale: numericCurrency.chromiumLocale});
validateRows(rows, browser);

for (const path of native) {
  const actual = parseNative(await readFile(path, 'utf8'), path);
  validateRows(actual, path);
  const differences = rows.flatMap((expected, index) => {
    return fields.flatMap(([key]) => isDeepStrictEqual(expected[key], actual[index][key]) ? []
      : [{id: expected.id, phase: expected.phase, key, expected: expected[key], actual: actual[index][key]}]);
  });
  if (differences.length) {
    console.error(`${path}: ${differences.length} differences`, differences.slice(0, 20));
    process.exitCode = 1;
  } else console.log(`${path}: ${rows.length} exact grouping checkpoints`);
}
