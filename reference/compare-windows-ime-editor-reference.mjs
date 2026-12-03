import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {join, parse, resolve} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {findPanel, measureWindowsImeEditors, paintedCaret} from './measure-windows-ime-editors.mjs';

const cases = ['single', 'newline', 'wrapped', 'scrolled'];
const markerColors = [[37, 139, 151], [176, 43, 115]];
const starts = {single: 5, newline: 17, wrapped: 47, scrolled: 211};
const submitCount = snapshot => snapshot.callbacks.filter(({type}) => type === 'submit').length;
const edits = snapshot => snapshot.callbacks.filter(({type}) => type === 'edit').length;
const endEvent = snapshot => snapshot.dom.findLast(({type}) => type === 'compositionend');
const insert = (value, offset, text) => value.slice(0, offset) + text + value.slice(offset);

export function requirePreedit(observation, baseline, pattern) {
  const {state} = observation;
  const event = state.dom.findLast(({type, isTrusted}) => type === 'compositionupdate' && isTrusted);
  const start = state.dom.find(({type, isTrusted, editor}) =>
    type === 'compositionstart' && isTrusted && editor === baseline.name);
  assert(start && event?.editor === baseline.name && pattern.test(event.data) && state.focused && state.name === baseline.name,
    'The candidate needs trusted preedit in the active fixture editor.');
  assert.equal(state.value, insert(baseline.value, baseline.selection[0], event.data),
    'Trusted preedit did not appear at the known insertion offset.');
  assert.equal(submitCount(state), 0, 'The form submitted during preedit.');
  return event.data;
}

export function locateCandidate(panel, caret, client) {
  assert(panel, 'No candidate surface was observed for the validated preedit.');
  const bounds = panel.map((point, i) => point + client[i % 2]);
  const delta = [bounds[0] - caret[0], bounds[1] - caret[3]];
  assert(Math.abs(delta[0]) <= 4 && delta[1] >= -2 && delta[1] <= 8,
    `The candidate surface was detached from the measured caret: ${delta}.`);
  return {bounds, delta};
}

export function editorEvents(before, after, editor, phase) {
  const start = before.dom.length;
  assert.deepEqual(after.dom.slice(0, start), before.dom, `${phase} changed the earlier DOM trace.`);
  const events = after.dom.slice(start);
  assert(before.name === editor && after.name === editor && events.every(event => event.editor === editor),
    `${phase} was not recorded in the active fixture editor.`);
  return events;
}

export function returnEvents(before, after, editor, {key, keyCode, composing, phase}) {
  const events = editorEvents(before, after, editor, phase);
  const keys = events.filter(event => event.type === 'keydown' || event.type === 'keyup');
  assert(
    keys.length === 2 && keys.every(event => event.key === key && event.keyCode === keyCode && event.isTrusted) &&
    events[0] === keys[0] && keys[0].type === 'keydown' && keys[0].isComposing === composing &&
    events.at(-1) === keys[1] && keys[1].type === 'keyup' && keys[1].isComposing === false,
    `${phase} did not contain a fresh trusted ${key}/${keyCode} keydown and keyup.`,
  );
  return events.slice(1, -1);
}

export function requireFirstReturn(sample) {
  const {baseline, returnPreedit, firstReturn} = sample;
  const events = returnEvents(returnPreedit.state, firstReturn, baseline.name, {
    key: 'Process', keyCode: 229, composing: true, phase: 'The first Return',
  });
  assert.equal(submitCount(firstReturn), 0, 'The composition-owned Return submitted the form.');
  const inputIndex = events.findIndex(event => event.type === 'input' && event.isTrusted &&
    event.inputType === 'insertCompositionText' && event.isComposing && /^(ni'?hao|你好)$/.test(event.data));
  assert(inputIndex >= 0, 'The first Return did not deliver fresh trusted composition text.');
  const {data} = events[inputIndex];
  assert(events.slice(0, inputIndex).some(event => event.type === 'compositionupdate' && event.isTrusted && event.data === data),
    'The first Return text did not follow a fresh trusted composition update.');
  assert(events.slice(inputIndex + 1).some(event => event.type === 'compositionend' && event.data === data),
    'The first Return did not end the browser composition after the committed input.');
  assert.equal(firstReturn.value, insert(baseline.value, baseline.selection[0], data),
    'The composition-owned Return changed text outside the original insertion point.');
  const offset = baseline.selection[0] + data.length;
  assert.deepEqual(firstReturn.selection, [offset, offset]);
  assert(firstReturn.focused);
  return data;
}

export function requireOrdinaryReturn(sample) {
  const {baseline, firstReturn, plainReturn} = sample;
  const events = returnEvents(firstReturn, plainReturn, baseline.name, {
    key: 'Enter', keyCode: 13, composing: false, phase: 'The ordinary Return',
  });
  assert(!events.some(event => event.type.startsWith('composition') || event.isComposing),
    'The ordinary Return contained composition activity.');
  const title = baseline.name === 'title';
  const inputs = events.filter(event => event.type === 'input');
  const expectedInput = title ? inputs.length === 0
    : inputs.length === 1 && inputs[0].isTrusted && inputs[0].inputType === 'insertLineBreak';
  assert(expectedInput,
    'The ordinary Return input did not match the active editor.');
  const ordinary = title ? firstReturn.value : insert(firstReturn.value, firstReturn.selection[0], '\n');
  assert.equal(plainReturn.value, ordinary);
  assert.equal(submitCount(plainReturn) - submitCount(firstReturn), title ? 1 : 0);
  assert(plainReturn.focused);
}

function markerBounds(image, rgb) {
  let left = image.width;
  let top = image.height;
  let right = 0;
  let bottom = 0;
  let count = 0;
  for (let y = 0; y < image.height; y++) {
    for (let x = 0; x < image.width; x++) {
      const i = (y * image.width + x) * 4;
      if (!rgb.every((channel, position) => image.data[i + position] === channel)) continue;
      left = Math.min(left, x);
      right = Math.max(right, x + 1);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y + 1);
      count++;
    }
  }
  assert.equal(count, 64, 'Expected one unoccluded 8×8 page marker at physical scale 1.');
  const bounds = [left, top, right, bottom];
  assert.equal((right - left) * (bottom - top), count);
  return bounds;
}

export function screenTransform(image, snapshot, client) {
  const actual = markerColors.map(color => markerBounds(image, color));
  const origin = [0, 1].map(i => client[i] + actual[0][i] - snapshot.markers[0][i]);
  const screen = rect => rect.map((coord, i) => coord + origin[i % 2]);
  actual.forEach((rect, i) => {
    assert.deepEqual(rect.map((coord, j) => coord + client[j % 2]), screen(snapshot.markers[i]));
  });
  return {screen, origin};
}

export function visibleCaret(actual, mirror, editor) {
  assert(actual[0] >= editor[0] && actual[1] >= editor[1] && actual[2] <= editor[2] && actual[3] <= editor[3],
    'The painted caret lies outside the browser editor.');
  assert(Math.abs(actual[0] - mirror[0]) <= 2 &&
    Math.abs((actual[1] + actual[3] - mirror[1] - mirror[3]) / 2) <= 3,
  `The painted caret did not match the independent DOM layout: ${actual} vs ${mirror}.`);
}

function measureBrowser(probe, read) {
  assert(!probe.failure && probe.foregroundRestored && probe.testLayoutRestored &&
    probe.originalLayoutUnchanged && probe.clipboardUnchanged);
  assert.equal(probe.browser, '141.0.7390.37');
  assert.deepEqual(probe.cases.map(({name}) => name), cases);
  return probe.cases.map(sample => {
    const {name, client, baseline, origin, cancelPreedit, selectionPreedit, returnPreedit} = sample;
    assert.deepEqual(baseline.selection, [starts[name], starts[name]]);
    assert.deepEqual(origin.selection, [0, 0]);
    assert.deepEqual(baseline.viewport, [1000, 400]);
    assert.equal(baseline.deviceScale, 1);
    assert.match(baseline.font, /Courier New/);
    assert.equal(baseline.size, '14px');
    assert.equal(baseline.editor[2] - baseline.editor[0], 290);
    assert.equal(baseline.editor[3] - baseline.editor[1], name === 'single' ? 28 : 59);
    assert.equal(baseline.scroll[1] > 0, name === 'scrolled');
    const image = read(sample, 'baseline', client);
    const first = read(sample, 'first', client);
    const transform = screenTransform(image, baseline, client);
    const {screen} = transform;
    const caret = paintedCaret(read, sample, 'baseline', client, image).bounds;
    const firstCaret = paintedCaret(read, sample, 'first', client, first).bounds;
    visibleCaret(caret, screen(baseline.caret), screen(baseline.editor));
    visibleCaret(firstCaret, screen(origin.caret), screen(origin.editor));
    if (sample.baselineUia) {
      assert(sample.baselineUia.focused && sample.baselineUia.type === 'ControlType.Edit');
      assert.equal(sample.baselineUia.offset, starts[name]);
    }

    const panels = {};
    for (const [phase, state, pattern] of [
      ['cancel-preedit', cancelPreedit, /^shi'?jie$/],
      ['selection-preedit', selectionPreedit, /^ni'?hao$/],
      ['return-preedit', returnPreedit, /^ni'?hao$/],
    ]) {
      requirePreedit(state, baseline, pattern);
      assert.deepEqual(state.client, client, 'The window moved during the captured composition.');
      panels[phase] = locateCandidate(findPanel(image, read(sample, phase, client)), caret, client);
    }
    assert.equal(findPanel(image, read(sample, 'post-cancel', client)), null, 'A candidate surface remained after Escape.');
    assert.deepEqual(sample.canceled.selection, baseline.selection);
    assert.equal(sample.canceled.value, baseline.value);
    assert(sample.canceled.focused && endEvent(sample.canceled));
    assert.equal(submitCount(sample.canceled), 0);
    assert.equal(sample.selected.value, insert(baseline.value, starts[name], '你好'));
    assert.deepEqual(sample.selected.selection, [starts[name] + 2, starts[name] + 2]);
    assert(sample.selected.focused && endEvent(sample.selected));
    assert.equal(submitCount(sample.selected), 0);
    const firstReturn = requireFirstReturn(sample);
    requireOrdinaryReturn(sample);
    const title = name === 'single';
    return {
      name, caret, firstCaret, editor: screen(baseline.editor), mirror: screen(baseline.caret),
      browserViewportOrigin: transform.origin, scroll: baseline.scroll,
      cancel: panels['cancel-preedit'], selection: panels['selection-preedit'], returnPanel: panels['return-preedit'],
      provider: {
        editor: sample.baselineUia ?? null,
        cancelCandidate: cancelPreedit.uiaCandidate ?? null,
        selectionCandidate: selectionPreedit.uiaCandidate ?? null,
        returnCandidate: returnPreedit.uiaCandidate ?? null,
        cancelImmAnchor: cancelPreedit.immAnchor ?? null,
      },
      callbacks: {
        cancelEdits: edits(sample.canceled), selectionEdits: edits(sample.selected),
        firstReturnEdits: edits(sample.firstReturn), plainReturnEdits: edits(sample.plainReturn) - edits(sample.firstReturn),
      },
      endTrusted: [sample.canceled, sample.selected, sample.firstReturn].map(snapshot => endEvent(snapshot)?.isTrusted ?? null),
      initialValue: baseline.value, firstReturn, plainValue: sample.plainReturn.value,
      ordinarySubmit: submitCount(sample.plainReturn), ordinaryNewline: !title,
    };
  });
}

export function loadReceipt(path, PNG) {
  const {dir, name, base} = parse(resolve(path));
  const probe = JSON.parse(readFileSync(join(dir, base), 'utf8'));
  return {probe, read: (sample, state, bounds) => {
    const frame = PNG.sync.read(readFileSync(join(dir, name + '-' + sample.name + '-' + state + '.png')));
    assert.deepEqual([frame.width, frame.height], [bounds[2] - bounds[0], bounds[3] - bounds[1]]);
    return frame;
  }};
}

function relative(a, b) {
  return [a[0] - b[0], a[1] - b[1]];
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const [browserBase, browserMoved, nativeBase, nativeMoved, dependencies] = process.argv.slice(2);
  assert(nativeMoved, 'Supply the base and moved receipts for Chromium and native, followed by the optional reference dependencies.');
  const here = fileURLToPath(new URL('.', import.meta.url));
  const {PNG} = createRequire(resolve(dependencies ?? here, 'package.json'))('pngjs');
  const profiles = [[browserBase, nativeBase], [browserMoved, nativeMoved]].map(([browserPath, nativePath]) => {
    const browser = loadReceipt(browserPath, PNG);
    const native = loadReceipt(nativePath, PNG);
    assert.equal(browser.probe.windowDpi, native.probe.windowDpi);
    assert.equal(native.probe.slintScale, 1);
    assert.equal(browser.probe.layout, native.probe.layout ?? native.probe.selectedLayout);
    const observed = measureBrowser(browser.probe, browser.read);
    const reference = measureWindowsImeEditors(native.probe, native.read);
    return {
      browserClient: browser.probe.cases[0].client, nativeClient: reference.client,
      cases: observed.map((row, i) => {
        const source = native.probe.cases[i];
        const measured = reference.cases[i];
        const {offset} = source.caret;
        const {value, commit} = source.selected;
        assert.equal(row.initialValue, value.slice(0, offset) + value.slice(offset + commit.length));
        assert.equal(row.firstReturn, source.firstReturn.commit);
        assert.equal(row.plainValue, source.plainReturn.value);
        assert.equal(row.ordinarySubmit, row.name === 'single' ? source.plainReturn.accepts : 0);
        assert.equal(row.ordinaryNewline, row.name !== 'single');
        return {
          ...row, nativeCaret: measured.caret, nativeEditor: measured.editor,
          nativeSelection: measured.selection, nativeCancel: measured.cancellation,
          nativeCallbacks: {cancelEdits: 0, selectionEdits: source.selected.edits, firstReturnEdits: source.firstReturn.edits},
          browserAdvance: relative(row.caret, row.firstCaret), nativeAdvance: relative(measured.caret, measured.first),
        };
      }),
    };
  });
  const [base, moved] = profiles;
  const movement = relative(moved.nativeClient, base.nativeClient);
  assert.deepEqual(relative(moved.browserClient, base.browserClient), movement);
  for (const [index, caseInfo] of moved.cases.entries()) {
    const first = base.cases[index];
    for (const point of ['caret', 'editor', 'browserViewportOrigin', 'nativeCaret']) {
      assert.deepEqual(relative(caseInfo[point], first[point]), movement, 'Client move did not translate ' + point + '.');
    }
    for (const point of ['cancel', 'selection', 'returnPanel']) {
      assert.deepEqual(relative(caseInfo[point].bounds, first[point].bounds), movement, 'Client move did not translate ' + point + '.');
    }
  }
  console.log(JSON.stringify({movement, profiles}, null, 2));
}
