import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const [reference, ...nativeLogs] = process.argv.slice(2);
assert.ok(reference && nativeLogs.length, 'Usage: node tools/compare-tooltip-handover.mjs <browser.json> <native.log> [...]');
const {traces: {tooltipHandover: expected}} = JSON.parse(await readFile(reference, 'utf8'));
assert.ok(Array.isArray(expected) && expected.length > 0, 'Missing Chromium handover trace');
for (const log of nativeLogs) {
  const actual = (await readFile(log, 'utf8')).split(/\r?\n/)
    .filter(line => line.startsWith('handover '))
    .map(line => JSON.parse(line.slice('handover '.length)));
  assert.deepEqual(actual, expected, log);
  console.log(`${actual.length} native tooltip steps match Chromium in ${log}`);
}
