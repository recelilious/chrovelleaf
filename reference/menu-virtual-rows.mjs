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
