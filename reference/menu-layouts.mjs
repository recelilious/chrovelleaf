import assert from 'node:assert/strict';
import {join} from 'node:path';

async function active(page, locator) {
  const handle = await locator.elementHandle();
  try {
    await page.waitForFunction(element => document.activeElement === element, handle);
  } finally {
    await handle.dispose();
  }
}

async function geometry(anchor, list, waitForPaint, page) {
  const popup = list.locator('xpath=ancestor::*[@data-placement][1]');
  await waitForPaint(page, popup);
  const element = await popup.elementHandle();
  try {
    // The pinned Popover transitions opacity and translate separately.
    const settled = await page.waitForFunction(node => {
      const offset = getComputedStyle(node).translate;
      if (offset !== 'none' && !offset.split(/\s+/).every(part => parseFloat(part) === 0)) return false;
      const {x, y, width, height} = node.getBoundingClientRect();
      return {x, y, width, height};
    }, element, {timeout: 3000});
    try {
      return {frame: await anchor.boundingBox(), panel: await settled.jsonValue()};
    } finally {
      await settled.dispose();
    }
  } finally {
    await element.dispose();
  }
}

export async function menuLayouts(browser, origin, output, waitForPaint) {
  const context = await browser.newContext({
    viewport: {width: 640, height: 390}, deviceScaleFactor: 1, locale: 'en-US',
    reducedMotion: 'reduce',
  });
  const errors = [];
  const result = {};
  try {
    const page = await context.newPage();
    page.on('pageerror', error => errors.push(error.message));
    await context.route('**/*', route => route.request().url().startsWith(origin + '/') ? route.continue() : route.abort());
    for (const position of ['top', 'bottom']) {
      result[position] = {};
      for (const mode of ['flow', 'fixed']) {
        await page.goto(`${origin}/?layout${position === 'bottom' ? '&bottom' : ''}${mode === 'fixed' ? '&fixed' : ''}`);
        const picker = page.getByRole('button', {name: 'Material'});
        const combo = page.getByRole('combobox', {name: 'Search materials'});
        const list = page.getByRole('listbox');
        const first = page.getByRole('option', {name: 'Birch'});
        await picker.press('ArrowDown');
        await active(page, first);
        const pickerGeometry = await geometry(picker, list, waitForPaint, page);
        await page.screenshot({path: join(output, `${position}-${mode}-picker.png`)});
        await page.keyboard.press('Escape');
        await list.waitFor({state: 'hidden'});
        await active(page, picker);
        await picker.click();
        await first.click();
        await list.waitFor({state: 'hidden'});
        await active(page, picker);
        await picker.click();
        await waitForPaint(page, list.locator('xpath=ancestor::*[@data-placement][1]'));
        await page.mouse.move(602, 28);
        await page.mouse.click(602, 28);
        await list.waitFor({state: 'hidden', timeout: 3000});

        await combo.press('ArrowDown');
        await active(page, combo);
        const comboGeometry = await geometry(combo.locator('xpath=..'), list, waitForPaint, page);
        await page.screenshot({path: join(output, `${position}-${mode}-combo.png`)});
        await combo.press('Escape');
        await list.waitFor({state: 'hidden'});
        await active(page, combo);
        await combo.fill('ma');
        await page.getByRole('option', {name: 'Maple'}).waitFor();
        await combo.press('ArrowDown');
        await combo.press('Enter');
        await list.waitFor({state: 'hidden'});
        assert.equal(await combo.inputValue(), 'Maple');
        assert.deepEqual(await page.evaluate(() => window.menuTrace), [['picker', 'birch'], ['combo', 'maple']]);
        result[position][mode] = {
          picker: {...pickerGeometry, selected: 'birch', restored: true, outsideDismissed: true},
          combo: {...comboGeometry, selected: 'maple', editorStayedFocused: true},
        };
      }
      assert.deepEqual(result[position].flow, result[position].fixed, `${position} flow and fixed reference`);
    }
    assert.deepEqual(errors, []);
    return result;
  } finally {
    await context.close();
  }
}
