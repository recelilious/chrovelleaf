// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const [browserPath, stockPath, extendedPath, ...extra] = process.argv.slice(2);
assert(browserPath && stockPath && extendedPath && !extra.length,
  'Usage: node tools/collections/compare-listview-table.mjs BROWSER.json STOCK.json EXTENDED.json');
const read = path => JSON.parse(readFileSync(path, 'utf8'));
const browser = read(browserPath);
const stock = read(stockPath);
const extended = read(extendedPath);
assert.equal(browser.browser, '141.0.7390.37');
assert.equal(browser.spectrum, '1.8.2');
assert.equal(stock.protocol, browser.protocol);
assert.equal(extended.protocol, browser.protocol);
assert.equal(stock.endpoint, browser.endpoint);
assert.equal(extended.endpoint, browser.endpoint);
assert.deepEqual(Object.keys(extended.stages), Object.keys(browser.stages));

function checkTable(stage, label) {
  assert(stage.grid.interfaces.includes('Table'), label);
  const {cells, table, coordinates, indices} = stage;
  assert.equal(table.get_n_rows, cells.length, label);
  assert.equal(table.get_n_columns, Number(cells.length !== 0), label);
  assert.equal(table.get_caption, null, label);
  assert.equal(table.get_summary, null, label);
  assert.deepEqual([table.get_n_selected_rows, table.get_n_selected_columns], [0, 0], label);
  assert.deepEqual([table.get_selected_rows, table.get_selected_columns], [[], []], label);
  const cellsByPath = new Map(cells.map(cell => [cell.path, cell]));
  for (const [coordinate, query] of Object.entries(coordinates)) {
    const [row, column] = coordinate.split(',').map(Number);
    const valid = row >= 0 && column === 0 && row < cells.length;
    assert.equal(query.get_index_at, valid ? row : -1, label);
    assert.equal(query.get_row_extent_at, Number(valid), label);
    assert.equal(query.get_column_extent_at, Number(valid), label);
    assert.equal(query.is_selected, false, label);
    if (valid) {
      assert.deepEqual(cellsByPath.get(query.get_accessible_at?.path)?.queries.get_position, [1, row, 0], label);
    } else assert.equal(query.get_accessible_at, null, label);
  }
  for (const [index, query] of Object.entries(indices)) {
    const row = Number(index);
    const valid = row >= 0 && row < cells.length;
    assert.equal(query.get_row_at_index, valid ? row : -1, label);
    assert.equal(query.get_column_at_index, valid ? 0 : -1, label);
    assert.deepEqual(query.get_row_column_extents_at_index,
      valid ? [true, row, 0, 1, 1, false] : [false, -1, -1, 0, 0, false], label);
  }
  const positions = new Set();
  for (const cell of cells) {
    assert(cell.interfaces.includes('TableCell'), label);
    const {get_position: position, get_row_column_span: span, get_table: owner} = cell.queries;
    assert.deepEqual(position, [1, span[0], 0], label);
    assert.deepEqual(span, [span[0], 0, 1, 1], label);
    assert.deepEqual([cell.queries.get_row_span, cell.queries.get_column_span], [1, 1], label);
    assert.deepEqual([cell.queries.get_row_header_cells, cell.queries.get_column_header_cells], [[], []], label);
    assert.equal(owner.path, stage.grid.path, label);
    positions.add(span[0]);
  }
  assert.deepEqual([...positions].sort((a, b) => a - b), cells.map((_, index) => index), label);
}

const fixtureSizes = {initial: [7, 1], end: [6, 1], empty: [0, 0]};
for (const [name, baseline] of Object.entries(browser.stages)) {
  const prepared = extended.stages[name];
  checkTable(baseline, `Chromium ${name}`);
  checkTable(prepared, `Prepared ${name}`);
  assert.equal(stock.stages[name].grid.role, 'list-box', name);
  assert(!stock.stages[name].grid.interfaces.includes('Table'), name);
  assert.deepEqual(prepared.selection, baseline.selection, name);
  for (const stage of [baseline, prepared]) {
    assert.deepEqual(stage.focused.map(node => node.name), ['Copy'], name);
    if (Object.hasOwn(fixtureSizes, name)) {
      assert.deepEqual([stage.table.get_n_rows, stage.table.get_n_columns], fixtureSizes[name], name);
    }
  }
  if (name !== 'end' && name !== 'home') {
    assert.equal(prepared.coordinates['0,0'].get_accessible_at?.name,
      baseline.coordinates['0,0'].get_accessible_at?.name, name);
  } else if (name === 'home') {
    for (const stage of [baseline, prepared]) {
      assert(stage.cells.some(cell => cell.name === 'Select First First'), name);
      assert(stage.cells.some(cell => cell.name === 'Select Second Second'), name);
    }
  }
}

for (const data of [browser, extended]) {
  assert.deepEqual(data.stages.reorder.heldFirst.position, [1, 1, 0]);
  assert(data.stages.initial.cells.some(cell => cell.states.includes('visible') && !cell.states.includes('showing')));
  assert(data.stages.end.cells.some(cell => cell.name === 'Select Item 59 Item 59' && cell.states.includes('showing')));
  const stage = data.stages.select;
  assert(stage.events.some(event => event.type === 'object:selection-changed' && event.source.path === stage.grid.path));
  for (const row of ['First', 'Third']) {
    assert(stage.rows.some(node => node.name === row && node.states.includes('selected')));
    assert(stage.events.some(event => event.type === 'object:state-changed:selected' && event.source.name === row && event.value));
    assert(stage.events.some(event => event.type === 'object:state-changed:checked'
      && event.source.name === 'Select ' + row && event.value));
  }
  const cleared = data.stages.clear;
  assert(cleared.events.some(event => event.type === 'object:selection-changed' && event.source.path === cleared.grid.path));
  assert(!cleared.rows.some(row => row.states.includes('selected')));
}

const firstAtStart = extended.stages.initial.coordinates['0,0'].get_accessible_at.path;
assert.equal(extended.stages.reorder.coordinates['1,0'].get_accessible_at.path, firstAtStart);
const firstAfterHome = extended.stages.home.cells.find(cell => cell.name === 'Select First First');
assert(firstAfterHome && firstAfterHome.path !== firstAtStart, 're-realized First receives a fresh provider identity');
for (const result of [extended.stages.end.heldFirst, extended.stages.remove.removedHeld]) {
  assert(result && (typeof result.name === 'object' || !result.name), 'retired provider handle');
}
const findControl = (evidence, name) => evidence.controls.find(node => node.name === name);
for (const [result, menu, item] of [[stock, 'list-box', 'list-item'], [extended, 'menu', 'menu-item']]) {
  for (const [name, role] of [['Commands', menu], ['Show details', item], ['Ordinary list', 'list-box'], ['Plain item', 'list-item']]) {
    assert.equal(findControl(result, name)?.role, role, name);
  }
  const inventory = findControl(result, 'Inventory');
  assert.equal(inventory.role, 'table');
  assert(!inventory.interfaces.includes('Table'));
  assert.equal(result.million.model.focusedKey, 'row-999999');
  assert(result.million.model.delegates <= 7 && result.million.model.modelReads < 100);
  assert.equal(result.million.model.modelReads, result.million.before.modelReads);
}
checkTable(extended.million.table, 'Million rows');
assert.equal(extended.million.table.grid.attributes.rowcount, '1000000');
assert.deepEqual(extended.million.focused.map(node => node.name), ['Row 999999']);
console.log(`${browser.protocol}: compared Chromium, stock and prepared provider queries, events, identities and bounded lookup`);
