// SPDX-License-Identifier: Apache-2.0

import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

export async function captureGridSemantics(browser, origin, output, windowsGrid = false) {
  const page = await browser.newPage({viewport: {width: 480, height: 320}, deviceScaleFactor: 1, locale: 'en-US'});
  try {
    await page.goto(origin + '/?grid-semantics');
    const grid = page.getByRole('grid', {name: 'Items'});
    await grid.waitFor();
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Accessibility.enable');
    let browserPid;
    if (windowsGrid) {
      assert.equal(browser.version(), '141.0.7390.37');
      const session = await browser.newBrowserCDPSession();
      const {processInfo} = await session.send('SystemInfo.getProcessInfo');
      await session.detach();
      const processes = processInfo.filter(process => process.type === 'browser');
      assert.equal(processes.length, 1, 'Expected one browser process for the owned window');
      browserPid = processes[0].id;
      await page.bringToFront();
    }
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
      const stage = {selection, tree, snapshot: await page.locator('#app').ariaSnapshot()};
      if (windowsGrid) {
        const script = fileURLToPath(new URL('../tools/collections/check-selection-membership.ps1', import.meta.url));
        const args = ['-NoProfile', '-File', script, '-ProcessId', String(browserPid), '-Mode', 'chromium'];
        if (!stages.length) args.push('-ActivateCopy');
        if (selection.length) args.push('-ExpectedNames', selection.map(id => names[Number(id)]).join(','));
        stage.uia = JSON.parse(execFileSync('pwsh', args, {encoding: 'utf8', timeout: 20000}));
      }
      stages.push(stage);
    }
    const filename = windowsGrid ? 'collections-grid-semantics-windows.json' : 'collections-grid-semantics-browser.json';
    await writeFile(join(output, filename),
      JSON.stringify({chromium: browser.version(), stages}, null, 2) + '\n');
  } finally {
    await page.close();
  }
}
