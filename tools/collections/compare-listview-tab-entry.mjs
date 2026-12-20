// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';

const [directory, profile, ...extra] = process.argv.slice(2);
assert(directory && !directory.startsWith('--') && !extra.length &&
  (profile === undefined || profile === '--checkbox-receiver'),
  'Usage: node tools/collections/compare-listview-tab-entry.mjs <receipt-directory> [--checkbox-receiver]');
const checkboxReceiver = profile === '--checkbox-receiver';

const endpoints = {wayland: '/mnt/wslg/runtime-dir/wayland-0', x11: '/mnt/wslg/.X11-unix/X0'};
const rowNames = ['Alpha', 'Bravo', 'Charlie'];
const rowKeys = {Alpha: 'a', Bravo: 'b', Charlie: 'c'};
const selections = {none: [], single: ['Alpha'], multiple: ['Alpha', 'Charlie']};
const focusEvent = 'object:state-changed:focused';

function connectedSockets(trace, pid) {
  const prefix = new RegExp(`^${pid}\\s+`);
  const sockets = new Set();
  let pending;
  for (const line of trace.split(/\r?\n/)) {
    if (!prefix.test(line)) continue;
    const call = line.replace(prefix, '').trimEnd();
    const direct = call.match(/^connect\(\d+, \{sa_family=AF_UNIX, sun_path="([^"]+)"\}, \d+\)\s+= 0$/);
    const unfinished = call.match(/^connect\(\d+, \{sa_family=AF_UNIX, sun_path="([^"]+)"\}, \d+ <unfinished \.\.\.>$/);
    if (direct) sockets.add(direct[1]);
    if (pending && /^<\.\.\. connect resumed>\)\s+= 0$/.test(call)) sockets.add(pending);
    pending = unfinished?.[1];
  }
  return sockets;
}

function load(client, protocol, scenario) {
  const base = join(directory, `${client}-${protocol}-${scenario}`);
  const {mode, stages, pid, endpoint, protocol: measured, browser, spectrum, tabEntry} =
    JSON.parse(readFileSync(`${base}.json`, 'utf8'));
  assert.equal(mode, client, 'client mode');
  assert.deepEqual(stages, {}, 'unexpected stages');
  assert.equal(measured, protocol, 'requested protocol');
  assert.equal(endpoint, endpoints[protocol], 'projected display endpoint');
  assert(Number.isSafeInteger(pid) && pid > 0, 'invalid AT-SPI provider PID');
  const sockets = connectedSockets(readFileSync(`${base}.connect`, 'utf8'), pid);
  assert(sockets.has(endpoint) || (protocol === 'x11' && sockets.has('/tmp/.X11-unix/X0')),
    `No successful ${protocol} display connection from provider PID ${pid}`);
  if (client === 'browser') {
    assert.equal(browser, '141.0.7390.37', 'Chromium version');
    assert.equal(spectrum, '1.8.2', 'Spectrum version');
  }
  assert.equal(tabEntry?.scenario, scenario, 'selection scenario');
  assert(Number.isSafeInteger(tabEntry.window) && tabEntry.window > 0, 'invalid projected window');
  return tabEntry;
}

function checkNode(node, name, roles) {
  assert.deepEqual(Object.keys(node).sort(), ['name', 'path', 'role'], 'unexpected AT-SPI summary fields');
  assert.equal(node.name, name, 'AT-SPI name');
  assert(roles.includes(node.role), `unexpected role for ${name}: ${node.role}`);
  assert.match(node.path, /^\/org\/a11y\/atspi\/accessible\/(?:[A-Za-z0-9_]+\/)*[A-Za-z0-9_]+$/,
    `invalid AT-SPI object path for ${name}`);
}

function checkSample(sample, expected, previousSerial = 0) {
  const {client, window, node, selected, checked, rememberedKey = '', ownerKey = ''} = expected;
  assert.equal(sample.foreground, window, 'fixture window lost foreground ownership');
  assert.deepEqual(sample.focus, [node], 'expected sole AT-SPI focus on the exact target');
  assert.deepEqual(sample.selected, selected, 'selected row identities changed');
  assert.deepEqual(sample.checked, checked, 'checked checkbox identities changed');

  const {model} = sample;
  const selectedKeys = selected.map(row => rowKeys[row.name]);
  assert.match(model.serial, /^[1-9]\d*$/, 'invalid sample serial');
  const serial = Number(model.serial);
  assert(Number.isSafeInteger(serial) && serial > previousSerial, 'stale or out-of-order sample');
  assert.equal(model.userChanges, 0, 'unexpected user selection change');
  if (client === 'browser') {
    const checkbox = node.role === 'check-box';
    assert.equal(model.documentFocused, true, 'browser document lost focus');
    assert.equal(model.focus, checkbox ? '' : node.name, 'browser active element text');
    assert.equal(model.focusedKey, rowKeys[node.name] ?? '', 'browser active element key');
    assert.equal(model.ownerKey, ownerKey, 'browser active element owning row key');
    assert.deepEqual(model.selected, selectedKeys, 'browser selected keys');
    assert.deepEqual(model.rows, Object.values(rowKeys), 'browser DOM row keys');
    assert(Number.isFinite(model.scroll) && model.scroll >= 0, 'invalid browser scroll sample');
  } else {
    const allowedKeys = node.name === 'Copy' ? ['', rememberedKey] : [ownerKey];
    assert(allowedKeys.includes(model.focusedKey), `unexpected controller focus key: ${model.focusedKey}`);
    assert.equal(model.selected, selectedKeys.join(','), 'controller selected keys');
    assert.equal(model.actions, '', 'unexpected controller row action');
    assert(Number.isSafeInteger(model.delegates) && model.delegates > 0, 'invalid controller delegate count');
    assert(Number.isSafeInteger(model.modelReads) && model.modelReads >= 0, 'invalid controller model read count');
  }
  return serial;
}

function checkTransition(events, from, to) {
  const loss = {type: focusEvent, source: from, value: 0};
  const gain = {type: focusEvent, source: to, value: 1};
  const lossFirst = events[0]?.value === 0;
  assert.deepEqual(events, lossFirst ? [loss, gain] : [gain, loss],
    `expected one focus loss from ${from.name} and one focus gain on ${to.name}`);
  return lossFirst ? 'loss-first' : 'gain-first';
}

function check(client, protocol, scenario) {
  try {
    const {window, before, rows, checkboxes, steps} = load(client, protocol, scenario);
    assert.equal(rows.length, rowNames.length, 'unexpected provider row count');
    rows.forEach((row, index) => checkNode(row, rowNames[index], ['table-row']));
    const checkboxRows = scenario === 'none' ? [] : ['Alpha', 'Charlie'];
    assert.equal(checkboxes.length, checkboxRows.length, 'unexpected provider checkbox count');
    checkboxes.forEach((node, index) => checkNode(node, `Select ${checkboxRows[index]}`, ['check-box']));
    const [copy] = before.focus;
    checkNode(copy, 'Copy', ['button', 'push-button']);
    const nodes = Object.fromEntries([copy, ...rows].map(node => [node.name, node]));
    const selected = selections[scenario].map(name => nodes[name]);
    const checked = selections[scenario].map(name => checkboxes[checkboxRows.indexOf(name)]);
    const identities = [copy, ...rows, ...checkboxes];
    assert.equal(new Set(identities.map(node => node.path)).size, identities.length, 'AT-SPI paths overlap');

    const initial = scenario === 'single' ? nodes.Alpha : nodes.Charlie;
    const moved = scenario === 'single' ? nodes.Charlie : nodes.Alpha;
    const arrow = scenario === 'single' ? 'arrow-down' : 'arrow-up';
    assert.deepEqual(steps.map(step => step.key), ['shift-tab', arrow, 'tab', 'shift-tab'], 'key sequence');

    const expected = {client, window, selected, checked};
    let serial = checkSample(before, {...expected, node: copy});
    const targets = [initial, moved, copy, moved];
    let from = copy;
    return steps.map(({key, after, events}, index) => {
      const target = targets[index];
      // These reverse entries retain focus on the mounted Charlie checkbox.
      const focusesCheckbox = (client === 'browser' || checkboxReceiver) && key === 'shift-tab' &&
        target.name === 'Charlie' && scenario !== 'none';
      const to = focusesCheckbox ? checkboxes[checkboxRows.indexOf('Charlie')] : target;
      try {
        serial = checkSample(after, {...expected,
          node: to, rememberedKey: rowKeys[moved.name], ownerKey: rowKeys[target.name],
        }, serial);
        const order = checkTransition(events, from, to);
        const transition = {key, from: from.name, to: to.name, order, events};
        from = to;
        return transition;
      } catch (error) {
        throw new Error(`step ${index + 1} (${key}): ${error.message}`, {cause: error});
      }
    });
  } catch (error) {
    throw new Error(`${client} ${protocol} ${scenario}: ${error.message}`, {cause: error});
  }
}

const comparisons = [];
const orderDifferences = [];
const targetDifferences = [];
for (const protocol of ['wayland', 'x11']) {
  for (const scenario of Object.keys(selections)) {
    const browser = check('browser', protocol, scenario);
    const extended = check('extended', protocol, scenario);
    comparisons.push({protocol, scenario, browser, extended});
    browser.forEach((browserStep, index) => {
      const extendedStep = extended[index];
      const transition = {protocol, scenario, step: index + 1, key: browserStep.key};
      if (browserStep.order !== extendedStep.order) {
        orderDifferences.push({...transition, browser: browserStep.order, extended: extendedStep.order});
      }
      if (browserStep.to !== extendedStep.to) {
        targetDifferences.push({...transition,
          browser: browserStep.events.find(event => event.value === 1).source,
          extended: extendedStep.events.find(event => event.value === 1).source});
      }
    });
  }
}
if (checkboxReceiver) {
  assert.deepEqual(targetDifferences, [], 'checkbox receiver targets differ between providers');
}
console.log(JSON.stringify({comparisons, targetDifferences, orderDifferences}, null, 2));
