import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';

const [browserFile, ...nativeDirectories] = process.argv.slice(2);
assert(browserFile && nativeDirectories.length,
  'Usage: node tools/compare-action-parts.mjs <browser.json> <native-platform-directory> [...]');
const read = path => readFileSync(path, 'utf8');
const browser = JSON.parse(read(browserFile));
assert.deepEqual(browser.s2, JSON.parse(read(new URL('../research/upstreams.json', import.meta.url))).s2);
assert.deepEqual(Object.keys(browser.schemes).sort(), ['dark', 'light']);

for (const directory of nativeDirectories) {
  for (const [scheme, expected] of Object.entries(browser.schemes)) {
    const label = directory + ' ' + scheme;
    const records = Object.fromEntries(read(join(directory, scheme, 'public-parts.tsv'))
      .trim().split(/\r?\n/).map(line => {
        const [part, ...fields] = line.split('\t');
        return [part, fields];
      }));
    const toolbar = expected.group.filter(([key]) => key !== 'Home').map(([, focus]) => focus);
    assert.deepEqual(records.ActionButtonGroup, [toolbar.join(','), expected.rtl], label + ' toolbar focus');
    assert.deepEqual(records.ToggleButtonGroup, expected.toggleGroup.map(([, keys]) => keys.join(',')),
      label + ' toggle group selected keys');
    assert.deepEqual(expected.segment.events, [['segment-change', 'many']], label + ' browser segment event');
    assert.deepEqual(records.SegmentedControlItem, ['many', 'segment:many'], label + ' selected native item');
  }
}
console.log(`Compared three public action parts, two themes and ${nativeDirectories.length} native targets.`);
