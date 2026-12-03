import {join} from 'node:path';

const anchor = '#popup-time-picker';
const dialog = '[role="dialog"]';
const activeGrid = '[role="dialog"] [role="grid"]';
const trigger = page => page.locator(`${anchor} button`).first();
const segment = (page, parent, type, endpoint = 0) =>
  page.locator(`${parent} [data-type="${type}"][contenteditable]`).nth(endpoint);
const key = (page, name) => page.keyboard.press(name);

async function waitForFocus(page, selector) {
  await page.waitForFunction(query => document.activeElement?.matches(query)
    || document.activeElement?.closest(query), selector);
}

async function show(page) {
  await trigger(page).click();
  await waitForFocus(page, activeGrid);
}

async function waitForClosed(page) {
  await page.waitForFunction(selector => !document.querySelector(selector).matches('[aria-expanded="true"]'),
    `${anchor} button`);
}

async function read(page) {
  return page.evaluate(({anchor, dialog}) => {
    const popup = document.querySelector(dialog);
    const active = document.activeElement;
    const readSegments = parent => [...(parent?.querySelectorAll('[data-type][contenteditable]') ?? [])]
      .map(node => [node.dataset.type, node.textContent, node.getAttribute('aria-label')]);
    const bounds = node => {
      if (!node) return null;
      const rect = node.getBoundingClientRect();
      return [rect.x, rect.y, rect.width, rect.height];
    };
    return {
      open: document.querySelector(anchor + ' button').getAttribute('aria-expanded') === 'true',
      dialogPresent: !!popup,
      triggerDisabled: document.querySelector(anchor + ' button').disabled,
      focus: active.dataset.type || active.getAttribute('aria-label') || active.getAttribute('role') || active.id,
      focusText: active.textContent.trim().slice(0, 60),
      inPopup: !!active.closest(dialog),
      anchor: readSegments(document.querySelector(anchor)),
      popup: readSegments(popup),
      geometry: popup ? {
        grid: bounds(popup.querySelector('[role="grid"]')),
        groups: [...popup.querySelectorAll('[role="group"]')].filter(group => group.querySelector('[data-type="hour"]'))
          .map(group => ({name: group.getAttribute('aria-labelledby')?.split(' ')
            .map(id => document.getElementById(id)?.textContent).filter(Boolean).join(' '), bounds: bounds(group)})),
      } : null,
      direction: getComputedStyle(document.querySelector(anchor)).direction,
      events: window.dateEvents,
    };
  }, {anchor, dialog});
}

export async function capturePopupTimes(open, output) {
  const traces = {};
  async function scenario(name, popupTime, run, locale = 'en-US') {
    const {page, context} = await open({locale, popupTime});
    try {
      traces[name] = await run(page);
    } catch (error) {
      throw new Error(`${name}: ${JSON.stringify(await read(page))}`, {cause: error});
    } finally {
      await context.close();
    }
  }
  for (const kind of ['single', 'range']) {
    for (const granularity of ['day', 'hour', 'minute', 'second']) {
      await scenario(`${kind}-${granularity}`, {kind, granularity}, async page => {
        await show(page);
        const result = {open: await read(page)};
        if (granularity === 'day') return result;
        if (granularity === 'second') {
          const surface = page.locator('[data-placement]').filter({has: page.locator(dialog)}).last();
          await surface.screenshot({path: join(output, `browser-${kind}-second.png`), animations: 'disabled'});
        }
        if (granularity === 'minute') {
          result.tabs = [];
          for (let index = 0; index < (kind === 'range' ? 8 : 5); index++) {
            await key(page, 'Tab');
            const {focus, focusText, inPopup} = await read(page);
            result.tabs.push({focus, focusText, inPopup});
          }
          await key(page, 'Shift+Tab');
          result.reverse = await read(page);
        }
        await segment(page, dialog, 'hour').focus();
        await key(page, 'ArrowUp');
        result.startEdit = await read(page);
        if (kind === 'range') {
          await segment(page, dialog, 'hour', 1).focus();
          await key(page, 'ArrowDown');
          result.endEdit = await read(page);
        }
        await key(page, 'Escape');
        await page.locator(dialog).waitFor({state: 'hidden'});
        await waitForFocus(page, `${anchor} button`);
        result.escape = await read(page);
        await segment(page, anchor, 'hour').focus();
        await key(page, 'ArrowUp');
        await key(page, 'Alt+ArrowDown');
        await waitForFocus(page, activeGrid);
        result.anchorEdit = await read(page);
        await page.evaluate(() => window.setPickerTimeHour(17));
        await page.waitForFunction(query => document.querySelector(query)?.textContent === '5',
          `${dialog} [data-type="hour"]`);
        result.hostEdit = await read(page);
        await segment(page, dialog, 'hour').focus();
        await key(page, 'Escape');
        await page.locator(dialog).waitFor({state: 'hidden'});
        await waitForFocus(page, `${anchor} [data-type="hour"]`);
        result.segmentRestore = await read(page);
        return result;
      });
    }
    await scenario(`${kind}-locked`, {kind, 'read-only': ''}, async page => {
      await segment(page, anchor, 'hour').focus();
      await key(page, 'ArrowUp');
      await key(page, 'Alt+ArrowDown');
      const readOnly = await read(page);
      if (readOnly.open) {
        await segment(page, dialog, 'hour').focus();
        await key(page, 'ArrowUp');
      }
      return {readOnly, popupEdit: await read(page)};
    });
    await scenario(`${kind}-disabled`, {kind, disabled: ''}, async page => {
      await trigger(page).evaluate(button => button.click());
      return read(page);
    });
    await scenario(`${kind}-blank`, {kind, blank: ''}, async page => {
      await show(page);
      await segment(page, dialog, 'hour').focus();
      await page.keyboard.type('0938');
      const timeOnly = await read(page);
      await key(page, 'Escape');
      await page.locator(dialog).waitFor({state: 'hidden'});
      await show(page);
      const reopened = await read(page);
      await key(page, 'Enter');
      if (kind === 'range') await key(page, 'Enter');
      await waitForClosed(page);
      return {timeOnly, reopened, committed: await read(page)};
    }, 'en-GB');
    await scenario(`${kind}-date-first`, {kind, blank: '', 'keep-open': ''}, async page => {
      await show(page);
      await key(page, 'Enter');
      if (kind === 'range') await key(page, 'Enter');
      const dateOnly = await read(page);
      for (let index = 0; index < (kind === 'range' ? 2 : 1); index++) {
        await segment(page, dialog, 'hour', index).focus();
        await page.keyboard.type('1041');
      }
      const timed = await read(page);
      await key(page, 'Escape');
      await waitForClosed(page);
      return {dateOnly, timed, closed: await read(page)};
    }, 'en-GB');
  }
  await scenario('localized', {kind: 'range', granularity: 'second'}, async page => {
    await show(page);
    return read(page);
  }, 'ar-EG');
  await scenario('single-reverse', {}, async page => {
    await show(page);
    await key(page, 'Tab');
    await key(page, 'Shift+Tab');
    await key(page, 'ArrowRight');
    await key(page, 'Enter');
    await waitForClosed(page);
    return read(page);
  });
  await scenario('range-reverse', {kind: 'range'}, async page => {
    await show(page);
    const stops = [];
    for (let index = 0; index < 3; index++) {
      await key(page, 'Shift+Tab');
      stops.push((await read(page)).focus);
    }
    await key(page, 'ArrowUp');
    return {stops, edit: await read(page)};
  });
  for (const keepOpen of [false, true]) {
    await scenario(keepOpen ? 'range-preview-pointer' : 'range-preview-tab',
      {kind: 'range', ...(keepOpen ? {'keep-open': ''} : {})}, async page => {
        await show(page);
        await key(page, 'ArrowRight');
        await key(page, 'Enter');
        const preview = await read(page);
        if (keepOpen) await segment(page, dialog, 'hour').click();
        else await key(page, 'Tab');
        await page.waitForFunction(() => window.dateEvents.some(([name]) => name === 'value'));
        if (!keepOpen) await waitForClosed(page);
        return {preview, departed: await read(page)};
      });
  }
  return traces;
}
