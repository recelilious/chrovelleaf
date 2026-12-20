// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';

const [directory, beforeFlag, ...extra] = process.argv.slice(2);
assert(directory && (!beforeFlag || beforeFlag === '--before') && !extra.length,
  'Pass the directory containing the JSON and strace receipts and optionally --before');
const enabledRows = new Map([['Alpha', 'a'], ['Charlie', 'c']]);
const focusEvent = 'object:state-changed:focused';

function load(client, protocol, scenario, name) {
  const base = join(directory, `${client}-${protocol}-${scenario}-${name}`);
  const {mode, browser, spectrum, pid, endpoint, protocol: measured, rowFocus} =
    JSON.parse(readFileSync(`${base}.json`, 'utf8'));
  const socket = protocol === 'wayland' ? /wayland-0/ : /X11-unix\/X0/;
  const connections = readFileSync(`${base}.connect`, 'utf8').split(/\r?\n/);
  assert.equal(measured, protocol, base);
  assert(endpoint && Number.isInteger(pid) && pid > 0, base);
  assert(connections.some(line => line.startsWith(`${pid} `) && socket.test(line) && line.endsWith('= 0')),
    `No ${protocol} connection from the AT-SPI client's PID in ${base}`);
  assert.equal(mode, client === 'browser' ? 'browser' : 'extended', base);
  if (client === 'browser') {
    assert.equal(browser, '141.0.7390.37', base);
    assert.equal(spectrum, '1.8.2', base);
  }
  assert.equal(rowFocus.scenario, scenario, base);
  assert.equal(rowFocus.target.name, name, base);
  assert.equal(rowFocus.target.role, 'table-row', base);
  assert.match(rowFocus.target.path, /^\/org\/a11y\/atspi\/accessible\/.+/, base);
  assert(rowFocus.window > 0, base);
  return rowFocus;
}

function phase(row, phase, before, expectedName, expectedKey) {
  const after = phase.after;
  assert.equal(after.foreground, row.window);
  assert.deepEqual(after.focus.map(node => node.name), [expectedName]);
  assert.equal(after.model.focusedKey, expectedKey);
  assert.deepEqual(after.selected, row.before.selected);
  assert.deepEqual(after.checked, row.before.checked);
  if ('documentFocused' in after.model) {
    assert.equal(after.model.documentFocused, true);
    assert.deepEqual(after.model.selected, row.before.model.selected);
  } else {
    assert.equal(after.model.selected, row.before.model.selected);
    assert.equal(after.model.userChanges, 0);
    assert.equal(after.model.actions, '');
  }
  if (expectedName !== 'Copy') {
    assert.equal(after.focus[0].role, 'table-row');
  }
  const beforeNode = before.focus[0];
  const afterNode = after.focus[0];
  const expectedEvents = beforeNode.path === afterNode.path ? [] : [
    {type: focusEvent, source: beforeNode, value: 0},
    {type: focusEvent, source: afterNode, value: 1},
  ];
  // Chromium emits blur before focus; AccessKit emits focus before blur.
  assert.deepEqual(phase.events.toSorted((left, right) => left.value - right.value), expectedEvents);
}

function check(row, scenario, name, beforeFix = false) {
  const {target, before, request, keyboard} = row;
  assert.equal(before.foreground, row.window);
  assert.deepEqual(before.focus.map(node => node.name), ['Copy']);
  assert(['push-button', 'button'].includes(before.focus[0].role));
  assert.notEqual(before.focus[0].path, target.path);
  assert.equal(before.model.focusedKey, '');
  if ('documentFocused' in before.model) assert.equal(before.model.documentFocused, true);

  const expectedSelection = {single: ['Alpha'], multiple: ['Alpha', 'Charlie']}[scenario] ?? [];
  assert.deepEqual(before.selected.map(node => node.name), expectedSelection);
  assert.deepEqual(before.checked.map(node => node.name), expectedSelection.map(row => `Select ${row}`));
  const selectedKeys = expectedSelection.map(row => enabledRows.get(row));
  assert.deepEqual(before.model.selected, 'documentFocused' in before.model ? selectedKeys : selectedKeys.join(','));
  assert(target.interfaces.includes('Component'));
  assert.equal(target.states.includes('focusable'), !beforeFix && name !== 'Bravo');
  assert.equal(target.states.includes('enabled'), name !== 'Bravo');
  assert(!target.states.includes('focused'));

  const handled = !beforeFix && ['none', 'single', 'multiple'].includes(scenario) && enabledRows.has(name);
  const direct = handled || scenario === 'legacy-highlight';
  if (scenario === 'stale') {
    assert(request.reply === false || typeof request.reply?.error === 'string');
  } else {
    assert.equal(request.reply, true);
  }
  phase(row, request, before, direct ? name : 'Copy', handled ? enabledRows.get(name) : '');
  if (direct) assert.equal(request.after.focus[0].path, target.path);
  if (keyboard) {
    assert.equal(keyboard.key, name === 'Charlie' ? 'arrow-up' : 'arrow-down');
    const next = handled ? (name === 'Charlie' ? 'Alpha' : 'Charlie') : direct ? name : 'Copy';
    phase(row, keyboard, request.after, next, handled ? enabledRows.get(next) : '');
  }
  assert.equal(Boolean(keyboard), ['none', 'single', 'multiple', 'legacy-highlight'].includes(scenario));
}

const comparedClients = beforeFlag ? ['browser', 'before', 'after'] : ['browser', 'after'];
for (const protocol of ['wayland', 'x11']) {
  for (const scenario of ['none', 'single', 'multiple']) {
    for (const name of ['Alpha', 'Bravo', 'Charlie']) {
      for (const client of comparedClients) {
        try {
          check(load(client, protocol, scenario, name), scenario, name, client === 'before');
        } catch (error) {
          throw new Error(`${client} ${protocol} ${scenario} ${name}`, {cause: error});
        }
      }
    }
  }
  for (const scenario of ['reject-highlight', 'unpublished-highlight', 'legacy-highlight', 'stale']) {
    check(load('after', protocol, scenario, 'Charlie'), scenario, 'Charlie');
  }
  console.log(`${protocol}: nine matching Chromium and native requests and four native guards`);
}
