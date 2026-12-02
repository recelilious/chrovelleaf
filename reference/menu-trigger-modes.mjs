import assert from 'node:assert/strict';
import {join} from 'node:path';

const delay = (page, ms) => page.waitForTimeout(ms);

export async function triggerModes(browser, origin, output, waitForPaint) {
  const profiles = {};
  for (const coarse of [false, true]) {
    const density = coarse ? 'coarse' : 'fine';
    const page = await browser.newPage({
      viewport: {width: 640, height: 470}, deviceScaleFactor: 1, locale: 'en-US',
      reducedMotion: 'reduce', hasTouch: coarse,
    });
    const result = profiles[density] = {};
    const trigger = name => page.getByRole('button', {name, exact: true});
    const active = () => page.evaluate(() => ({
      role: document.activeElement?.getAttribute('role'),
      text: document.activeElement?.textContent.trim(),
    }));
    const menu = page.getByRole('menu');
    const fresh = async () => {
      await page.goto(origin + '/?triggers');
      await trigger('Point').waitFor();
      await page.evaluate(() => {
        window.contextEvents = [];
        document.addEventListener('contextmenu', e =>
          window.contextEvents.push({x: e.clientX, y: e.clientY, button: e.button}), true);
      });
    };
    const closed = () => menu.waitFor({state: 'hidden', timeout: 3000});
    const record = async (name, focus, screenshot = false) => {
      await menu.waitFor({timeout: 3000});
      const popup = menu.locator('xpath=ancestor::*[@data-placement][1]');
      await popup.evaluate(() => new Promise(resolve =>
        requestAnimationFrame(() => requestAnimationFrame(resolve))));
      await waitForPaint(page, popup);
      if (focus === 'menu') {
        assert.equal((await active()).role, 'menu', name);
      } else {
        const item = page.getByRole('menuitem', {name: focus, exact: true});
        await item.evaluate(el => {
          if (el !== document.activeElement) throw new Error('The option is not focused');
        });
      }
      if (screenshot) {
        await page.screenshot({path: join(output, `${density}-${name}.png`), animations: 'disabled'});
      }
      const bounds = await popup.boundingBox();
      result[name] = {bounds, focus};
      return bounds;
    };
    const escape = async name => {
      await page.keyboard.press('Escape');
      await closed();
      assert.equal((await active()).text, name);
    };

    try {
      await fresh();
      await page.mouse.move(133, 70);
      await page.mouse.down({button: 'right'});
      assert.equal(await menu.count(), 0);
      await page.mouse.move(141, 73);
      await page.mouse.up({button: 'right'});
      assert.deepEqual(await page.evaluate(() => window.contextEvents), [{x: 141, y: 73, button: 2}]);
      const point = await record('right', 'menu', true);
      assert.equal(point.x, 141);
      assert.equal(point.y, 73);
      await page.keyboard.press('ArrowDown');
      assert.equal((await active()).text, 'First');
      await escape('Point');

      await fresh();
      await page.mouse.move(133, 70);
      await page.mouse.down({button: 'right'});
      await page.mouse.move(490, 145);
      await page.mouse.up({button: 'right'});
      assert.equal(await menu.count(), 0);
      await fresh();
      await page.mouse.move(490, 145);
      await page.mouse.down({button: 'right'});
      await page.mouse.move(133, 70);
      await page.mouse.up({button: 'right'});
      const entered = await record('enteredRight', 'menu', true);
      assert.deepEqual(await page.evaluate(() => window.contextEvents), [{x: 133, y: 70, button: 2}]);
      assert.equal(entered.x, 133);
      assert.equal(entered.y, 70);
      await page.keyboard.press('Escape');
      await closed();
      await page.waitForFunction(() => document.activeElement === document.body);

      for (const [name, key] of [['shiftF10', 'Shift+F10'], ['menuKey', 'ContextMenu']]) {
        await fresh();
        await page.keyboard.press('Tab');
        await page.keyboard.press(key);
        const point = await record(name, 'menu', name === 'shiftF10');
        assert.deepEqual(await page.evaluate(() => window.contextEvents),
          [{x: 160, y: coarse ? 76 : 72, button: -1}]);
        assert.equal(point.x, 160);
        assert.equal(point.y, coarse ? 76 : 72);
        await escape('Point');
      }

      await fresh();
      await page.mouse.click(605, 437, {button: 'right'});
      const edge = await record('edge', 'menu', true);
      assert.equal(edge.x, 468);
      assert.equal(edge.y + edge.height, 437);
      await page.mouse.move(20, 20);
      await page.mouse.down({button: 'right'});
      await closed();
      await page.mouse.up({button: 'right'});

      await fresh();
      for (const label of ['Disabled point', 'Disabled hold', 'Disabled press']) {
        assert(await trigger(label).evaluate(el => el instanceof HTMLButtonElement && el.disabled && el.matches(':disabled')));
      }
      for (const label of ['Point', 'Hold', 'Edge']) {
        await page.keyboard.press('Tab');
        assert.equal((await active()).text, label);
      }
      await trigger('Point').focus();
      await trigger('Disabled point').evaluate(el => el.focus());
      assert.equal((await active()).text, 'Point');
      await page.mouse.move(140, 177);
      await page.mouse.down({button: 'right'});
      assert.equal(await menu.count(), 0);
      await page.waitForFunction(() => document.activeElement === document.body);
      await page.mouse.up({button: 'right'});
      const disabledRight = await record('disabledRight', 'menu', true);
      assert.equal(disabledRight.x, 140);
      assert.equal(disabledRight.y, 177);
      await page.keyboard.press('Escape');
      await closed();
      await page.waitForFunction(() => document.activeElement === document.body);
      await page.mouse.click(450, 177);
      assert.equal(await menu.count(), 0);
      result.disabledPressOpens = false;

      await fresh();
      await trigger('Point').focus();
      await trigger('Disabled hold').evaluate(el => el.focus());
      assert.equal((await active()).text, 'Point');
      for (const keys of ['Enter', 'Space', 'Alt+ArrowDown', 'Alt+ArrowUp', 'Alt+Enter', 'Alt+Space']) {
        await page.keyboard.press(keys);
        assert.equal(await menu.count(), 0);
      }
      await page.mouse.move(295, 177);
      await page.mouse.down();
      await delay(page, 200);
      assert.equal(await menu.count(), 0);
      assert(await page.evaluate(() => document.activeElement === document.body));
      await record('disabledHold', 'First', true);
      await page.mouse.up();
      await page.keyboard.press('Escape');
      await closed();
      await page.waitForFunction(() => document.activeElement === document.body);
      result.disabledHold.restored = 'none';

      await fresh();
      await page.mouse.click(141, 73);
      await page.mouse.move(295, 73);
      await page.mouse.down();
      await delay(page, 200);
      await page.mouse.up();
      await delay(page, 350);
      for (const key of ['Enter', 'Space', 'ArrowDown', 'ArrowUp']) {
        await trigger('Point').press(key);
        await trigger('Hold').press(key);
        assert.equal(await menu.count(), 0, key);
      }
      assert.deepEqual(await page.evaluate(() => window.menuTrace), []);

      for (const [name, key, item] of [
        ['altDown', 'Alt+ArrowDown', 'First'], ['altUp', 'Alt+ArrowUp', 'Last'],
        ['altEnter', 'Alt+Enter', 'First'], ['altSpace', 'Alt+Space', 'First'],
      ]) {
        await fresh();
        await page.keyboard.press('Tab');
        await page.keyboard.press('Tab');
        await page.keyboard.press(key);
        const keyBounds = await record(name, item, name === 'altDown');
        assert.equal(keyBounds.x, 256);
        assert.equal(keyBounds.y, coarse ? 104 : 96);
        await escape('Hold');
      }

      await fresh();
      await page.mouse.move(295, 73);
      await page.mouse.down();
      await delay(page, 300);
      assert.equal(await menu.count(), 0);
      await record('hold', 'First', true);
      await page.mouse.up();
      assert.equal((await active()).text, 'First');
      await escape('Hold');

      await fresh();
      await page.mouse.move(295, 73);
      await page.mouse.down();
      await delay(page, 200);
      await page.mouse.down({button: 'right'});
      await page.mouse.up({button: 'right'});
      await delay(page, 400);
      await record('mixedHold', 'First', true);
      await page.mouse.up();
      await escape('Hold');

      await fresh();
      await page.mouse.move(295, 73);
      await page.mouse.down();
      await delay(page, 90);
      await page.mouse.move(490, 145);
      await delay(page, 550);
      assert.equal(await menu.count(), 0);
      await page.mouse.move(295, 73);
      await delay(page, 300);
      assert.equal(await menu.count(), 0);
      await record('reenter', 'First');
      await page.mouse.up();
      await escape('Hold');

      if (coarse) {
        const cdp = await page.context().newCDPSession(page);
        const start = (x, y) => cdp.send('Input.dispatchTouchEvent',
          {type: 'touchStart', touchPoints: [{x, y, id: 1}]});
        const stop = type => cdp.send('Input.dispatchTouchEvent', {type, touchPoints: []});
        await fresh();
        await start(295, 73);
        await delay(page, 100);
        await stop('touchCancel');
        await delay(page, 560);
        assert.equal(await menu.count(), 0);
        await fresh();
        await start(295, 73);
        await record('touchHold', 'First', true);
        await stop('touchEnd');
        await page.waitForFunction(() => document.activeElement?.textContent.trim() === 'First');
        await escape('Hold');
        await fresh();
        await trigger('Point').focus();
        await start(295, 177);
        await delay(page, 160);
        assert.equal(await menu.count(), 0);
        assert.equal((await active()).text, 'Point');
        await record('disabledTouchHold', 'First', true);
        await stop('touchEnd');
        await page.waitForFunction(() => document.activeElement?.textContent.trim() === 'First');
        await escape('Point');
        result.disabledTouchHold.restored = 'previous';
        await fresh();
        await start(141, 73);
        await delay(page, 600);
        await stop('touchEnd');
        assert.equal(await menu.count(), 0);
        result.desktopTouchContextOpens = false;
      }
      result.cancellation = 'passed';
    } finally {
      await page.context().close();
    }
  }
  return profiles;
}
