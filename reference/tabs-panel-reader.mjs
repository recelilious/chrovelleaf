// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {readFile, rm} from 'node:fs/promises';
import {join} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';

export async function tabsReader(browser, origin, output, reference) {
  const page = await browser.newPage({viewport: {width: 640, height: 400}, deviceScaleFactor: 1,
    reducedMotion: 'reduce', locale: 'en-US'});
  await page.goto(origin + '/?reader');
  await page.getByRole('tab', {name: 'Overview'}).waitFor();
  const session = await browser.newBrowserCDPSession();
  const {processInfo} = await session.send('SystemInfo.getProcessInfo');
  await session.detach();
  const cdp = await page.context().newCDPSession(page);
  async function describe(selector) {
    const {root} = await cdp.send('DOM.getDocument', {depth: 0});
    const {nodeId} = await cdp.send('DOM.querySelector', {nodeId: root.nodeId, selector});
    if (!nodeId) return null;
    const {nodes} = await cdp.send('Accessibility.getPartialAXTree', {nodeId, fetchRelatives: false});
    const [node] = nodes;
    return {role: node.role?.value ?? '', name: node.name?.value ?? ''};
  }
  const processId = processInfo.find(process => process.type === 'browser')?.id;
  assert(processId);
  console.log(JSON.stringify({event: 'browser-ready', processId, browser: browser.version(), ...reference}));
  const request = join(output, 'tabs-request');
  const until = Date.now() + 70_000;
  while (Date.now() < until) {
    let command;
    try {
      command = (await readFile(request, 'utf-8')).trim();
      await rm(request);
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      await sleep(20);
      continue;
    }
    if (command === 'stop') return;
    if (command === 'wide' || command === 'narrow') {
      await page.evaluate(width => window.fixture.resize(width), command === 'wide' ? 320 : 110);
    } else if (command === 'rename' || command === 'restore') {
      await page.evaluate(rename => window.fixture.rename(rename), command === 'rename');
    } else {
      const state = await page.evaluate(() => {
        const body = document.querySelector('#tabs [data-body]');
        const panel = body?.closest('[role=tabpanel], [role=group]');
        const active = document.activeElement;
        window.draftIds ??= new WeakMap();
        window.draftId ??= 0;
        if (body instanceof HTMLInputElement && !window.draftIds.has(body)) {
          window.draftIds.set(body, ++window.draftId);
        }
        return {
          compact: !!document.querySelector('#tabs button[aria-haspopup]'),
          key: window.fixture.selected,
          panelRole: panel?.getAttribute('role') ?? '',
          draft: body instanceof HTMLInputElement ? {
            text: body.value, caret: body.selectionStart, focused: body === active, id: window.draftIds.get(body)
          } : null,
          commits: [...window.fixture.events]
        };
      });
      const child = ':has([data-body="' + state.key + '"])';
      const panelAx = await describe('#tabs [role=tabpanel]' + child + ', #tabs [role=group]' + child);
      const pickerAx = await describe('#tabs button[aria-haspopup]');
      console.log(JSON.stringify({event: 'sample', step: command, ...state, panel: panelAx?.name, panelAx, pickerAx}));
    }
  }
  throw new Error('The isolated TabPanel reader did not complete.');
}
