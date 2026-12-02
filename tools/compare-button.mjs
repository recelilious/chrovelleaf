import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const [nativeTracePath, nativeMatrixPath, browserMatrixPath, nativeFont, browserFont] = process.argv.slice(2);
assert(nativeTracePath && nativeMatrixPath && browserMatrixPath,
  'Usage: node tools/compare-button.mjs <native trace JSONL> <native matrix JSONL> <browser styles JSON> [<native Arial Bold> <browser Arial Bold>]');
if (process.platform !== 'win32' || nativeFont || browserFont) {
  assert(nativeFont && browserFont, 'Supply both Arial Bold files before comparing text widths across platforms');
  const sha256 = path => createHash('sha256').update(readFileSync(path)).digest('hex');
  const digest = sha256(nativeFont);
  assert.equal(digest, sha256(browserFont), 'Arial Bold files differ');
  console.log(`Matched Arial Bold SHA-256 ${digest}`);
}
const json = path => JSON.parse(readFileSync(path, 'utf8'));
const jsonl = path => new Map(readFileSync(path, 'utf8').split(/\r?\n/).filter(line => line.startsWith('{'))
  .map(line => { const row = JSON.parse(line); return [row.step, row]; }));
const nativeTrace = jsonl(nativeTracePath);
const nativeMatrix = jsonl(nativeMatrixPath);
const browserMatrix = json(browserMatrixPath);
const reference = json('reference/expected.json').button;

const rgba = css => {
  const rgb = css.match(/^rgba?\((\d+), (\d+), (\d+)(?:, ([.\d]+))?\)$/);
  if (rgb) return [...rgb.slice(1, 4).map(Number), Number(rgb[4] ?? 1)];
  const gray = css.match(/^lch\((0|100) 0 0(?: \/ ([.\d]+))?\)$/);
  assert(gray, `Unexpected reference color ${css}`);
  return [...Array(3).fill(gray[1] === '100' ? 255 : 0), Number(gray[2] ?? 1)];
};
const composite = ([r, g, b, alpha], backdrop) =>
  [r, g, b].map((channel, index) => channel * alpha + backdrop[index] * (1 - alpha));
const near = (actual, expected, tolerance, step) => {
  const delta = Math.max(...actual.map((channel, index) => Math.abs(channel - Math.round(expected[index]))));
  assert(delta <= tolerance, `${step}: ${actual} vs ${expected.map(Math.round)}, max channel delta ${delta}`);
  return delta;
};

let activations = 0;
for (const state of reference.states) {
  const actual = nativeTrace.get(state.step);
  assert(actual, state.step);
  assert.equal(actual.pressed, state.pressed, state.step);
  assert.equal(actual.hovered, state.hovered, state.step);
  const keyboardFocus = ['shift-tab-before', 'tab-after'].includes(state.step) || state.focusVisible;
  assert.equal(actual.focus, keyboardFocus ? state.focus : 'none', state.step);
  activations += state.callbacks.filter(callback => callback.startsWith('press:')).length;
  assert.equal(actual.activations, activations, state.step);
  assert(!actual.pressedAtActivation, state.step);
  assert.equal(actual.height, reference.idleSize[1], state.step);
  assert(Math.abs(actual.width - reference.idleSize[0]) <= 1, state.step);
  if (actual.body && !state.step.startsWith('interrupt-')) {
    assert.deepEqual(actual.body, rgba(state.background).slice(0, 3), state.step);
    if (state.focusVisible) assert.deepEqual(actual.ring, rgba(state.outline.color).slice(0, 3), state.step);
    assert.equal(actual.scaleFactor, 2, state.step);
  }
}

const down = nativeTrace.get('mouse-down');
assert(Math.abs(2 * down.inset - (reference.idleSize[0] - reference.animation.pressFrames.at(-1)[1])) <= 1);
assert.equal(nativeTrace.get('interrupt-settled').inset, 0);
assert.deepEqual(nativeTrace.get('pending-early').body, nativeTrace.get('pending-canceled').body);
assert.deepEqual(nativeTrace.get('pending-visible').body, nativeTrace.get('disable-up').body);
assert.deepEqual(nativeTrace.get('pending-cleared').body, nativeTrace.get('idle').body);
assert.equal(nativeTrace.get('pending-visible').activations, activations);
assert.equal(nativeTrace.get('reduced-motion-down').inset, down.inset);
assert.equal(nativeTrace.get('reduced-motion-up').inset, 0);

function gradientPixel(css, t) {
  const stops = [...css.matchAll(/(rgb\(\d+, \d+, \d+\)) (\d+)%/g)]
    .map(stop => ({ color: rgba(stop[1]), position: Number(stop[2]) / 100 }));
  assert.equal(stops.length, 3);
  const [a, b] = t > stops[1].position ? stops.slice(1) : stops.slice(0, 2);
  const fraction = (t - a.position) / (b.position - a.position);
  return a.color.slice(0, 3).map((channel, index) => channel + (b.color[index] - channel) * fraction);
}

const backdrops = {
  white: [0, 0, 0], black: [255, 255, 255], 'auto-white': [30, 50, 80], 'auto-black': [245, 220, 170],
};
const stats = { solids: 0, translucent: 0, gradients: 0, strokes: 0, maxSolid: 0, maxTranslucent: 0, maxGradient: 0, maxStroke: 0 };
for (const [theme, rows] of Object.entries(browserMatrix.palette)) {
  for (const {context, variant, fill, ...states} of rows) {
    const backdrop = backdrops[context] ?? (theme === 'dark' ? [17, 17, 17] : [255, 255, 255]);
    for (const phase of ['idle', 'hover', 'disabled']) {
      const step = `${theme}/${context}/${variant}/${fill}/${phase}`;
      const actual = nativeMatrix.get(step);
      assert(actual, step);
      assert.equal(actual.scaleFactor, 2, step);
      assert.equal(actual.height, 32, step);
      assert.equal(actual.hovered, phase === 'hover', step);
      const expected = states[phase];
      if (expected.gradient !== 'none') {
        // CSS corner gradients have t=(x/width + y/height)/2.
        const t = 0.25 + 5 / actual.width;
        for (const [pixel, position] of [[actual.body, t], [actual.trailing, 1 - t]]) {
          stats.gradients++;
          stats.maxGradient = Math.max(stats.maxGradient, near(pixel, gradientPixel(expected.gradient, position), 4, step));
        }
        continue;
      }
      const background = rgba(expected.backgroundColor);
      const body = composite(background, backdrop);
      if (background[3] === 1 || background[3] === 0) {
        stats.solids++;
        stats.maxSolid = Math.max(stats.maxSolid, near(actual.body, body, 0, step));
      } else {
        stats.translucent++;
        stats.maxTranslucent = Math.max(stats.maxTranslucent, near(actual.body, body, 2, step));
      }
      if (expected.borderTopWidth === '2px') {
        const stroke = composite(rgba(expected.borderTopColor), body);
        stats.strokes++;
        stats.maxStroke = Math.max(stats.maxStroke, near(actual.stroke, stroke, 2, step));
      }
    }
  }
}
assert.equal(nativeMatrix.size, 540);
console.log(JSON.stringify(stats, null, 2));
console.log(`Matched ${reference.states.length} reference input states and ${nativeMatrix.size} native appearance states.`);
