// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';

const [reference, ...clients] = process.argv.slice(2);
if (!reference || !clients.length) throw new Error('Pass the Chromium report directory and at least one native report directory');
const read = directory => JSON.parse(readFileSync(join(directory, 'observed.json'), 'utf8'));
const chromium = read(reference);
const native = clients.map(read);

function trace(report) {
  const {combo, autocomplete} = report.asyncLoading;
  const {fieldTimingMs, ...comboStates} = combo;
  assert(Number.isInteger(fieldTimingMs) && fieldTimingMs >= 460 && fieldTimingMs < 1200,
    `ComboBox field indicator reached the timing bracket at ${fieldTimingMs} ms`);
  assert.equal(autocomplete.fieldTimingMs, undefined);
  return {combo: comboStates, autocomplete};
}

const referenceTrace = trace(chromium);
for (const [index, client] of native.entries()) {
  assert.deepEqual(trace(client), referenceTrace, clients[index]);
  for (const kind of ['combo', 'autocomplete']) {
    const {disabled, enabled, hiddenNestedLayout, reshownSamePage, ...paired} = client.asyncLoading.pageVisibility[kind];
    assert.deepEqual(paired, chromium.asyncLoading.pageVisibility[kind], `${clients[index]} ${kind} presented page requests`);
    assert.deepEqual([disabled, enabled, hiddenNestedLayout, reshownSamePage], [0, 1, 0, 1], `${clients[index]} ${kind} native paging gates`);
  }
  console.log(`${clients[index]}: ComboBox and Autocomplete match Chromium ${chromium.browser}. ` +
    `ComboBox field progress ${client.asyncLoading.combo.fieldTimingMs} ms, Chromium ${chromium.asyncLoading.combo.fieldTimingMs} ms.`);
}
