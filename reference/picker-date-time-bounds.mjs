import assert from 'node:assert/strict';
import {join} from 'node:path';

const anchor = '#popup-time-picker';
const dialog = '[role="dialog"]';
const key = (page, input) => page.keyboard.press(input);
const segment = (page, parent, unit, index) => page.locator(`${parent} [data-type="${unit}"]`).nth(index);
const replace = (page, values) => page.evaluate(values => window.replaceBoundsFixture(values), values);

async function show(page) {
  await page.locator(anchor + ' button').click();
  await page.waitForFunction(query => !!document.activeElement?.closest(query), dialog + ' [role="grid"]');
}

async function step(page, parent, unit, input, index = 0) {
  await segment(page, parent, unit, index).focus();
  await key(page, input);
}

async function snapshot(page) {
  return page.evaluate(({anchor, dialog}) => {
    const picker = document.querySelector(anchor);
    const popup = document.querySelector(dialog);
    const active = document.activeElement;
    const invalid = '[data-invalid], [aria-invalid="true"]';
    return {
      value: window.pickerFixtureValue,
      open: picker.querySelector('button').getAttribute('aria-expanded') === 'true',
      anchorInvalid: !!picker.querySelector(invalid),
      clocks: [...(popup?.querySelectorAll('[data-type="hour"]') ?? [])].map(hour => {
        const group = hour.closest('[role="group"]');
        const [min, max] = ['aria-valuemin', 'aria-valuemax'].map(attr => hour.getAttribute(attr));
        return {invalid: !!(hour.closest(invalid) || group?.querySelector(invalid)),
          shown: [...group.querySelectorAll('[data-type]')].map(part => part.textContent).join(''),
          hourLimits: [min, max]};
      }),
      days: [...(popup?.querySelectorAll('[role="grid"] [role="button"]') ?? [])].filter(day =>
        ['27', '28', '29', '1'].includes(day.textContent.trim())).map(day => ({
        day: day.textContent.trim(), label: day.getAttribute('aria-label'), disabled: day.getAttribute('aria-disabled') === 'true',
      })),
      focus: active.dataset.type ?? active.getAttribute('aria-label') ?? '',
      events: window.dateEvents,
    };
  }, {anchor, dialog});
}

export async function capturePickerBounds(open, output) {
  const traces = {};
  const min = '2024-02-28T09:30:20';
  const max = '2024-02-28T17:45:40';
  const locale = 'en-GB';
  async function run(name, fixture, callback) {
    const {page, context} = await open({locale, browserLocale: locale, popupTime: {validation: 'aria', ...fixture}});
    try {
      assert.equal(await page.evaluate(() => navigator.language), locale);
      traces[name] = await callback(page);
    } catch (error) {
      throw new Error(`${name}: ${JSON.stringify(await snapshot(page))}`, {cause: error});
    } finally {
      await context.close();
    }
  }
  await run('single-boundaries', {min, max, start: '2024-02-28T09:30:19', granularity: 'second'}, async page => {
    const below = await snapshot(page);
    await show(page);
    const openBelow = await snapshot(page);
    await page.locator('[data-placement]').filter({has: page.locator(dialog)}).last()
      .screenshot({path: join(output, 'browser-bounds-invalid.png'), animations: 'disabled'});
    await step(page, dialog, 'second', 'ArrowUp');
    const equalsMin = await snapshot(page);
    await step(page, dialog, 'second', 'ArrowUp');
    const aboveMin = await snapshot(page);
    await replace(page, {start: '2024-02-28T17:45:39'});
    await segment(page, dialog, 'second', 0).filter({hasText: '39'}).waitFor();
    const hostUpper = await snapshot(page);
    await step(page, dialog, 'second', 'ArrowUp');
    const equalsMax = await snapshot(page);
    await step(page, dialog, 'second', 'ArrowUp');
    const aboveMax = await snapshot(page);
    await key(page, 'Escape');
    await page.waitForFunction(query => document.activeElement?.matches(query), anchor + ' button');
    const closed = await snapshot(page);
    await step(page, anchor, 'second', 'ArrowDown');
    return {below, openBelow, equalsMin, aboveMin, hostUpper, equalsMax, aboveMax, closed, repaired: await snapshot(page)};
  });
  for (const [precision, start] of [['hour', '2024-02-28T08:30:19'], ['minute', '2024-02-28T09:29:19']]) {
    await run(precision, {min, max, start, granularity: precision}, async page => {
      await step(page, anchor, precision, 'ArrowUp');
      const hiddenBelow = await snapshot(page);
      await key(page, 'Alt+ArrowDown');
      await page.waitForFunction(query => !!document.activeElement?.closest(query), dialog + ' [role="grid"]');
      const opened = await snapshot(page);
      await step(page, dialog, precision, 'ArrowUp');
      const inside = await snapshot(page);
      await key(page, 'Escape');
      await page.waitForFunction(query => document.activeElement?.matches(query), `${anchor} [data-type="${precision}"]`);
      return {hiddenBelow, opened, inside, restored: await snapshot(page)};
    });
  }
  await run('range-boundaries', {kind: 'range', min, max, start: min, end: max, granularity: 'second'}, async page => {
    await show(page);
    await step(page, dialog, 'second', 'ArrowDown');
    const startBelow = await snapshot(page);
    await step(page, dialog, 'second', 'ArrowUp', 1);
    const bothOutside = await snapshot(page);
    await step(page, dialog, 'second', 'ArrowUp');
    const endAbove = await snapshot(page);
    await replace(page, {start: '2024-02-28T12:00:00', end: '2024-02-28T12:00:01'});
    await segment(page, dialog, 'second', 1).filter({hasText: '01'}).waitFor();
    await step(page, dialog, 'second', 'ArrowDown', 1);
    const equal = await snapshot(page);
    await step(page, dialog, 'second', 'ArrowUp');
    return {startBelow, bothOutside, endAbove, equal, reversed: await snapshot(page)};
  });
  await run('overnight', {min: '2024-02-28T22:30:00', max: '2024-02-29T02:15:00', start: '2024-02-28T23:05:00'}, async page => {
    await show(page);
    const before = await snapshot(page);
    await key(page, 'ArrowRight');
    await key(page, 'Enter');
    await page.waitForFunction(query => document.activeElement?.matches(query), anchor + ' button');
    const after = await snapshot(page);
    await show(page);
    const wrongNight = await snapshot(page);
    await replace(page, {start: '2024-02-29T01:00:00'});
    await segment(page, dialog, 'hour', 0).filter({hasText: '1'}).waitFor();
    return {before, after, wrongNight, correctNight: await snapshot(page)};
  });
  await run('interior-day', {min: '2024-02-28T22:30:00', max: '2024-03-01T02:15:00', start: '2024-02-29T10:00:00'}, async page => {
    await show(page);
    return {open: await snapshot(page)};
  });
  await run('host-bounds', {min, max, start: '2024-02-28T12:00:00'}, async page => {
    await show(page);
    const initial = await snapshot(page);
    await replace(page, {max: '2024-02-28T11:59:59'});
    await page.waitForFunction(query => !!document.querySelector(query + ' [data-invalid]'), anchor);
    const tightened = await snapshot(page);
    await replace(page, {max: '2024-02-28T12:00:00'});
    await page.waitForFunction(query => !document.querySelector(query + ' [data-invalid]'), anchor);
    return {initial, tightened, inclusive: await snapshot(page)};
  });
  await run('date-maximum', {max: '2024-02-28', start: '2024-02-28T10:00:00'}, async page => {
    await show(page);
    return {open: await snapshot(page)};
  });
  await run('native-validation-timing', {min, max, start: '2024-02-28T09:30:19', validation: 'native'}, async page => {
    const before = await snapshot(page);
    await segment(page, anchor, 'minute', 0).focus();
    await page.locator('#after').focus();
    const blur = await snapshot(page);
    await show(page);
    await step(page, dialog, 'minute', 'ArrowDown');
    return {before, blur, popupEdit: await snapshot(page)};
  });
  await run('pending', {min, max, blank: '', placeholder: '2024-02-28T08:20:19'}, async page => {
    await show(page);
    const empty = await snapshot(page);
    await segment(page, dialog, 'hour', 0).focus();
    await page.keyboard.type('0920');
    const pending = await snapshot(page);
    await key(page, 'Escape');
    await page.waitForFunction(query => document.activeElement?.matches(query), anchor + ' button');
    await show(page);
    const reopened = await snapshot(page);
    await key(page, 'Enter');
    await page.waitForFunction(query => document.querySelector(query).getAttribute('aria-expanded') !== 'true', anchor + ' button');
    return {empty, pending, reopened, committed: await snapshot(page)};
  });
  await run('zoned', {min: '2024-03-10T07:00:00+00:00[UTC]', max: '2024-03-10T09:00:00+00:00[UTC]',
    start: '2024-03-10T01:00:00-05:00[America/New_York]', placeholder: '2024-03-10T01:00:00-05:00[America/New_York]'}, async page => {
    await show(page);
    const before = await snapshot(page);
    await step(page, dialog, 'hour', 'ArrowUp');
    return {before, resolved: await snapshot(page)};
  });
  await run('zoned-cross-day', {min: '2024-03-10T00:30:00+00:00[UTC]',
    start: '2024-03-09T19:30:00-05:00[America/New_York]'}, async page => {
    await show(page);
    const equal = await snapshot(page);
    await step(page, dialog, 'minute', 'ArrowDown');
    return {equal, earlier: await snapshot(page)};
  });
  return traces;
}
