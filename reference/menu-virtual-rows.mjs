// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';

export async function virtualRows(browser, origin) {
  const page = await browser.newPage({viewport: {width: 640, height: 470}, locale: 'en-US', reducedMotion: 'reduce'});
  page.setDefaultTimeout(7000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const field = page.getByRole('combobox', {name: 'Large options'});
  const list = page.getByRole('listbox');
  const count = () => list.evaluate(node => ({
    realizedOptions: node.querySelectorAll('[role=option]').length,
    viewport: [node.clientWidth, node.clientHeight], scrollY: node.scrollTop,
  }));
  const cases = [];
  try {
    for (const size of [2048, 16384]) {
      await page.goto(`${origin}/?virtual-rows=${size}`);
      await field.focus();
      const started = performance.now();
      await field.press('ArrowDown');
      await list.getByRole('option', {name: 'Result 1', exact: true}).waitFor();
      const open = await count();
      open.ms = performance.now() - started;
      const scrollStart = performance.now();
      await list.evaluate(node => { node.scrollTop = 992; });
      await page.waitForFunction(() => document.querySelector('[role=listbox]').scrollTop > 900);
      const scroll = await count();
      scroll.ms = performance.now() - scrollStart;
      await field.press('Escape');
      await list.waitFor({state: 'hidden'});
      await field.press('ArrowUp');
      await list.getByRole('option', {name: 'Special result'}).waitFor();
      const distant = await count();
      distant.fullyVisible = await page.evaluate(() => {
        const editor = document.querySelector('[role=combobox]');
        const active = document.getElementById(editor?.getAttribute('aria-activedescendant'));
        const item = active?.getBoundingClientRect();
        const viewport = document.querySelector('[role=listbox]')?.getBoundingClientRect();
        return Boolean(item?.height > 0 && viewport && item.top >= viewport.top && item.bottom <= viewport.bottom + 1);
      });
      const selectStart = performance.now();
      await field.press('Enter');
      const expected = `row-${size - 1}`;
      await page.waitForFunction(expected => window.menuTrace.some(([event,key]) => event === 'large-choice' && key === expected), expected);
      const selectMs = performance.now() - selectStart;
      assert(open.realizedOptions <= 64 && scroll.realizedOptions <= 64 && distant.realizedOptions <= 64);
      // Measure a fresh filter independently of the preceding open, scroll and selection sequence.
      errors.length = 0;
      await page.goto(`${origin}/?virtual-rows=${size}`);
      await field.focus();
      const filterStart = performance.now();
      await field.fill('special');
      let filter;
      try {
        await list.getByRole('option', {name: 'Special result'}).waitFor();
        filter = await count();
        filter.ms = performance.now() - filterStart;
        assert.equal(filter.realizedOptions, 1);
      } catch (error) {
        if (size !== 16384 || !errors.some(message => message.includes('Minified React error #185'))) throw error;
        filter = {error: 'React #185'};
      }
      cases.push({options: size, open, scroll, distant, filter, selectedKey: expected, selectMs});
    }
    return cases;
  } finally {
    await page.context().close();
  }
}

export async function virtualProviderFocus(browser, origin) {
  const page = await browser.newPage({viewport: {width: 640, height: 470}, locale: 'en-US', reducedMotion: 'reduce'});
  page.setDefaultTimeout(8000);
  const rows = [];
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const editor = page.getByRole('combobox', {name: 'Large options'});
  const list = page.getByRole('listbox');
  async function sample(step) {
    const observation = await editor.evaluate(field => {
      const activeId = field.getAttribute('aria-activedescendant');
      const active = document.getElementById(activeId);
      const list = document.querySelector('[role=listbox]');
      const bounds = active?.getBoundingClientRect();
      const viewport = list?.getBoundingClientRect();
      return {editorFocus: document.activeElement === field, value: field.value, caret: field.selectionStart,
        open: field.getAttribute('aria-expanded') === 'true', activeId,
        option: active?.textContent.trim() ?? null, key: active?.dataset.key ?? null,
        selected: active?.getAttribute('aria-selected') ?? null,
        fullyVisible: Boolean(bounds && viewport && bounds.top >= viewport.top && bounds.bottom <= viewport.bottom + 1),
        scroll: list?.scrollTop ?? null,
        commits: window.menuTrace.filter(([event]) => event === 'large-choice').map(([, key]) => key)};
    });
    assert(observation.editorFocus, `The DOM editor lost focus at ${step}`);
    rows.push({step, ...observation});
    return observation;
  }
  const paint = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const press = async (step, key) => { await editor.press(key); await paint(); return sample(step); };
  async function openFar(step) {
    await editor.press('ArrowUp');
    await list.waitFor();
    await paint();
    return sample(step);
  }
  try {
    await page.goto(`${origin}/?virtual-rows=16384&provider-focus`);
    await editor.focus();
    await sample('ready');
    assert.equal((await press('first', 'ArrowDown')).option, 'Result 1');
    await press('end', 'End');
    await press('home', 'Home');
    for (let index = 0; index < 62; index++) await editor.press('ArrowDown');
    await paint();
    assert.equal((await sample('before-gap')).option, 'Result 63');
    assert.equal((await press('skip-gap', 'ArrowDown')).option, 'Result 65');
    // Reopen a fresh collection for the distant navigation sequence.
    await page.goto(`${origin}/?virtual-rows=16384&provider-focus`);
    await editor.focus();
    await editor.press('ArrowDown');
    await list.getByRole('option', {name: 'Result 1', exact: true}).waitFor();
    await list.evaluate(node => { node.scrollTop = 992; });
    await page.waitForFunction(() => document.querySelector('[role=listbox]').scrollTop > 900);
    await press('close', 'Escape');
    await openFar('far');
    // The reference can persist the far option without revealing its bounds.
    // Establish the bottom before directing wheel input away and back.
    await list.evaluate(node => { node.scrollTop = node.scrollHeight; });
    await paint();
    await sample('wheel-start');
    const box = await list.boundingBox();
    assert(box);
    await page.mouse.move(box.x + 60, box.y + 80);
    const bottom = await list.evaluate(node => node.scrollTop);
    await page.mouse.wheel(0, -960);
    await page.waitForFunction(bottom => document.querySelector('[role=listbox]').scrollTop < bottom - 100, bottom);
    await paint();
    await sample('wheel-away');
    await page.mouse.wheel(0, 960);
    await page.waitForFunction(bottom => document.querySelector('[role=listbox]').scrollTop >= bottom - 1, bottom);
    await paint();
    await sample('wheel-back');
    await page.evaluate(() => window.setVirtualRows('rename'));
    await paint();
    await sample('rename');
    await page.evaluate(() => window.setVirtualRows('replace'));
    await paint();
    await sample('replace');
    await press('close', 'Escape');
    await openFar('replacement-far');
    await press('commit', 'Enter');
    return {rows, errors};
  } catch (error) {
    if (!errors.some(message => message.includes('Minified React error #185'))) throw error;
    return {rows, errors, stoppedAfter: rows.at(-1)?.step};
  } finally {
    await page.context().close();
  }
}
