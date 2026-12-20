// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile, writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {join} from 'node:path';

const require = createRequire(import.meta.url);
const sources = [
  ['@react-spectrum/s2', 'packages/@react-spectrum/s2/src/ListView.tsx', 'listRowFocusRing and ListViewItem'],
  ['@react-spectrum/s2', 'packages/@react-spectrum/s2/src/Checkbox.tsx', 'checkbox paint and focus ring'],
  ['react-aria-components', 'packages/react-aria-components/src/GridList.tsx', 'row and selection checkbox composition'],
  ['react-aria', 'packages/react-aria/src/selection/useSelectableCollection.ts', 'onFocus and Tab handling'],
  ['react-aria', 'packages/react-aria/src/selection/useSelectableItem.ts', 'row keyboard selection and action'],
  ['react-aria', 'packages/react-aria/src/interactions/usePress.ts', 'initial and repeated keydown, keyup'],
  ['react-aria', 'packages/react-aria/src/toggle/useToggle.ts', 'checkbox input change']
];
const context = {locale: 'en-US', viewport: {width: 420, height: 240}, deviceScaleFactor: 1,
  reducedMotion: 'no-preference', forcedColors: 'none'};
const reverse = ['reverse-entry', 'Shift+Tab'];
const forward = ['forward-entry', 'Tab'];
const next = ['next-row', 'ArrowDown'];
const previous = ['previous-row', 'ArrowUp'];
const exit = ['forward-exit', 'Tab'];
const reentry = ['reverse-reentry', 'Shift+Tab'];
const space = [['space-down', 'Space', 'down'], ['space-repeat', 'Space', 'down'], ['space-up', 'Space', 'up']];
const enter = [['enter-down', 'Enter', 'down'], ['enter-repeat', 'Enter', 'down'], ['enter-up', 'Enter', 'up']];
const blur = ['blur', '#after', 'focus'];
const remove = ['remove-remembered', 'c', 'remove'];

const cases = [
  {name: 'single-empty', mode: 'single', steps: [reverse, previous, exit, reentry],
    receivers: ['c:checkbox', 'a:row', 'after', 'a:row']},
  {name: 'single-first', mode: 'single', selected: 'a', steps: [reverse, next, exit, reentry],
    receivers: ['a:row', 'c:row', 'after', 'c:checkbox']},
  {name: 'single-tail', mode: 'single', selected: 'c', steps: [reverse, previous, exit, reentry],
    receivers: ['c:checkbox', 'a:row', 'after', 'a:row']},
  {name: 'multiple-empty', steps: [reverse, previous, exit, reentry],
    receivers: ['c:checkbox', 'a:row', 'after', 'a:row']},
  {name: 'multiple-first', selected: 'a', steps: [reverse, next, exit, reentry],
    receivers: ['a:row', 'c:row', 'after', 'c:checkbox']},
  {name: 'multiple-tail', selected: 'c', steps: [reverse, previous, exit, reentry],
    receivers: ['c:checkbox', 'a:row', 'after', 'a:row']},
  {name: 'multiple-both', selected: 'a,c', steps: [reverse, previous, exit, reentry],
    receivers: ['c:checkbox', 'a:row', 'after', 'a:row']},
  {name: 'forward', selected: 'a,c', start: 'before', steps: [forward, next, exit, reentry],
    receivers: ['a:row', 'c:row', 'after', 'c:checkbox']},
  {name: 'no-selection', mode: 'none', steps: [reverse, previous, exit, reentry],
    receivers: ['c:row', 'a:row', 'after', 'a:row']},
  {name: 'highlight', mode: 'single', style: 'highlight', selected: 'c', steps: [reverse, previous, exit, reentry],
    receivers: ['c:row', 'a:row', 'after', 'a:row']},
  {name: 'excluded-checkboxes', mode: 'single', selected: 'c', excludeCheckboxes: true,
    steps: [reverse, previous, exit, reentry], receivers: ['c:row', 'a:row', 'after', 'a:row']},
  {name: 'disabled-tail-selected', mode: 'single', count: 6, disabled: 'b,f', selected: 'e',
    steps: [reverse, previous, exit, reentry], receivers: ['e:checkbox', 'd:row', 'after', 'd:row']},
  {name: 'disabled-tail-first', mode: 'single', count: 6, disabled: 'b,f', selected: 'a',
    steps: [reverse, next, exit, reentry], receivers: ['a:row', 'c:row', 'after', 'c:row']},
  {name: 'disabled-tail-empty', count: 6, disabled: 'b,f', steps: [reverse, previous, exit, reentry],
    receivers: ['e:checkbox', 'd:row', 'after', 'd:row']},
  {name: 'all-disabled', disabled: 'a,b,c', steps: [reverse, previous, exit, reentry],
    receivers: ['grid', 'grid', 'after', 'grid']},
  {name: 'virtual-empty', count: 10000, steps: [reverse, previous, exit, reentry],
    receivers: ['row-9999:row', 'row-9998:row', 'after', 'row-9998:row']},
  {name: 'virtual-mounted-tail-selected', mode: 'single', count: 10000, selectMountedTail: true,
    steps: [reverse, previous, exit, reentry], receivers: ['f:checkbox', 'e:row', 'after', 'e:row']},
  {name: 'virtual-offscreen-selected', count: 10000, selected: 'row-9999', steps: [reverse, previous, exit, reentry],
    receivers: ['row-9999:row', 'row-9998:row', 'after', 'row-9998:row']},
  {name: 'remembered-removed', selected: 'a', steps: [reverse, next, exit, remove, reentry],
    receivers: ['a:row', 'c:row', 'after', 'after', 'a:checkbox']},
  {name: 'checkbox-space', selected: 'a,c', steps: [reverse, ...space],
    receivers: Array(4).fill('c:checkbox')},
  {name: 'unchecked-checkbox-space', steps: [reverse, ...space], receivers: Array(4).fill('c:checkbox')},
  {name: 'reentered-checkbox-space', selected: 'a', steps: [reverse, next, exit, reentry, ...space],
    receivers: ['a:row', 'c:row', 'after', ...Array(4).fill('c:checkbox')]},
  {name: 'row-space', selected: 'a,c', steps: [reverse, previous, next, ...space],
    receivers: ['c:checkbox', 'a:row', ...Array(4).fill('c:row')]},
  {name: 'single-row-space', mode: 'single', selected: 'a', steps: [reverse, next, ...space],
    receivers: ['a:row', ...Array(4).fill('c:row')]},
  {name: 'checkbox-space-blur', selected: 'c', steps: [reverse, ...space.slice(0, 2), blur, space[2]],
    receivers: ['c:checkbox', 'c:checkbox', 'c:checkbox', 'after', 'after']},
  {name: 'checkbox-space-removed', selected: 'a', steps: [reverse, next, exit, reentry, ...space.slice(0, 2), remove, space[2]],
    receivers: ['a:row', 'c:row', 'after', 'c:checkbox', 'c:checkbox', 'c:checkbox', 'a:row', 'a:row']},
  // Alpha is the shared fixture's only action item. Disabling Bravo makes
  // Alpha's checkbox the last Tab candidate while keeping a disabled tail.
  {name: 'checkbox-space-action', count: 2, action: true, steps: [reverse, ...space],
    receivers: Array(4).fill('a:checkbox')},
  {name: 'checkbox-enter', count: 2, steps: [reverse, ...enter], receivers: Array(4).fill('a:checkbox')},
  {name: 'checkbox-enter-action', count: 2, action: true, steps: [reverse, ...enter],
    receivers: Array(4).fill('a:checkbox')},
  {name: 'checkbox-enter-action-selected', count: 2, action: true, selected: 'a', steps: [reverse, ...enter],
    receivers: Array(4).fill('a:checkbox')},
  {name: 'row-enter-action', start: 'before', count: 2, action: true, steps: [forward, ...enter],
    receivers: Array(4).fill('a:row')},
  {name: 'dark-focus', theme: 'dark', selected: 'a,c', steps: [reverse, previous, next],
    receivers: ['c:checkbox', 'a:row', 'c:row']}
];

function installCapture() {
  function describe(node) {
    if (!(node instanceof Element)) return null;
    const row = node.closest('[role=row][data-key]');
    const checkbox = row?.querySelector('input[type=checkbox]');
    const part = node === row ? 'row' : node === checkbox ? 'checkbox'
      : node.matches('#before, #after') ? node.id : node.matches('[role=grid]') ? 'grid' : 'other';
    return {
      part, ownerKey: row?.dataset.key ?? null, ownKey: node.dataset.key ?? null,
      tag: node.tagName, type: node.getAttribute('type'), role: node.getAttribute('role'),
      label: node.getAttribute('aria-label') ?? (part === 'before' || part === 'after' ? node.textContent : null),
      tabIndex: node.tabIndex, disabled: node.matches(':disabled, [aria-disabled=true]'),
      focusVisible: node.matches(':focus-visible')
    };
  }

  function readOutlines(row) {
    if (!row) return [];
    return [row, ...row.querySelectorAll('*')].flatMap(node => {
      const css = getComputedStyle(node);
      if (css.outlineStyle === 'none' || parseFloat(css.outlineWidth) === 0) return [];
      const part = node.matches('input[type=checkbox]') ? 'checkbox-input' : node.closest('label') ? 'checkbox' : 'row';
      return [{part, tag: node.tagName, style: css.outlineStyle, color: css.outlineColor,
        width: parseFloat(css.outlineWidth), offset: parseFloat(css.outlineOffset),
        size: [node.offsetWidth, node.offsetHeight]}];
    });
  }

  const events = [];
  for (const kind of ['focusin', 'focusout', 'keydown', 'keyup', 'click', 'input', 'change']) {
    document.addEventListener(kind, event => {
      events.push({kind, target: describe(event.target), related: describe(event.relatedTarget), trusted: event.isTrusted,
        ...(event instanceof KeyboardEvent && {key: event.key, repeat: event.repeat, shift: event.shiftKey})});
    }, true);
  }
  window.readCheckboxEntry = () => {
    const grid = document.querySelector('#subject [role=grid]');
    const active = document.activeElement;
    const row = active.closest('[role=row][data-key]');
    const checkbox = row?.querySelector('input[type=checkbox]');
    const label = checkbox?.closest('label');
    const rows = [...grid.querySelectorAll('[role=row][data-key]')];
    const flags = node => node ? {
      focused: node.hasAttribute('data-focused'), focusVisible: node.hasAttribute('data-focus-visible'),
      pressed: node.hasAttribute('data-pressed')
    } : null;
    const rowBounds = row?.getBoundingClientRect();
    const gridBounds = grid.getBoundingClientRect();
    return {
      receiver: describe(active), eventWindowFocused: document.hasFocus(), gridTabIndex: grid.tabIndex,
      rowState: flags(row), checkboxState: checkbox ? {...flags(label), checked: checkbox.checked} : null,
      outlines: readOutlines(row), focusRowVisible: !rowBounds ||
        (rowBounds.top >= gridBounds.top - 0.25 && rowBounds.bottom <= gridBounds.bottom + 0.25),
      mountedKeys: rows.map(node => node.dataset.key), scrollTop: grid.scrollTop,
      mountedCheckboxes: [...grid.querySelectorAll('input[type=checkbox]')].map(describe),
      mountedSelectedKeys: rows.filter(node => node.getAttribute('aria-selected') === 'true').map(node => node.dataset.key),
      tabCandidates: [...grid.querySelectorAll('[tabindex], input')].map(describe)
        .filter(node => node.tabIndex >= 0 && !node.disabled),
      fixtureEvents: [...window.fixtureEvents], events: events.splice(0)
    };
  };
}

async function snapshot(page, seed) {
  const state = await page.evaluate(async () => {
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    return window.readCheckboxEntry();
  });
  const selectionCallbacks = state.fixtureEvents.filter(([kind]) => kind === 'selection').map(([, keys]) => keys);
  const actionCallbacks = state.fixtureEvents.filter(([kind]) => kind === 'action').map(([, key]) => key);
  return {...state, selectedKeys: selectionCallbacks.at(-1) ?? seed, selectionCallbacks, actionCallbacks,
    selectionCallbackCount: selectionCallbacks.length, actionCallbackCount: actionCallbacks.length};
}

function receiverKey(node) {
  return node?.ownerKey ? node.ownerKey + ':' + node.part : node?.part;
}

async function performStep(page, [, key, method = 'press']) {
  if (method === 'focus') await page.locator(key).focus();
  else if (method === 'remove') {
    await page.evaluate(id => window.removeFixtureRow(id), key);
    await page.locator('#subject [role=row][data-key=' + JSON.stringify(key) + ']').waitFor({state: 'detached'});
  } else await page.keyboard[method](key);
}

async function captureCase(page, origin, spec) {
  const {name, mode = 'multiple', style = 'checkbox', count = 3, disabled = 'b', action = false,
    start = 'after', selected = '', excludeCheckboxes = false, selectMountedTail = false} = spec;
  const params = new URLSearchParams({mode, style, count, disabled});
  if (action) params.set('action', '');
  if (selected) params.set('selected', selected);
  const mount = async () => {
    await page.goto(origin + '/?' + params);
    await page.getByRole('grid', {name: 'Files'}).waitFor();
  };
  await mount();
  if (selectMountedTail) {
    const tail = (await snapshot(page, [])).tabCandidates.at(-1);
    assert.equal(tail?.part, 'checkbox', name);
    assert.notEqual(tail.ownerKey, 'row-9999', name);
    params.set('selected', tail.ownerKey);
    await mount();
  }
  if (excludeCheckboxes) {
    await page.locator('#subject input[type=checkbox]:enabled').evaluateAll(nodes => {
      for (const node of nodes) node.tabIndex = -1;
    });
  }
  const seed = params.get('selected')?.split(',') ?? [];
  await page.locator('#' + start).focus();
  const initial = await snapshot(page, seed);
  const steps = [];
  for (const operation of spec.steps) {
    await performStep(page, operation);
    steps.push({step: operation[0], input: operation[1], method: operation[2] ?? 'press', ...await snapshot(page, seed)});
  }
  return {name, configuration: {mode, style, count, disabled: disabled.split(','), action, start,
    seed, excludeCheckboxes, selectMountedTail}, initial, steps};
}

function verifyReceivers({name, configuration, initial, steps}, expected) {
  assert.equal(initial.receiver.part, configuration.start, name + ' start');
  assert([initial, ...steps].every(state => state.eventWindowFocused && state.focusRowVisible), name + ' visible focus');
  assert.deepEqual(steps.map(step => receiverKey(step.receiver)), expected, name + ' settled receivers');
  for (const [index, state] of steps.entries()) {
    if (state.method === 'focus' || state.method === 'remove') continue;
    const edge = state.method === 'up' ? 'keyup' : 'keydown';
    const key = state.input === 'Space' ? ' ' : state.input === 'Shift+Tab' ? 'Tab' : state.input;
    const keyboard = state.events.find(event => event.kind === edge && event.key === key);
    assert(keyboard?.trusted, name + ' ' + state.step + ' trusted ' + edge);
    assert.equal(keyboard.repeat, state.step.endsWith('-repeat'), name + ' ' + state.step + ' repeat');
    assert.equal(receiverKey(keyboard.target), receiverKey((steps[index - 1] ?? initial).receiver), name + ' ' + state.step);
  }
}

function verifyFocusPath(result, step, path) {
  const events = result.steps.find(state => state.step === step).events.filter(event => event.kind.startsWith('focus'));
  const expected = path.slice(1).flatMap((to, i) => [
    ['focusout', path[i], to], ['focusin', to, path[i]]
  ]);
  assert(events.every(event => event.trusted), result.name + ' trusted focus events');
  assert.deepEqual(events.map(event => [event.kind, receiverKey(event.target), receiverKey(event.related)]),
    expected, result.name + ' ' + step + ' focus path');
}

const effects = {
  highlight: ['previous-row', 'selection', ['a']],
  'checkbox-space': ['space-up', 'selection', ['a']],
  'unchecked-checkbox-space': ['space-up', 'selection', ['c']],
  'reentered-checkbox-space': ['space-up', 'selection', ['a', 'c']],
  'row-space': ['space-down', 'selection', ['a']],
  'single-row-space': ['space-down', 'selection', ['c']],
  'checkbox-space-action': ['space-up', 'selection', ['a']],
  'checkbox-enter': ['enter-down', 'selection', ['a']],
  'checkbox-enter-action': ['enter-up', 'action', 'a'],
  'row-enter-action': ['enter-up', 'action', 'a']
};

function verifyEffectsAndPaint(result) {
  const {name, configuration, initial, steps, colorScheme} = result;
  const effect = effects[name];
  let expectedEvents = [];
  const focusColor = colorScheme === 'dark' ? 'rgb(64, 105, 253)' : 'rgb(75, 117, 255)';
  for (const state of [initial, ...steps]) {
    const message = name + ' ' + (state.step ?? 'initial');
    if (effect && state.step === effect[0]) expectedEvents = [effect.slice(1)];
    assert.deepEqual(state.fixtureEvents, expectedEvents, message + ' callbacks');
    const {part, ownerKey} = state.receiver;
    if (part === 'checkbox') {
      assert.equal(state.receiver.tag, 'INPUT', message);
      assert.equal(state.receiver.type, 'checkbox', message);
      assert.equal(state.receiver.ownKey, null, message);
      assert.equal(state.receiver.label, 'Select', message);
      assert(state.checkboxState.focusVisible, message);
      assert(!state.rowState.focusVisible, message);
      assert.equal(state.checkboxState.checked, state.selectedKeys.includes(ownerKey), message);
      assert.deepEqual(state.outlines, [
        {part: 'checkbox-input', tag: 'INPUT', style: 'auto', color: 'rgb(16, 16, 16)', width: 1, offset: 2, size: [13, 13]},
        {part: 'checkbox', tag: 'DIV', style: 'solid', color: focusColor, width: 2, offset: 2, size: [16, 16]}
      ], message + ' checkbox outlines');
    } else if (part === 'row') {
      assert.equal(state.receiver.ownKey, ownerKey, message);
      assert(state.rowState.focusVisible, message);
      assert(!state.checkboxState?.focusVisible, message);
      const [outline] = state.outlines;
      assert.equal(state.outlines.length, 1, message);
      assert.deepEqual([outline.part, outline.style, outline.color, outline.width, outline.offset, outline.size[0]],
        ['row', 'solid', focusColor, 2, -2, 318], message + ' row outline');
    } else {
      assert.deepEqual(state.outlines, [], message + ' collection outlines');
    }
    const spaceHeld = state.step === 'space-down' || state.step === 'space-repeat';
    const enterHeld = state.step === 'enter-down' || state.step === 'enter-repeat';
    assert.equal(Boolean(state.checkboxState?.pressed), spaceHeld && part === 'checkbox', message + ' checkbox pressed');
    assert.equal(Boolean(state.rowState?.pressed), enterHeld || (spaceHeld && part === 'row'), message + ' row pressed');
    const inputEvents = state.events.filter(event => ['click', 'input', 'change'].includes(event.kind));
    if (effect?.[0] === 'space-up' && state.step === 'space-up') {
      assert.deepEqual(inputEvents.map(event => [event.kind, receiverKey(event.target), event.trusted]),
        ['click', 'input', 'change'].map(kind => [kind, receiverKey(state.receiver), true]), message);
    } else assert.deepEqual(inputEvents, [], message + ' input events');
  }
  if (configuration.count === 10000) {
    assert.equal(receiverKey(initial.tabCandidates.at(-1)), 'f:checkbox', name + ' initial mounted tail');
    assert(steps.every(state => state.scrollTop > 0 && state.mountedKeys.length < 20), name + ' bounded realization');
  }
}

function verifyControls(results) {
  const byName = new Map(results.map(result => [result.name, result]));
  for (const spec of cases) {
    const result = byName.get(spec.name);
    verifyReceivers(result, spec.receivers);
    verifyEffectsAndPaint(result);
  }
  const first = byName.get('single-first');
  verifyFocusPath(first, 'reverse-entry', ['after', 'c:checkbox', 'a:row']);
  verifyFocusPath(first, 'forward-exit', ['c:row', 'c:checkbox', 'after']);
  verifyFocusPath(first, 'reverse-reentry', ['after', 'c:checkbox']);
  assert.deepEqual(first.steps.slice(0, 2).map(state => state.outlines[0].size), [[318, 40], [318, 41]]);
  verifyFocusPath(byName.get('multiple-both'), 'reverse-reentry', ['after', 'c:checkbox', 'a:row']);
  verifyFocusPath(byName.get('forward'), 'forward-entry', ['before', 'grid', 'a:row']);
  verifyFocusPath(byName.get('virtual-empty'), 'reverse-entry', ['after', 'f:checkbox', 'row-9999:row']);
  verifyFocusPath(byName.get('remembered-removed'), 'reverse-reentry', ['after', 'a:checkbox']);
  verifyFocusPath(byName.get('checkbox-space-blur'), 'blur', ['c:checkbox', 'after']);
  for (const name of ['no-selection', 'highlight']) {
    assert.deepEqual(byName.get(name).initial.mountedCheckboxes, [], name + ' renders no checkbox');
  }
  const excluded = byName.get('excluded-checkboxes').initial;
  assert.deepEqual(excluded.mountedCheckboxes.filter(node => !node.disabled).map(node => node.tabIndex), [-1, -1]);
  for (const name of ['disabled-tail-selected', 'disabled-tail-first', 'disabled-tail-empty']) {
    const checkboxes = byName.get(name).initial.mountedCheckboxes;
    assert.equal(checkboxes.at(-1).ownerKey, 'f', name);
    assert(checkboxes.at(-1).disabled, name + ' disabled tail');
  }
}

function tsvLines(results) {
  return results.flatMap(({name, steps}) => steps.map(state => [
    name, state.step, state.receiver.part, state.receiver.ownerKey ?? '',
    [...state.selectedKeys].sort().join(','), state.selectionCallbackCount, state.actionCallbackCount
  ].join('\t'))).join('\n') + '\n';
}

function tsvConfigurations(results) {
  return results.map(({name, colorScheme, configuration}) => [
    name, configuration.mode, configuration.style, configuration.count, configuration.disabled.join(','),
    configuration.action, configuration.start, configuration.seed.join(','), configuration.excludeCheckboxes, colorScheme
  ].join('\t')).join('\n') + '\n';
}

export async function captureCheckboxEntry(browser, origin, output) {
  assert.equal(browser.version(), '141.0.7390.37');
  assert.equal(require('playwright/package.json').version, '1.56.1');
  const fixture = 'collections.jsx';
  const fixtureHash = createHash('sha256').update(await readFile(new URL(fixture, import.meta.url))).digest('hex');
  const report = {
    environment: {...context, platform: process.platform, arch: process.arch, headless: true,
      chromium: browser.version(), playwright: require('playwright/package.json').version,
      fixture: 'reference/' + fixture, fixtureSha256: fixtureHash,
      upstreams: sources.map(([name, path, subject]) => {
        const {version, gitHead} = require(name + '/package.json');
        return {package: name, version, revision: gitHead, path, subject};
      })},
    cases: []
  };
  for (const colorScheme of ['light', 'dark']) {
    const page = await browser.newPage({...context, colorScheme});
    const pageErrors = [];
    page.on('pageerror', error => pageErrors.push(error.message));
    try {
      await page.route('**/*', route => new URL(route.request().url()).origin === origin
        ? route.continue() : route.abort());
      await page.addInitScript(installCapture);
      for (const spec of cases.filter(spec => (spec.theme ?? 'light') === colorScheme)) {
        const result = await captureCase(page, origin, spec);
        report.cases.push({...result, colorScheme});
      }
    } finally {
      await page.close();
    }
    assert.deepEqual(pageErrors, [], colorScheme + ' page errors');
  }
  verifyControls(report.cases);
  await writeFile(join(output, 'listview-checkbox-entry.json'), JSON.stringify(report, null, 2) + '\n');
  await writeFile(join(output, 'listview-checkbox-entry.tsv'), tsvLines(report.cases));
  await writeFile(join(output, 'listview-checkbox-config.tsv'), tsvConfigurations(report.cases));
  console.log(report.cases.length, 'ListView checkbox entry controls recorded');
}
