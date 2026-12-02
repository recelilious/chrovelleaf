import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';

const [browserDirectory, ...nativeFiles] = process.argv.slice(2);
assert(browserDirectory && nativeFiles.length,
  'Usage: node tools/compare-selection-parts.mjs <browser-directory> <native-tsv> [...]');
const read = path => readFileSync(path, 'utf8');
const {lock} = JSON.parse(read(join(browserDirectory, 'environment.json')));
assert.deepEqual(lock, JSON.parse(read(new URL('../research/upstreams.json', import.meta.url))).s2);
const {behavior} = JSON.parse(read(join(browserDirectory, 'reference.json')));
const checkboxes = behavior['ltr-horizontal'].changes.filter(([group]) => group === 'checkboxes');
const radio = behavior['ltr-vertical'];
assert.deepEqual(checkboxes.map(([, keys]) => keys), [['a'], ['a', 'c']]);
const readOnlyProfiles = ['ltr-vertical', 'ltr-horizontal', 'rtl-vertical', 'rtl-horizontal'];

for (const file of nativeFiles) {
  const records = Object.fromEntries(read(file).trim().split(/\r?\n/).map(line => {
    const [part, ...fields] = line.split('\t');
    return [part, fields];
  }));
  assert.deepEqual(records.CheckboxGroup, checkboxes.map(([, keys]) => keys.join(',')), file + ' checkbox group');
  assert.deepEqual(records.RadioGroup, [
    radio.forwardEntry, radio.arrows.join(','), radio.selectedEntry, radio.reverseEntry,
  ], file + ' radio group');
  for (const profile of readOnlyProfiles) {
    const {readOnlyBefore, readOnlyStartFocus, readOnlyArrow, readOnlyAfter} = behavior[profile];
    const browserTrace = [readOnlyBefore, readOnlyStartFocus, readOnlyArrow, readOnlyAfter];
    assert.deepEqual(browserTrace, ['d', 'd', 'a', 'd'], profile + ' browser read-only radio');
    assert.deepEqual(records['RadioReadOnly/' + profile], browserTrace, file + ' ' + profile + ' read-only radio');
  }
}
console.log(`Compared CheckboxGroup and RadioGroup on ${nativeFiles.length} native targets.`);
