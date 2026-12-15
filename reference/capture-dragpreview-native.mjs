import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {join, resolve} from 'node:path';

const [executable, destination, mode] = process.argv.slice(2);
assert(destination && (process.argv.length === 4 || (process.argv.length === 5 && ["--allocation", "--stack-flow"].includes(mode))),
  'Usage: node reference/capture-dragpreview-native.mjs executable new-output-directory [--allocation|--stack-flow]');
const path = resolve(executable);
const output = resolve(destination);
const font = process.env.TRANSFER_FONT ?? 'Arial';
await mkdir(output);
const entries = [];
for (const scale of [1, 1.25]) for (const theme of ['light', 'dark']) {
  for (const density of ['fine', 'coarse']) for (const direction of ['ltr', 'rtl']) {
    const name = [theme, density, direction].join('-');
    const basename = scale + '-' + name + '.rgba';
    const captured = join(output, basename);
    execFileSync(path, [mode === '--stack-flow' ? '--preview-stack-flow' : mode ? '--preview-allocation' : '--preview-geometry', name, font, captured], {
      env: {...process.env, SLINT_SCALE_FACTOR: String(scale)}, timeout: 15000, windowsHide: true,
    });
    const bytes = await readFile(captured);
    assert.equal(Number(bytes.subarray(0, bytes.indexOf(10)).toString().split(' ')[2]), scale, basename);
    entries.push({name, scale, basename});
  }
}
await writeFile(join(output, 'native.json'), JSON.stringify({platform: process.platform, font,
  binarySha256: createHash('sha256').update(await readFile(path)).digest('hex'), entries}, null, 2) + '\n');
console.log('Native: ' + entries.length + ' density, theme, direction and scale combinations');
