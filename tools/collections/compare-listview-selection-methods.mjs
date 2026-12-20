// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const paths = process.argv.slice(2);
assert.ok(paths.length === 3 || paths.length === 5,
  'pass Chromium, stock and prepared receipts, optionally followed by Chromium and prepared boundary receipts');
const [reference, stock, prepared, referenceBounds, preparedBounds] =
  paths.map(path => JSON.parse(readFileSync(path, 'utf8')));
assert.equal(reference.browser, '141.0.7390.37');
assert.equal(reference.spectrum, '1.8.2');
for (const [receipt, mode] of [[reference, 'browser'], [stock, 'stock'], [prepared, 'extended']]) {
  assert.equal(receipt.mode, mode);
  assert.equal(receipt.protocol, reference.protocol);
  assert.equal(receipt.endpoint, reference.endpoint);
  assert.ok(receipt.selectionMethods);
}

const selectedRows = ['First', 'Third'];
const selectedCheckboxes = ['Select First', 'Select Third'];
const matching = (requests, method, index, selectedSeed) =>
  requests.find(row => row.method === method && row.index === index && row.selectedSeed === selectedSeed);

const indexedSelectionCases = [
  ['select_child', [false, true]], ['deselect_child', [true]], ['deselect_selected_child', [true]],
  ['is_child_selected', [true]], ['get_selected_child', [true]],
];

function expectedRequests(mode, childCount) {
  const indices = new Set(mode === 'stock' ? [-1, 0, 1, 2, childCount]
    : [-1, 0, 1, 2, childCount - 1, childCount, 59, 60, 2_147_483_647]);
  const cases = [];
  for (const [method, seeds] of indexedSelectionCases) {
    for (const seed of seeds) {
      for (const index of indices) {
        if (mode === 'browser' && method === 'get_selected_child' && index < 0) continue;
        cases.push([method, index, seed]);
      }
    }
  }
  for (const method of ['select_all', 'clear_selection']) {
    for (const seed of [false, true]) cases.push([method, null, seed]);
  }
  if (mode !== 'stock') {
    for (const [axis, indices] of [['row', [0, childCount, -1]], ['column', [0, 1, -1]]]) {
      for (const [operation, seed] of [['add', false], ['remove', true]]) {
        for (const index of indices) cases.push([`${operation}_${axis}_selection`, index, seed]);
      }
    }
  }
  return cases;
}

function checkCases(requests, cases, label) {
  const remaining = new Set(cases.map(test => JSON.stringify(test)));
  for (const {method, index, selectedSeed} of requests) {
    assert.ok(index === null || Number.isInteger(index), `${label} invalid index`);
    assert.equal(typeof selectedSeed, 'boolean', `${label} invalid selection seed`);
    const key = JSON.stringify([method, index, selectedSeed]);
    assert.ok(remaining.delete(key), `${label} unexpected or duplicate case ${key}`);
  }
  assert.deepEqual([...remaining], [], `${label} missing required cases`);
}

function checkGrid(receipt) {
  const {grid, childCount, requests, transitions} = receipt.selectionMethods;
  assert.equal(grid.role, 'table');
  assert.ok(Number.isInteger(childCount) && childCount >= 3);
  checkCases(requests, expectedRequests(receipt.mode, childCount), receipt.mode);
  const booleans = {
    select_child: false, deselect_child: false, deselect_selected_child: false,
    select_all: true, clear_selection: true,
    add_row_selection: false, remove_row_selection: false,
    add_column_selection: false, remove_column_selection: false,
  };
  for (const item of requests) {
    const {method, index, selectedSeed, before, after, events, reply} = item;
    const label = [receipt.mode, method, index, selectedSeed].join(' ');
    assert.deepEqual(before, {
      rows: selectedSeed ? selectedRows : [],
      checked: selectedSeed ? selectedCheckboxes : [],
      members: 0,
      focus: ['Copy'],
    }, label);
    assert.deepEqual(after, before, label);
    assert.deepEqual(events, [], label);
    if (method === 'get_selected_child') {
      assert.equal(reply, null, label);
    } else if (method === 'is_child_selected') {
      assert.equal(reply, [0, 2].includes(index), label);
    } else {
      assert.ok(Object.hasOwn(booleans, method), label);
      assert.equal(reply, booleans[method], label);
    }
  }
  for (const [name, expected, flag] of [['selectTwo', selectedRows, true], ['clear', [], false]]) {
    const stage = transitions[name];
    assert.deepEqual(stage.after.rows, expected);
    assert.deepEqual(stage.after.focus, ['Copy']);
    assert.equal(stage.after.members, 0);
    assert.equal(stage.events.filter(event => event.type === 'object:selection-changed'
      && event.source.path === grid.path).length, 1, name);
    for (const row of selectedRows) {
      if (receipt === prepared || flag) {
        assert.ok(stage.events.some(event => event.type === 'object:state-changed:selected'
          && event.source.name === row && Boolean(event.value) === flag), name);
      }
      assert.ok(stage.events.some(event => event.type === 'object:state-changed:checked'
        && event.source.name === 'Select ' + row && Boolean(event.value) === flag), name);
    }
  }
  assert.deepEqual(transitions.repeatTwo.after, transitions.selectTwo.after);
  assert.deepEqual(transitions.repeatTwo.events, []);
  return requests;
}

const referenceRequests = checkGrid(reference);
const preparedRequests = checkGrid(prepared);
for (const row of preparedRequests) {
  const matchingReference = matching(referenceRequests, row.method, row.index, row.selectedSeed);
  if (matchingReference) assert.equal(row.reply, matchingReference.reply);
}
const stockControl = stock.selectionMethods;
assert.equal(stockControl.grid.role, 'list-box');
assert.ok(Number.isInteger(stockControl.childCount) && stockControl.childCount >= 3);
checkCases(stockControl.requests, expectedRequests('stock', stockControl.childCount), 'stock');
for (const [method, index, seed, rows] of [
  ['select_child', 1, false, ['Second']],
  ['deselect_child', 0, true, ['Third']],
]) {
  const item = matching(stockControl.requests, method, index, seed);
  assert.equal(item.reply, true, method);
  assert.deepEqual(item.after.rows, rows, method);
  assert.equal(item.after.members, rows.length, method);
}
for (const receipt of [stock, prepared]) {
  const {controls, ordinaryRequests, checkboxAction} = receipt.selectionMethods;
  assert.equal(controls['Ordinary list'].role, 'list-box');
  assert.equal(controls.Inventory.role, 'table');
  assert.ok(!controls.Inventory.interfaces.includes('Table'));
  assert.equal(controls.Commands.role, receipt === stock ? 'list-box' : 'menu');
  assert.equal(ordinaryRequests.select_all, false);
  assert.equal(ordinaryRequests.clear_selection, false);
  assert.equal(ordinaryRequests.get_n_selected_children, 0);
  assert.equal(checkboxAction.reply, true);
  assert.deepEqual(checkboxAction.after.rows, ['First']);
}
assert.deepEqual(prepared.selectionMethods.ordinaryRequests, stockControl.ordinaryRequests);
if (referenceBounds) {
  const boundarySizes = [];
  const boundaryCases = ['select_child', 'deselect_child', 'is_child_selected', 'get_selected_child']
    .flatMap(method => [2, 3, 6, 7].map(index => [method, index, true]));
  for (const [bounds, main] of [[referenceBounds, reference], [preparedBounds, prepared]]) {
    for (const key of ['mode', 'protocol', 'endpoint']) assert.equal(bounds[key], main[key]);
    const {childCount, requests} = bounds.selectionMethods;
    assert.ok(Number.isInteger(childCount) && childCount >= 3);
    boundarySizes.push(childCount);
    checkCases(requests, boundaryCases, `${bounds.mode} boundary`);
    for (const row of requests) {
      const {method, index} = row;
      const expected = method === 'get_selected_child' ? null : method === 'is_child_selected' && index === 2;
      assert.equal(row.reply, expected, [bounds.mode, method, index].join(' '));
      assert.deepEqual(row.before, {rows: selectedRows, checked: selectedCheckboxes, members: 0, focus: ['Copy']});
      assert.deepEqual(row.after, row.before);
      assert.deepEqual(row.events, []);
    }
  }
  console.log(`${reference.protocol}: checked indexes 2, 3, 6 and 7 with ${boundarySizes.join(' and ')} direct children`);
}
console.log(`${reference.protocol}: matched ListView Selection and Table requests, checkbox actions and model transitions`);
