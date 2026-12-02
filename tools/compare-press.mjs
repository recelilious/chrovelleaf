import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';

let [fixture, mode] = process.argv.slice(2);
if (fixture === '--ci' && !mode) {
  const manifest = ['--manifest-path', 'examples/consumer/Cargo.toml', '--locked'];
  const metadata = JSON.parse(execFileSync('cargo', [
    'metadata', ...manifest, '--no-deps', '--format-version', '1'
  ], {encoding: 'utf8'}));
  execFileSync('cargo', ['build', ...manifest, '--example', 'press_trace'], {
    stdio: 'inherit',
    env: {...process.env, SLINT_EMIT_DEBUG_INFO: '1'}
  });
  fixture = join(metadata.target_directory, 'debug', 'examples', 'press_trace.exe');
  mode = '--headless';
}
assert(fixture && (mode === '--headless' || mode === '--winit'),
  'Usage: node tools/compare-press.mjs --ci | <fixture executable> <--headless|--winit>');
const browserRows = JSON.parse(readFileSync(new URL('../reference/artifacts/press.json', import.meta.url)));
const stdout = execFileSync(fixture, mode === '--headless' ? ['--headless'] : [], {
  encoding: 'utf8',
  stdio: ['ignore', 'pipe', 'inherit'],
  env: {...process.env, SLINT_BACKEND: 'winit-software'}
});
const nativeRows = new Map();
for (const line of stdout.trim().split(/\r?\n/)) {
  const [step, pressed, hovered, focusVisible, total] = line.split('\t');
  if (step === 'window-scale') {
    console.log('winit/software window scale factor:', pressed);
    continue;
  }
  assert([pressed, hovered, focusVisible].every(value => value === 'false' || value === 'true'), line);
  const activations = Number(total);
  assert(Number.isInteger(activations) && !nativeRows.has(step), line);
  nativeRows.set(step, {
    pressed: pressed === 'true', hovered: hovered === 'true', focusVisible: focusVisible === 'true', activations
  });
}

let previousBrowser = 0;
let previousNative = 0;
let matching = 0;
for (const [step, browser] of Object.entries(browserRows)) {
  const native = nativeRows.get(step);
  assert(native, 'Missing native step ' + step);
  const browserDelta = browser.activations - previousBrowser;
  const nativeDelta = native.activations - previousNative;
  previousBrowser = browser.activations;
  previousNative = native.activations;
  for (const field of ['pressed', 'hovered', 'focusVisible']) {
    assert.equal(native[field], browser[field], step + ' ' + field);
  }
  if (step === 'pending-release') {
    assert.equal(browserDelta, 1, 'Pinned React releases a previously armed key during pending');
    assert.equal(nativeDelta, 0, 'Native pending cancels the armed key');
  } else {
    assert.equal(nativeDelta, browserDelta, step + ' activations');
    matching++;
  }
}
assert(Object.hasOwn(browserRows, 'pending-release'));
console.log(matching + ' matching states and activation deltas, plus the documented pending-release difference.');
