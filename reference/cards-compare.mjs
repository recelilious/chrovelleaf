import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';

const [browserDirectory, nativeDirectory] = process.argv.slice(2);
assert(browserDirectory && nativeDirectory, 'Usage: node reference/cards-compare.mjs <browser> <native>');
const read = async (dir, name) => JSON.parse(await readFile(join(dir, name), 'utf8'));
const browser = await read(browserDirectory, 'cards-browser.json');
const native = await read(nativeDirectory, 'cards-native.json');
assert.equal(browser.dpr, 1);
assert.deepEqual(native.viewport, browser.viewport);
const recipeNames = ['card', 'asset', 'product', 'user', 'collection'];
const dimensions = {};
const differences = [];

function near(actual, expected, tolerance, label) {
  assert(Number.isFinite(actual) && Number.isFinite(expected), label + ' has missing values');
  assert(Math.abs(actual - expected) <= tolerance, `${label}: got ${actual}, expected ${expected} ± ${tolerance}`);
}

function pixel(actual, expected, label) {
  assert.match(actual ?? '', /^#[0-9a-f]{6}$/, label);
  assert.match(expected ?? '', /^#[0-9a-f]{6}$/, label);
  for (const i of [1, 3, 5]) near(parseInt(actual.slice(i, i + 2), 16),
    parseInt(expected.slice(i, i + 2), 16), 2, label);
}

function sameKeys(nativeStates, browserStates, states, label) {
  for (const step of states) {
    assert.deepEqual(nativeStates[step].selected, browserStates[step].selected, `${label}.${step}: selected keys`);
  }
}

function sameFocus(nativeStates, browserStates, states, label) {
  for (const step of states) {
    assert.equal(nativeStates[step].focus, browserStates[step].focus, `${label}.${step}: logical keyboard focus`);
  }
}

for (const theme of ['light', 'dark']) {
  const actual = native.themes[theme];
  const expected = browser.themes[theme];
  recipeNames.forEach((name, i) => {
    near(actual.previews[i], expected.recipes[name].preview.height, 1, `${theme}.${name} preview`);
    pixel(actual.recipePixels[i], expected.recipePixels[i], `${theme}.${name} preview`);
  });
  near(actual.supporting[0], expected.recipes.product.images[1].width, 0, theme + '.product thumbnail');
  near(actual.supporting[1], expected.recipes.user.images[1].width, 0, theme + '.user avatar');

  const stepNames = ['idle', 'hover', 'pressed', 'cancelled', 'tab', 'right', 'space', 'range', 'typeahead', 'all', 'disabled'];
  sameKeys(actual.options, expected.options, stepNames, theme + '.options');
  sameFocus(actual.options, expected.options, ['tab', 'right', 'space', 'range', 'typeahead', 'all'], theme + '.options');
  sameKeys(actual.single, expected.single, ['enter', 'down', 'space', 'reclick'], theme + '.single');
  sameFocus(actual.single, expected.single, ['enter', 'down', 'space'], theme + '.single');
  for (const step of ['idle', 'hover', 'pressed', 'tab', 'space', 'disabled']) {
    pixel(actual.options[step].sample, expected.options[step].sample, `${theme}.option ${step}`);
  }
  pixel(actual.options.space.edge, expected.options.space.edge, `${theme}.selected option edge`);
  pixel(actual.options.tab.ring, expected.options.tab.ring, `${theme}.option focus ring`);
  for (const key of ['width', 'height', 'x', 'y']) {
    near(actual.options.idle.visual[key], expected.options.idle.visual[key], 1, `${theme}.vertical option ${key}`);
    near(actual.single.idle.visual[key], expected.single.idle.visual[key], 1, `${theme}.horizontal option ${key}`);
  }

  sameKeys(actual.cards, expected.cards, ['idle', 'nested', 'primary', 'checkbox', 'focus', 'right', 'range', 'reorder', 'narrow'], theme + '.cards');
  sameFocus(actual.cards, expected.cards, ['focus', 'right', 'range'], theme + '.cards');
  for (const step of ['nested', 'primary', 'checkbox', 'range', 'reorder']) {
    assert.deepEqual(actual.cards[step].events, expected.cards[step].events, `${theme}.cards.${step}: callback order`);
  }
  for (const step of ['idle', 'checkbox', 'focus']) pixel(actual.cards[step].sample, expected.cards[step].sample, `${theme}.card ${step}`);
  pixel(actual.cards.checkbox.edge, expected.cards.checkbox.edge, `${theme}.selected card edge`);
  pixel(actual.cards.focus.ring, expected.cards.focus.ring, `${theme}.card focus ring`);
  for (const step of ['idle', 'narrow']) {
    near(actual.cards[step].visual.width, expected.cards[step].visual.width, 0, `${theme}.grid ${step} width`);
    differences.push([theme, 'grid', step, expected.cards[step].visual.height, actual.cards[step].visual.height]);
  }
  sameKeys(actual.highlight, expected.highlight, ['tab', 'right', 'double', 'escape'], theme + '.highlight');
  sameFocus(actual.highlight, expected.highlight, ['tab', 'right', 'escape'], theme + '.highlight');
  assert.deepEqual(actual.highlight.double.events, expected.highlight.double.events, `${theme}.highlight double action`);
  assert.equal(actual.waterfalls.end.focus, expected.waterfalls.end.focus, `${theme}.waterfall keyboard end`);
  for (const step of ['first', 'second']) {
    near(actual.waterfalls[step].visual.width, expected.waterfalls[step].visual.width, 0, `${theme}.waterfall ${step} width`);
    differences.push([theme, 'waterfall', step, expected.waterfalls[step].visual.height, actual.waterfalls[step].visual.height]);
  }
  const spatialSteps = ['anchor', 'range', 'contract', 'right', 'left'];
  sameFocus(actual.waterfallSpatial, expected.waterfallSpatial, spatialSteps, theme + '.waterfallSpatial');
  sameKeys(actual.waterfallSpatial, expected.waterfallSpatial, spatialSteps, theme + '.waterfallSpatial');
  for (const id of ['a', 'b', 'c', 'd']) {
    for (const dimension of ['x', 'y', 'width', 'height']) {
      near(actual.waterfallSpatial[id].visual[dimension], expected.waterfallSpatial[id].visual[dimension], 0,
        `${theme}.waterfallSpatial.${id} ${dimension}`);
    }
  }
  assert.equal(actual.reduced.press.selected[0], expected.reduced.press.selected[0], `${theme}.reduced-motion selection`);
  dimensions[theme] = {previews: actual.previews, firstOptions: [actual.options.idle.visual.width, actual.options.idle.visual.height],
    gridWidths: [actual.cards.idle.visual.width, actual.cards.narrow.visual.width]};
}

console.log(JSON.stringify({chromium: browser.chromium, native: native.renderer, dimensions,
  rowHeights: differences.map(([theme, layout, step, browser, native]) => ({theme, layout, step, browser, native}))}, null, 2));
