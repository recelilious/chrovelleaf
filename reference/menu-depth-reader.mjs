// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {readFile, rm, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';

const plan = JSON.parse(await readFile(new URL('../examples/menus-consumer/src/menu-depth-reader-cases.json', import.meta.url)));

async function sample(page) {
  return page.evaluate(() => {
    const active = document.activeElement;
    const panels = [...document.querySelectorAll('[role=menu]')].filter(menu => !menu.closest('[data-exiting]'));
    return {
      key: active?.dataset.readerKey ?? null,
      name: active?.textContent.trim() ?? '',
      role: active?.getAttribute('role') ?? active?.tagName.toLowerCase(),
      expanded: active?.getAttribute('aria-expanded') ?? null,
      popup: active?.getAttribute('aria-haspopup') ?? null,
      levels: panels.length,
      expandedBranches: panels.flatMap(menu => [...menu.querySelectorAll('[role=menuitem][aria-expanded=true]')]
        .map(item => item.dataset.readerKey)),
      disabled: panels.map(menu => [...menu.querySelectorAll('[role=menuitem][aria-disabled=true]')]
        .map(item => [item.dataset.readerKey, item.textContent.trim()])),
      events: window.menuTrace,
    };
  });
}

export async function menuDepthReader(browser, origin, output, headed) {
  const page = await browser.newPage({viewport:{width:640,height:470}, locale:'en-US', deviceScaleFactor:1});
  await page.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  await page.goto(origin + '/?nested&depth-reader');
  const subject = page.getByRole('button', {name:'Nested'});
  await subject.waitFor();
  if (!headed) {
    await subject.focus();
    const observed = [];
    for (const step of plan) {
      if (step.key) await page.keyboard.press(step.key);
      await page.waitForFunction(key => document.activeElement?.dataset.readerKey === key, step.focus,
        {timeout:3000});
      const state = await sample(page);
      assert.equal(state.levels, step.levels, step.id);
      assert.equal(state.name, step.name, step.id);
      observed.push({step:step.id, ...state});
    }
    return observed;
  }
  const session = await browser.newBrowserCDPSession();
  const {processInfo} = await session.send('SystemInfo.getProcessInfo');
  await session.detach();
  const processId = processInfo.find(process => process.type === 'browser')?.id;
  assert(processId);
  console.log(JSON.stringify({event:'browser-ready', processId, browser:browser.version()}));
  async function consume(name) {
    try {
      const file = join(output, name);
      const value = await readFile(file, 'utf8');
      await rm(file);
      return value;
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      return null;
    }
  }
  const until = Date.now() + 70_000;
  while (Date.now() < until) {
    if (await consume('menu-stop') !== null) return null;
    if (await consume('menu-focus') !== null) {
      await page.bringToFront();
      await subject.focus();
      await writeFile(join(output, 'menu-focus-ready'), '');
    }
    const step = await consume('menu-snapshot');
    if (step !== null) console.log(JSON.stringify({event:'sample', step:step.trim(), ...await sample(page)}));
    await sleep(20);
  }
  throw new Error('The isolated browser reader did not complete');
}
