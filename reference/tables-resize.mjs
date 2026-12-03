import assert from 'node:assert/strict';

async function dynamicColumnTrace(open) {
  const {page, grid} = await open('light', false, '&resize');
  try {
    const header = grid.getByRole('columnheader', {name: /Name/});
    const trigger = header.getByRole('button');
    const range = header.locator('input[type=range]');
    const resize = page.getByRole('menuitem', {name: 'Resize column'});
    const ascending = page.getByRole('menuitem', {name: 'Sort Ascending'});
    const settle = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const update = async options => {
      await page.evaluate(options => window.setFixtureColumn(options), options);
      await settle();
    };
    const trace = {};
    const measure = async name => {
      await settle();
      trace[name] = {
        width: await header.evaluate(element => element.getBoundingClientRect().width),
        range: await range.evaluate(element => [Number(element.min), Number(element.max), Number(element.value)]),
        last: await page.evaluate(() => window.fixtureEvents.at(-1)),
      };
    };
    await trigger.click();
    await resize.click();
    await page.waitForFunction(() => document.activeElement?.getAttribute('type') === 'range');
    await update({maxWidth: 150});
    await measure('narrow upper bound');
    await page.keyboard.press('ArrowUp');
    await measure('grow to narrow upper bound');
    await update({maxWidth: 220});
    await page.keyboard.press('ArrowUp');
    await measure('grow after widening upper bound');
    await update({minWidth: 164});
    await measure('raise lower bound past current width');
    await page.keyboard.press('ArrowDown');
    await measure('shrink to new lower bound');
    await update({minWidth: 96});
    await page.keyboard.press('ArrowDown');
    await measure('shrink after lowering bound');
    await page.keyboard.press('Escape');
    await settle();

    const focusedCommand = () => page.evaluate(() => document.activeElement?.dataset.key ?? '');
    await trigger.click();
    await resize.focus();
    await update({allowsSorting: false});
    await ascending.waitFor({state: 'hidden'});
    trace.resizeAfterRemovingSort = await focusedCommand();
    await update({allowsSorting: true});
    await ascending.waitFor();
    trace.resizeAfterAddingSort = await focusedCommand();
    await ascending.focus();
    await update({allowsSorting: false});
    await ascending.waitFor({state: 'hidden'});
    trace.focusAfterRemovingActiveSort = await focusedCommand();
    assert.deepEqual(trace, {
      'narrow upper bound': {width: 144, range: [96, 150, 144], last: ['resize-start', 'c0', 144]},
      'grow to narrow upper bound': {width: 150, range: [96, 150, 150], last: ['resize-change', 'c0', 150]},
      'grow after widening upper bound': {width: 160, range: [96, 220, 160], last: ['resize-change', 'c0', 160]},
      'raise lower bound past current width': {width: 164, range: [164, 220, 164], last: ['resize-change', 'c0', 160]},
      'shrink to new lower bound': {width: 164, range: [164, 220, 164], last: ['resize-change', 'c0', 164]},
      'shrink after lowering bound': {width: 154, range: [96, 220, 154], last: ['resize-change', 'c0', 154]},
      resizeAfterRemovingSort: 'resize',
      resizeAfterAddingSort: 'resize',
      focusAfterRemovingActiveSort: '',
    });
    return trace;
  } finally {
    await page.close();
  }
}

export async function resizeTrace(open) {
  const traces = {};
  for (const rtl of [false, true]) {
    const {page, grid} = await open('light', false, '&resize' + (rtl ? '&rtl' : ''));
    try {
      const header = grid.getByRole('columnheader', {name: /Name/});
      const trigger = header.getByRole('button').first();
      const items = page.getByRole('menuitem');
      const steps = [];
      const active = () => page.evaluate(() => ({
        tag: document.activeElement.tagName, type: document.activeElement.getAttribute('type'),
        text: document.activeElement.textContent.trim().slice(0, 48),
      }));
      const record = async step => {
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        steps.push({step, width: await header.evaluate(element => element.getBoundingClientRect().width), focus: await active()});
      };
      const begin = async (keyboard = '') => {
        await trigger.click();
        if (keyboard === 'Enter') {
          await items.last().waitFor();
          await page.keyboard.press('Escape');
          await items.last().waitFor({state: 'hidden'});
          await page.waitForFunction(() => document.activeElement?.getAttribute('aria-haspopup') === 'true');
          await page.keyboard.press('Enter');
        }
        await items.last().waitFor();
        const labels = await items.allTextContents();
        assert.equal(labels.length, 3);
        if (keyboard) {
          if (keyboard === 'Enter') await page.keyboard.press('End');
          else await items.last().focus();
          const eventCount = await page.evaluate(() => window.fixtureEvents.length);
          await page.keyboard.down(keyboard);
          assert.equal(await page.evaluate(() => window.fixtureEvents.length), eventCount + 1);
          await page.keyboard.up(keyboard);
          assert.equal(await page.evaluate(() => window.fixtureEvents.length), eventCount + 1);
          assert.equal(await page.evaluate(() => window.fixtureEvents.at(-1)[0]), 'resize-start');
        } else {
          await items.last().click();
        }
        await page.waitForFunction(() => document.activeElement?.getAttribute('type') === 'range');
        return labels;
      };
      const labels = await begin('Enter');
      await record('start');
      await page.keyboard.down('ArrowRight');
      await record('ArrowRight');
      await page.keyboard.up('ArrowRight');
      for (const key of ['ArrowLeft', 'ArrowUp', 'ArrowDown', 'ArrowUp']) {
        await page.keyboard.press(key);
        await record(key);
      }
      await page.keyboard.down('Escape');
      await record('Escape');
      assert.deepEqual(await page.evaluate(() => window.fixtureEvents.at(-1)), ['resize-end', 'c0', 154]);
      await page.keyboard.up('Escape');
      for (const key of ['Enter', 'Space', 'Tab']) {
        await begin(key === 'Space' ? 'Space' : '');
        await page.keyboard.press('ArrowUp');
        await page.keyboard.press(key);
        await record(key);
      }
      await begin();
      for (let step = 0; step < 20; step++) await page.keyboard.press('ArrowUp');
      await record('maximum');
      await page.keyboard.press('ArrowDown');
      await record('reverse at maximum');
      for (let step = 0; step < 20; step++) await page.keyboard.press('ArrowDown');
      await record('minimum');
      await page.keyboard.press('ArrowUp');
      await record('reverse at minimum');
      await page.keyboard.press('Enter');
      await record('finish');
      const expectedWidths = [144, rtl ? 134 : 154, 144, 154, 144, 154, 154, 164, 174, 184, 220, 210, 96, 106, 106];
      assert.deepEqual(steps.map(({width}) => width), expectedWidths);
      assert(steps.slice(0, 6).every(({focus}) => focus.type === 'range'));
      if (!rtl) assert.deepEqual(labels, ['Sort Ascending', 'Sort Descending', 'Resize column']);

      const handle = header.locator('[data-resizable-direction]');
      await header.hover();
      await handle.waitFor();
      const hit = await handle.evaluate(element => {
        const {x, y, width, height} = element.getBoundingClientRect();
        const center = y + height / 2;
        for (let offset = 1; offset < width; offset++) {
          if (element.contains(document.elementFromPoint(x + offset, center))) return {x: x + offset, y: center};
        }
        return null;
      });
      if (hit) {
        await page.mouse.move(hit.x, hit.y);
        await page.mouse.down();
        await record('pointer press');
        await page.mouse.move(hit.x + (rtl ? -36 : 36), hit.y + 65);
        await record('pointer drag');
        await page.mouse.up();
        await record('pointer release outside header');
        assert.deepEqual(steps.slice(-3).map(({width}) => width), [106, 142, 142]);
      }
      if (!rtl) assert(hit, 'LTR column boundary receives native browser pointer events');
      const events = await page.evaluate(() => window.fixtureEvents);
      const sessions = [[144, 154], [154, 164], [164, 174], [174, 184], [184, 106]];
      if (hit) sessions.push([106, 142]);
      assert.deepEqual(events.filter(([kind]) => kind !== 'resize-change'),
        sessions.flatMap(([start, end]) => [['resize-start', 'c0', start], ['resize-end', 'c0', end]]));
      traces[rtl ? 'rtl' : 'ltr'] = {labels, steps, pointerHandleHit: Boolean(hit), events};
    } finally {
      await page.close();
    }
  }
  return {...traces, dynamic: await dynamicColumnTrace(open)};
}
