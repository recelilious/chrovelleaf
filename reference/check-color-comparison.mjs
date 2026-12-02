import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const [browser, native, dependencyDirectory = fileURLToPath(new URL('.', import.meta.url))] = process.argv.slice(2);
assert(browser && native, 'Provide the captured browser and native directories.');
const dependencies = resolve(dependencyDirectory);
const {PNG} = createRequire(join(dependencies, 'package.json'))('pngjs');
const command = fileURLToPath(new URL('compare-colors.mjs', import.meta.url));
const scratch = mkdtempSync(join(tmpdir(), 'chrovelleaf-color-evidence-'));

function editJson(file, edit) {
  const data = JSON.parse(readFileSync(file, 'utf8'));
  edit(data);
  writeFileSync(file, JSON.stringify(data));
}

function compare() {
  const result = spawnSync(process.execPath, [command, join(scratch, 'browser'), join(scratch, 'native'), dependencies],
    {encoding: 'utf8'});
  if (result.error) throw result.error;
  return result;
}

try {
  cpSync(browser, join(scratch, 'browser'), {recursive: true});
  cpSync(native, join(scratch, 'native'), {recursive: true});
  const baseline = compare();
  assert.equal(baseline.status, 0, baseline.stderr);
  const metadata = join(scratch, 'browser', 'browser.json');
  const trace = join(scratch, 'native', 'light.json');
  const tiny = PNG.sync.write(new PNG({width: 1, height: 1}));
  const cases = [
    ['Missing browser profile light', () => editJson(metadata, data => { data.profiles = {}; })],
    ['Missing light color state wheel-center', () => editJson(metadata, data => { delete data.profiles.light.values['wheel-center']; })],
    ['Missing light event sequence area-host', () => editJson(trace, data => { delete data.events['area-host']; })],
    ['Expected three finite color channels', () => editJson(trace, data => { data.events['area-outside'][0].value = []; })],
    ['light fixture viewport', () => {
      for (const side of ['browser', 'native']) writeFileSync(join(scratch, side, 'light.png'), tiny);
    }],
  ];
  for (const [diagnostic, mutate] of cases) {
    cpSync(join(browser, 'browser.json'), metadata);
    cpSync(join(native, 'light.json'), trace);
    cpSync(join(browser, 'light.png'), join(scratch, 'browser', 'light.png'));
    cpSync(join(native, 'light.png'), join(scratch, 'native', 'light.png'));
    mutate();
    const result = compare();
    assert.notEqual(result.status, 0, 'Accepted malformed evidence: ' + diagnostic);
    assert(result.stderr.includes(diagnostic), result.stderr);
  }
  console.log('Complete color evidence passed; all five incomplete captures were rejected.');
} finally {
  rmSync(scratch, {recursive: true, force: true});
}
