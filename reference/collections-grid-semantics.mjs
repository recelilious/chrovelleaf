// SPDX-License-Identifier: Apache-2.0

import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {join} from 'node:path';

export async function captureGridSemantics(browser, origin, output) {
  const page = await browser.newPage({viewport: {width: 480, height: 320}, deviceScaleFactor: 1, locale: 'en-US'});
  try {
    await page.goto(origin + '/?grid-semantics');
    const grid = page.getByRole('grid', {name: 'Items'});
    await grid.waitFor();
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Accessibility.enable');
    await page.getByRole('button', {name: 'Copy'}).focus();
    const names = ['First', 'Second', 'Third'];
    const stages = [];
    for (const selection of [[], ['0'], ['0', '2'], []]) {
      await page.evaluate(ids => window.setFixtureSelection(ids), selection);
      await page.waitForFunction(ids => [...document.querySelectorAll('[role=row][aria-selected=true]')]
        .map(row => row.dataset.key).join(',') === ids.join(','), selection);
      const {nodes} = await cdp.send('Accessibility.getFullAXTree');
      const parents = new Map(nodes.map(node => [node.nodeId, node.parentId]));
      const within = (node, ancestor) => {
        for (let parent = node.parent; parent; parent = parents.get(parent)) {
          if (parent === ancestor.id) return true;
        }
        return false;
      };
      const tree = nodes.filter(node => !node.ignored).map(node => ({
        id: node.nodeId, parent: node.parentId, role: node.role.value, name: node.name?.value,
        properties: Object.fromEntries(node.properties.filter(property =>
          ['checked', 'focusable', 'focused', 'multiselectable', 'selected'].includes(property.name))
          .map(property => [property.name, property.value.value]))
      }));
      const container = tree.find(node => node.role === 'grid' && node.name === 'Items');
      assert(container?.properties.multiselectable);
      assert.equal(tree.find(node => node.role === 'button' && node.properties.focused)?.name, 'Copy');
      const rows = tree.filter(node => node.parent === container.id && node.role === 'row');
      assert.deepEqual(rows.map(row => row.name), names);
      for (const [index, row] of rows.entries()) {
        const selected = selection.includes(String(index));
        assert.equal(row.properties.selected, selected);
        const cell = tree.find(node => node.parent === row.id && node.role === 'gridcell');
        assert.equal(cell?.name, 'Select ' + row.name + ' ' + row.name);
        const checkbox = tree.find(node => node.role === 'checkbox' && within(node, cell));
        assert.equal(checkbox?.name, 'Select ' + row.name);
        assert.equal(checkbox.properties.checked, String(selected));
      }
      stages.push({selection, tree, snapshot: await page.locator('#app').ariaSnapshot()});
    }
    await writeFile(join(output, 'collections-grid-semantics-browser.json'),
      JSON.stringify({chromium: browser.version(), stages}, null, 2) + '\n');
  } finally {
    await page.close();
  }
}
