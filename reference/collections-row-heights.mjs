import {writeFile} from 'node:fs/promises';
import {join} from 'node:path';

export async function captureRowHeights(browser, origin, output) {
  const all = {chromium: browser.version(), cases: []};
  for (const [width, wrap] of [[320, false], [320, true], [220, true]]) {
    const page = await browser.newPage({viewport: {width: 420, height: 240}, deviceScaleFactor: 1,
      colorScheme: 'light', locale: 'en-US'});
    page.setDefaultTimeout(8000);
    await page.route('**/*', route => new URL(route.request().url()).origin === origin
      ? route.continue() : route.abort());
    const kind = width + (wrap ? '-wrap' : '-truncate');
    await page.goto(origin + '/?width=' + width + (wrap ? '&wrap' : ''));
    const subject = page.locator('#subject');
    const grid = subject.getByRole('grid');
    const findRow = key => grid.locator('[role=row][data-key=' + JSON.stringify(key) + ']');
    await findRow('e').waitFor({state: 'attached'});
    const snapshot = () => grid.evaluate(async el => {
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      return {
        viewport: el.clientHeight, extent: el.scrollHeight, offset: el.scrollTop,
        focus: document.activeElement?.closest('[role=row]')?.dataset.key ?? '',
        rows: Object.fromEntries([...el.querySelectorAll('[role=row][data-key]')].map(row => [
          row.dataset.key, {
            height: row.getBoundingClientRect().height,
            slots: Object.fromEntries([...row.querySelectorAll('[slot=label],[slot=description]')].map(slot => [
              slot.slot, {height: slot.getBoundingClientRect().height, lineHeight: getComputedStyle(slot).lineHeight}
            ]))
          }
        ]))
      };
    });
    const capture = name => subject.screenshot({path: join(output, kind + '-' + name + '.png')});
    const waitForFocus = id => page.waitForFunction(key =>
      document.activeElement?.closest('[role=row]')?.dataset.key === key, id);
    const waitForIndex = (key, index) => page.waitForFunction(([key, index]) =>
      Number(document.querySelector('[data-key=' + JSON.stringify(key) + ']')?.getAttribute('aria-rowindex')) === index,
    [key, index]);
    const waitForEnd = () => page.waitForFunction(() => {
      const el = document.querySelector('#subject [role=grid]');
      return el.scrollTop === el.scrollHeight - el.clientHeight;
    });
    await page.locator('#before').focus();
    await page.keyboard.press('Tab');
    await waitForFocus('a');
    const first = await snapshot();
    await capture('first');
    await page.keyboard.press('End');
    await waitForFocus('f');
    await waitForEnd();
    const end = await snapshot();
    await capture('end');
    await page.keyboard.press('PageUp');
    await waitForFocus(width === 220 ? 'd' : 'c');
    const pageUp = await snapshot();
    await page.keyboard.press('End');
    await waitForFocus('f');
    await waitForEnd();
    await page.evaluate(() => window.reorderFixtureRows(['e', 'a', 'b', 'c', 'd', 'f']));
    await waitForIndex('c', 4);
    const reordered = await snapshot();
    await page.keyboard.press('Home');
    await waitForFocus('e');
    await waitForIndex('e', 1);
    await capture('reordered-home');
    await page.keyboard.press('End');
    await waitForFocus('f');
    await waitForEnd();
    await page.evaluate(() => window.removeFixtureRow('e'));
    await findRow('e').waitFor({state: 'detached'});
    await waitForIndex('f', 5);
    const filtered = await snapshot();
    await page.evaluate(() => window.replaceFixtureRows());
    await waitForIndex('f', 6);
    const replaced = await snapshot();
    all.cases.push({width, wrap, first, end, pageUp, reordered, filtered, replaced});
    await page.close();
  }
  await writeFile(join(output, 'collections-row-heights-browser.json'), JSON.stringify(all, null, 2) + '\n');
}
