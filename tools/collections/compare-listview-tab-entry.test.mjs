// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {fileURLToPath} from 'node:url';

const comparator = fileURLToPath(new URL('./compare-listview-tab-entry.mjs', import.meta.url));
const focusEvent = 'object:state-changed:focused';
const endpoints = {wayland: '/mnt/wslg/runtime-dir/wayland-0', x11: '/mnt/wslg/.X11-unix/X0'};
const cases = [
  {scenario: 'none', selected: [], first: 'Charlie', arrow: 'arrow-up', moved: 'Alpha'},
  {scenario: 'single', selected: ['a'], first: 'Alpha', arrow: 'arrow-down', moved: 'Charlie'},
  {scenario: 'multiple', selected: ['a', 'c'], first: 'Charlie', arrow: 'arrow-up', moved: 'Alpha'},
];

function fixture(mode, protocol, {scenario, selected, first, arrow, moved}, checkboxReceiver) {
  const browser = mode === 'browser';
  const key = {Alpha: 'a', Bravo: 'b', Charlie: 'c', 'Select Charlie': 'c', Copy: ''};
  const node = (name, role, id) => ({name, role, path: `/org/a11y/atspi/accessible/${browser ? id : `0/${id}`}`});
  const rows = [node('Alpha', 'table-row', 1), node('Bravo', 'table-row', 2), node('Charlie', 'table-row', 3)];
  const copy = node('Copy', browser ? 'button' : 'push-button', 4);
  const checkboxRows = scenario === 'none' ? [] : rows.filter(row => row.name !== 'Bravo');
  const checkboxes = checkboxRows.map((row, index) => node(`Select ${row.name}`, 'check-box', index + 5));
  const nodes = Object.fromEntries([copy, ...rows, ...checkboxes].map(object => [object.name, object]));
  const picked = rows.filter(row => selected.includes(key[row.name]));
  const checked = picked.map(row => nodes[`Select ${row.name}`]);
  const window = browser ? 1000 : 2000;
  const sample = (name, index) => ({
    foreground: window, focus: [nodes[name]], selected: picked, checked,
    model: {
      serial: String(index + 3), userChanges: 0,
      ...(browser ? {
        focus: name === 'Select Charlie' ? '' : name, scroll: 0, documentFocused: true,
        focusedKey: name === 'Select Charlie' ? '' : key[name], ownerKey: key[name], selected, rows: ['a', 'b', 'c'],
      } : {
        focusedKey: index === 3 && protocol === 'wayland' ? key[moved] : key[name],
        selected: selected.join(','), actions: '', delegates: 3, modelReads: 0,
      }),
    },
  });

  const destinations = [first, moved, 'Copy', moved];
  if ((browser || checkboxReceiver) && scenario === 'multiple') destinations[0] = 'Select Charlie';
  if ((browser || checkboxReceiver) && scenario === 'single') destinations[3] = 'Select Charlie';
  const steps = ['shift-tab', arrow, 'tab', 'shift-tab'].map((key, index) => {
    const loss = {type: focusEvent, source: nodes[destinations[index - 1] ?? 'Copy'], value: 0};
    const gain = {type: focusEvent, source: nodes[destinations[index]], value: 1};
    const lossFirst = browser || (protocol === 'x11' && scenario === 'multiple' && index === 1);
    return {key, after: sample(destinations[index], index + 1), events: lossFirst ? [loss, gain] : [gain, loss]};
  });
  const pid = browser ? 16 : 17;
  const endpoint = endpoints[protocol];
  const socket = protocol === 'wayland' ? endpoint : '/tmp/.X11-unix/X0';
  const connect = `${pid}  connect(11, {sa_family=AF_UNIX, sun_path="${socket}"}, 34`;
  const trace = protocol === 'wayland' && browser ? [
    `${connect} <unfinished ...>`,
    `${pid + 1}  connect(11, {sa_family=AF_UNIX, sun_path="/tmp/fixture-bus"}, 20) = 0`,
    `${pid}  <... connect resumed>)            = 0`,
  ].join('\r\n') : `${connect}) = 0\n`;
  return {trace, receipt: {
    mode, stages: {}, pid, endpoint, protocol,
    reader: {marks: ['before', 'shift-tab', arrow, 'tab', 'shift-tab']},
    ...(browser && {browser: '141.0.7390.37', spectrum: '1.8.2'}),
    tabEntry: {scenario, window, before: sample('Copy', 0), rows, checkboxes, steps},
  }};
}

function runMatrix(t, {checkboxReceiver = false, nativeCheckbox = checkboxReceiver, corrupt} = {}) {
  const directory = mkdtempSync(join(tmpdir(), 'listview-tab-entry-'));
  t.after(() => rmSync(directory, {recursive: true, force: true}));
  for (const protocol of ['wayland', 'x11']) {
    for (const spec of cases) {
      for (const mode of ['browser', 'extended']) {
        const {scenario} = spec;
        const stem = `${mode}-${protocol}-${scenario}`;
        // Clone the JSON record to make every sampled object independent, as it is on disk.
        const fixtureData = fixture(mode, protocol, spec, nativeCheckbox);
        fixtureData.receipt = JSON.parse(JSON.stringify(fixtureData.receipt));
        if (stem === corrupt?.stem) corrupt.change(fixtureData);
        writeFileSync(join(directory, `${stem}.json`), JSON.stringify(fixtureData.receipt));
        writeFileSync(join(directory, `${stem}.connect`), fixtureData.trace);
      }
    }
  }
  const args = [comparator, directory];
  if (checkboxReceiver) args.push('--checkbox-receiver');
  const result = spawnSync(process.execPath, args, {encoding: 'utf8'});
  assert.ifError(result.error);
  return result;
}

test('validates both protocols and three selection modes with ordered provider events', t => {
  const result = runMatrix(t);
  assert.equal(result.status, 0, result.stderr);
  const {comparisons, targetDifferences, orderDifferences} = JSON.parse(result.stdout);
  assert.equal(comparisons.length, 6);
  assert.equal(orderDifferences.length, 23);
  assert.deepEqual(orderDifferences[0], {
    protocol: 'wayland', scenario: 'none', step: 1, key: 'shift-tab',
    browser: 'loss-first', extended: 'gain-first',
  });
  assert.deepEqual(targetDifferences.map(({protocol, scenario, step, key}) => [protocol, scenario, step, key]), [
    ['wayland', 'single', 4, 'shift-tab'], ['wayland', 'multiple', 1, 'shift-tab'],
    ['x11', 'single', 4, 'shift-tab'], ['x11', 'multiple', 1, 'shift-tab'],
  ]);
  for (const {browser, extended} of targetDifferences) {
    assert.equal(browser.name, 'Select Charlie');
    assert.equal(browser.role, 'check-box');
    assert.equal(extended.name, 'Charlie');
    assert.equal(extended.role, 'table-row');
  }
  for (const {browser, extended} of comparisons) {
    for (const steps of [browser, extended]) {
      assert.equal(steps.length, 4);
      for (const {from, to, order, events} of steps) {
        const observed = events.map(event => [event.source.name, event.value]);
        assert.deepEqual(observed, order === 'loss-first' ? [[from, 0], [to, 1]] : [[to, 1], [from, 0]]);
      }
    }
  }
  assert.equal(comparisons.at(-1).extended[1].order, 'loss-first');
});

test('requires matching checkbox receivers on both protocols when enabled', t => {
  const result = runMatrix(t, {checkboxReceiver: true});
  assert.equal(result.status, 0, result.stderr);
  const {comparisons, targetDifferences, orderDifferences} = JSON.parse(result.stdout);
  assert.deepEqual(targetDifferences, []);
  assert.equal(orderDifferences.length, 23);
  for (const {scenario, browser, extended} of comparisons) {
    const targets = scenario === 'none' ? ['Charlie', 'Alpha', 'Copy', 'Alpha']
      : scenario === 'single' ? ['Alpha', 'Charlie', 'Copy', 'Select Charlie']
      : ['Select Charlie', 'Alpha', 'Copy', 'Alpha'];
    assert.deepEqual(browser.map(step => step.to), targets);
    assert.deepEqual(extended.map(step => step.to), targets);
  }
});

test('rejects receipts for the other receiver profile', async t => {
  for (const checkboxReceiver of [true, false]) {
    const profile = checkboxReceiver ? 'checkbox receiver' : 'legacy row receiver';
    await t.test(profile, subtest => {
      const result = runMatrix(subtest, {checkboxReceiver, nativeCheckbox: !checkboxReceiver});
      assert.equal(result.status, 1, result.stderr);
      assert.equal(result.stdout, '');
      assert.match(result.stderr, /extended wayland single: step 4 \(shift-tab\): expected sole AT-SPI focus on the exact target/);
    });
  }
});

test('rejects checkbox focus with a stale controller key or an incorrect focus event', async t => {
  const corruptions = [
    ['missing native owner key', 'extended-wayland-single', data => {
      data.receipt.tabEntry.steps[3].after.model.focusedKey = '';
    }, /unexpected controller focus key/],
    ['wrong native receiver path', 'extended-x11-multiple', data => {
      data.receipt.tabEntry.steps[0].after.focus[0].path += '1';
    }, /expected sole AT-SPI focus on the exact target/],
    ['native departure reports loss from the row', 'extended-x11-multiple', data => {
      const {steps, rows} = data.receipt.tabEntry;
      steps[1].events.find(event => event.value === 0).source = rows[2];
    }, /expected one focus loss from Select Charlie and one focus gain on Alpha/],
    ['browser reports row key as direct checkbox key', 'browser-wayland-single', data => {
      data.receipt.tabEntry.steps[3].after.model.focusedKey = 'c';
    }, /browser active element key/],
  ];
  for (const [name, stem, change, message] of corruptions) {
    await t.test(name, subtest => {
      const result = runMatrix(subtest, {checkboxReceiver: true, corrupt: {stem, change}});
      assert.equal(result.status, 1, result.stderr);
      assert.equal(result.stdout, '');
      assert.match(result.stderr, message);
    });
  }
});

test('rejects damaged or contaminated evidence', async t => {
  const browser = 'browser-wayland-multiple';
  const native = 'extended-x11-single';
  const entry = data => data.receipt.tabEntry;
  const step = (data, index = 0) => entry(data).steps[index];
  const corruptions = [
    ['wrong Chromium pin', browser, data => { data.receipt.browser = '141.0.7390.38'; }, /Chromium version/],
    ['wrong Spectrum pin', browser, data => { data.receipt.spectrum = '1.8.1'; }, /Spectrum version/],
    ['wrong protocol', browser, data => { data.receipt.protocol = 'x11'; }, /requested protocol/],
    ['wrong projected endpoint', native, data => { data.receipt.endpoint = '/mnt/wslg/.X11-unix/X01'; }, /display endpoint/],
    ['different provider PID', native, data => { data.trace = data.trace.replace(/^17 /, '170 '); }, /display connection/],
    ['failed display connect', native, data => { data.trace = data.trace.replace('= 0', '= -1 ECONNREFUSED'); }, /display connection/],
    ['wrong display socket', native, data => { data.trace = data.trace.replace('X11-unix/X0', 'X11-unix/X01'); }, /display connection/],
    ['unfinished display connect without same-PID completion', browser,
      data => { data.trace = data.trace.replace('16  <... connect resumed>', '18  <... connect resumed>'); }, /display connection/],
    ['wrong scenario', native, data => { entry(data).scenario = 'none'; }, /selection scenario/],
    ['swapped row identity', browser, data => { entry(data).rows.reverse(); }, /AT-SPI name/],
    ['missing checkbox identity', browser, data => { entry(data).checkboxes.pop(); }, /checkbox count/],
    ['ambiguous AT-SPI path', native, data => { entry(data).rows[2].path = entry(data).rows[0].path; }, /paths overlap/],
    ['wrong initial focus', native, data => { entry(data).before.focus = [entry(data).rows[0]]; }, /AT-SPI name/],
    ['wrong selected object with same name', browser, data => { entry(data).before.selected[0].path += '1'; }, /selected row identities/],
    ['wrong checked object with same name', browser, data => { step(data).after.checked[0].path += '1'; }, /checked checkbox identities/],
    ['wrong key sequence', native, data => { step(data, 1).key = 'arrow-up'; }, /key sequence/],
    ['missing reentry sample', native, data => { entry(data).steps.pop(); }, /key sequence/],
    ['fixture lost foreground', native, data => { step(data).after.foreground++; }, /foreground ownership/],
    ['browser document inactive', browser, data => { step(data).after.model.documentFocused = false; }, /document lost focus/],
    ['browser DOM retained old key on Copy', browser, data => { step(data, 2).after.model.focusedKey = 'a'; }, /active element key/],
    ['browser checkbox in wrong owning row', browser, data => { step(data).after.model.ownerKey = 'a'; }, /owning row key/],
    ['browser row substituted for a checkbox destination', browser,
      data => { step(data).after.focus = [entry(data).rows[2]]; }, /exact target/],
    ['native remembered wrong key on Copy', native, data => { step(data, 2).after.model.focusedKey = 'a'; }, /controller focus key/],
    ['browser user change without selection drift', browser, data => { step(data).after.model.userChanges = 1; }, /user selection change/],
    ['native selection drift', native, data => { step(data, 1).after.model.selected = 'c'; }, /controller selected keys/],
    ['native row action', native, data => { step(data).after.model.actions = 'activate:a'; }, /controller row action/],
    ['stale sample serial', native, data => { step(data).after.model.serial = entry(data).before.model.serial; }, /out-of-order sample/],
    ['right focus name on wrong path', browser, data => { step(data).after.focus[0].path += '2'; }, /exact target/],
    ['duplicate focused row in sample', browser, data => { step(data).after.focus.push(...step(data).after.focus); }, /sole AT-SPI focus/],
    ['intermediate grid focus event', browser, data => {
      step(data).events.splice(1, 0, {type: focusEvent, source: {name: 'Items', role: 'table',
        path: '/org/a11y/atspi/accessible/99'}, value: 1});
    }, /one focus loss/],
    ['dropped focus loss', browser, data => { step(data).events.shift(); }, /one focus loss/],
    ['duplicate row focus event', native, data => { step(data).events.push(step(data).events[0]); }, /one focus loss/],
    ['deactivation event', native, data => { step(data).events[0].type = 'window:deactivate'; }, /one focus loss/],
    ['focus event from wrong path', native, data => { step(data).events[0].source.path += '1'; }, /one focus loss/],
  ];
  for (const [name, stem, change, message] of corruptions) {
    await t.test(name, subtest => {
      const result = runMatrix(subtest, {corrupt: {stem, change}});
      assert.equal(result.status, 1, result.stderr);
      assert.equal(result.stdout, '');
      assert.match(result.stderr, message);
    });
  }
});
