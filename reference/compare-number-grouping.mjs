// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const [browser, ...native] = process.argv.slice(2);
assert(browser && native.length, 'Usage: node reference/compare-number-grouping.mjs <browser JSON> <native TSV> [...]');
const {reference, rows} = JSON.parse(await readFile(browser, 'utf8'));
const {s2, numericCurrency} = JSON.parse(await readFile(new URL('../research/upstreams.json', import.meta.url), 'utf8'));
assert.deepEqual(reference, {version: s2.version, commit: s2.commit, chromium: numericCurrency.chromiumVersion,
  ambientLocale: numericCurrency.chromiumLocale});
assert(rows.length && rows.some(row => row.phase === 'live'));

for (const path of native) {
  const actual = (await readFile(path, 'utf8')).trimEnd().split(/\r?\n/).map(line => {
    const columns = line.split('\t');
    assert.equal(columns.length, 8, line);
    const [id, phase, text, model, events, focused, slider, range] = columns;
    assert(Number.isFinite(Number(model)) && model !== '' && ['true', 'false'].includes(focused), line);
    return {id: Number(id), phase, text, model: Number(model), events: events ? events.split(',').map(Number) : [],
      focused: focused === 'true', slider, range};
  });
  assert.equal(actual.length, rows.length, path);
  const differences = rows.flatMap((expected, index) => {
    const values = Object.entries(expected).filter(([key, value]) =>
      JSON.stringify(value) !== JSON.stringify(actual[index][key]));
    return values.map(([key, value]) => ({id: expected.id, phase: expected.phase, key,
      expected: value, actual: actual[index][key]}));
  });
  if (differences.length) {
    console.error(`${path}: ${differences.length} differences`, differences.slice(0, 20));
    process.exitCode = 1;
  } else console.log(`${path}: ${rows.length} exact grouping checkpoints`);
}
