import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';

const [browserDirectory, ...nativeDirectories] = process.argv.slice(2);
assert(browserDirectory && nativeDirectories.length,
  'Usage: node tools/compare-form.mjs <browser-directory> <native-directory> [...]');
const read = path => readFileSync(path, 'utf8');
const browser = JSON.parse(read(join(browserDirectory, 'browser.json')));
assert.equal(browser.upstream, JSON.parse(read(new URL('../research/upstreams.json', import.meta.url))).s2.commit);
assert.deepEqual(browser.logicalViewport, [800, 680]);
assert.equal(browser.scale, 2);
for (const directory of nativeDirectories) {
  for (const theme of ['light', 'dark']) {
    const rows = read(join(directory, `form-${theme}.tsv`)).trimEnd().split(/\r?\n/).map(line => line.split('\t'));
    assert.deepEqual(rows.map(([name]) => name), ['invalid', 'submit', 'submit', 'reset']);
    const [[, invalid, focused, emptySubmissions], first, second, [, title, query]] = rows;
    const submissions = [first, second].map(([, ...entries]) => entries.map(entry => {
      const [key, hex] = entry.split('=');
      assert.match(hex, /^(?:[0-9a-f]{2})*$/);
      return [key, Buffer.from(hex, 'hex').toString('utf8')];
    }));
    assert.deepEqual({invalid: invalid === 'true', focused, emptySubmissions: Number(emptySubmissions),
      submissions, reset: [title, query]}, browser.form[theme], directory + ' ' + theme);
  }
}
console.log(`Compared Form validation, ordered submission and reset in both themes on ${nativeDirectories.length} native targets.`);
