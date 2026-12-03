import assert from 'node:assert/strict';
import {join} from 'node:path';

async function settledBounds(page, popup, waitForPaint) {
  await waitForPaint(page, popup);
  const element = await popup.elementHandle();
  try {
    // S2 can finish the opacity transition before completing the entrance slide.
    const result = await page.waitForFunction(node => {
      const {translate} = getComputedStyle(node);
      if (translate !== 'none' && !translate.split(' ').every(axis => parseFloat(axis) === 0)) return false;
      const {x, y, width, height} = node.getBoundingClientRect();
      return {x, y, width, height};
    }, element, {timeout: 3000});
    try { return await result.jsonValue(); } finally { await result.dispose(); }
  } finally {
    await element.dispose();
  }
}

export async function nestedMenus(browser, origin, output, waitForPaint) {
  const result = {};
  for (const [rtl, coarse] of [[false, false], [false, true], [true, false], [true, true]]) {
    const profile = `${rtl ? 'rtl' : 'ltr'}-${coarse ? 'coarse' : 'fine'}`;
    const page = await browser.newPage({
      viewport: {width: 640, height: 470}, deviceScaleFactor: 1,
      locale: 'en-US', reducedMotion: 'reduce', hasTouch: coarse,
    });
    const forward = rtl ? 'ArrowLeft' : 'ArrowRight';
    const backward = rtl ? 'ArrowRight' : 'ArrowLeft';
    const item = name => page.getByRole('menuitem', {name, exact: true});
    const active = name => page.waitForFunction(text =>
      document.activeElement?.textContent.trim() === text, name);
    const url = `${origin}/?nested${rtl ? '&rtl' : ''}`;
    const trigger = page.getByRole('button', {name: 'Nested'});
    const popupOf = name => item(name).locator('xpath=ancestor::*[@data-placement][1]');
    const label = level => level === 5 ? 'Done' : String.fromCharCode(65 + level);
    try {
      await page.goto(url);
      await trigger.waitFor();
      await page.keyboard.press('Tab');
      await page.keyboard.press('ArrowDown');
      const panels = [];
      for (let level = 0; level <= 5; level++) {
        const name = label(level);
        await active(name);
        const popup = popupOf(name);
        const bounds = await settledBounds(page, popup, waitForPaint);
        const placement = await popup.getAttribute('data-placement');
        panels.push({bounds, placement, focus: name});
        if (level < 5) await page.keyboard.press(forward);
      }
      assert.equal(await page.getByRole('menu').count(), 6);
      const outlined = await Promise.all(panels.map(panel =>
        item(panel.focus).evaluate(row => row.matches(':focus-visible'))));
      assert.deepEqual(outlined, [false, false, false, false, false, true]);
      await page.screenshot({path: join(output, `${profile}-keyboard.png`), animations: 'disabled'});
      const returned = [];
      for (let level = 5; level > 0; level--) {
        await page.keyboard.press(level % 2 ? 'Escape' : backward);
        const name = label(level - 1);
        await active(name);
        returned.push(name);
      }
      await page.keyboard.press('Escape');
      await active('Nested');
      await page.getByRole('menu').first().waitFor({state: 'hidden'});
      await page.goto(url);
      await trigger.click();
      const pointer = [];
      for (let level = 0; level <= 5; level++) {
        const name = label(level);
        await item(name).waitFor();
        const popup = popupOf(name);
        pointer.push(await settledBounds(page, popup, waitForPaint));
        if (level < 5) await item(name).hover();
      }
      assert.equal(await page.getByRole('menu').count(), 6);
      await page.screenshot({path: join(output, `${profile}-pointer.png`), animations: 'disabled'});
      await item('Done').click();
      await page.getByRole('menu').first().waitFor({state: 'hidden'});
      assert.deepEqual(await page.evaluate(() => window.menuTrace), [['action', 'deep-leaf']]);
      result[profile] = {panels, outlined, returned, pointer, action: 'deep-leaf'};
    } finally {
      await page.context().close();
    }
  }
  return result;
}
