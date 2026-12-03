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
        scrollMax: list ? list.scrollHeight - list.clientHeight : null,
        commits: window.menuTrace.filter(([event]) => event === 'large-choice').map(([, key]) => key)};
    });
    assert(observation.editorFocus, `The DOM editor lost focus at ${step}`);
    rows.push({step, ...observation});
    return observation;
  }
  const paint = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const press = async (step, key) => { await editor.press(key); await paint(); return sample(step); };
  try {
    const url = `${origin}/?virtual-rows=16384&provider-focus`;
    await page.goto(url);
    await editor.focus();
    await sample('ready');
    assert.equal((await press('first', 'ArrowDown')).key, 'row-1');
    assert.equal((await press('end', 'End')).key, 'row-16383');
    assert.equal((await press('home', 'Home')).key, 'row-1');
    for (let index = 0; index < 62; index++) await editor.press('ArrowDown');
    await paint();
    assert.equal((await sample('before-gap')).option, 'Result 63');
    assert.equal((await press('skip-gap', 'ArrowDown')).option, 'Result 65');
    assert.equal((await press('close', 'Escape')).activeId, null);
    await press('reopen', 'ArrowDown');
    await list.hover({position: {x: 60, y: 80}});
    const far = await press('far', 'End');
    assert.equal(far.key, 'row-16383');
    assert(far.fullyVisible);
    await page.mouse.wheel(0, -960);
    await page.waitForFunction(bottom => document.querySelector('[role=listbox]').scrollTop < bottom - 100, far.scroll);
    await paint();
    const away = await sample('wheel-away');
    assert.equal(away.key, far.key);
    assert.equal(away.fullyVisible, false);
    await page.mouse.wheel(0, 960);
    await page.waitForFunction(bottom => document.querySelector('[role=listbox]').scrollTop >= bottom - 1, far.scroll);
    await paint();
    const restored = await sample('wheel-back');
    assert.equal(restored.key, far.key);
    assert(restored.fullyVisible);
    await page.evaluate(() => window.setVirtualRows('rename'));
    await paint();
    const renamed = await sample('rename');
    assert.equal(renamed.key, far.key);
    assert.equal(renamed.option, 'Renamed result');
    await page.evaluate(() => window.setVirtualRows('replace'));
    await paint();
    const replaced = await sample('replace');
    assert.notEqual(replaced.key, far.key);
    assert.equal((await press('close', 'Escape')).activeId, null);
    await press('replacement-open', 'ArrowDown');
    assert.equal((await press('replacement-far', 'End')).key, 'replacement');
    const committed = await press('commit', 'Enter');
    assert.deepEqual(committed.commits, ['replacement']);
    assert.equal(committed.value, 'Replacement result');
    assert.equal(committed.activeId, null);
    assert.deepEqual(errors, []);
    return {rows, errors};
  } finally {
    await page.context().close();
  }
}
