import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {PNG} from 'pngjs';

const dialog = '[role="dialog"]';
const trigger = '#popup-time-picker button';
const min = '2024-02-28T09:30:20';
const max = '2024-02-29T17:45:40';

async function capture(page, session) {
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const state = await page.evaluate(dialog => {
    const popup = document.querySelector(dialog);
    const anchors = [...document.querySelectorAll('#popup-time-picker [slot="errorMessage"]')];
    const groups = [...(popup?.querySelectorAll('[data-type="hour"][contenteditable]') ?? [])].map(element => element.closest('[role="group"]'));
    const clocks = groups.map(group => [...group.querySelectorAll('[data-type][contenteditable]')].map(part => {
      const resolve = name => (part.getAttribute(name) ?? '').split(/\s+/).filter(Boolean).map(id => {
        const node = document.getElementById(id);
        return {id, text: node?.textContent ?? null, visible: !!node?.getClientRects().length, slot: node?.slot};
      });
      return {type: part.dataset.type, role: part.getAttribute('role'), invalid: part.getAttribute('aria-invalid') === 'true',
        name: part.getAttribute('aria-label'), describedBy: resolve('aria-describedby'), errorMessage: resolve('aria-errormessage'),
        focused: part === document.activeElement};
    }));
    return {value: window.pickerFixtureValue, events: window.dateEvents, focus: document.activeElement.getAttribute('aria-label'),
      anchorErrors: anchors.filter(node => node.getClientRects().length).map(node => node.textContent), clocks};
  }, dialog);
  const {nodes} = await session.send('Accessibility.getFullAXTree');
  state.accessibility = nodes.filter(node => node.role?.value === 'spinbutton').map(node => ({name: node.name?.value,
    description: node.description?.value, invalid: node.properties?.find(property => property.name === 'invalid')?.value.value,
    focused: node.properties?.find(property => property.name === 'focused')?.value.value}));
  return state;
}

function inkBands(image, {x, y, width, height}) {
  const bands = [];
  const left = Math.ceil(x);
  const top = Math.ceil(y);
  for (let row = top; row < Math.min(image.height, Math.floor(y + height)); row++) {
    let minX = Infinity;
    let maxX = 0;
    for (let col = left; col < Math.min(image.width, Math.floor(x + width)); col++) {
      const pixel = (row * image.width + col) * 4;
      if (image.data[pixel] > 128 && image.data[pixel + 1] < 120 && image.data[pixel + 2] < 140) {
        minX = Math.min(col - left, minX);
        maxX = Math.max(col - left + 1, maxX);
      }
    }
    if (Number.isFinite(minX)) {
      const last = bands.at(-1);
      if (last && row - top - last[1] <= 2) {
        last[1] = row - top + 1;
        last[2] = Math.min(minX, last[2]);
        last[3] = Math.max(maxX, last[3]);
      } else bands.push([row - top, row - top + 1, minX, maxX]);
    }
  }
  return bands;
}

async function captureClockLayout(page, state, output) {
  const targets = state.clocks.map(group => group[0].describedBy.find(target => target.visible && target.slot === 'errorMessage'));
  state.layout = await page.evaluate(ids => ids.map(id => {
    if (!id) return null;
    const message = document.getElementById(id);
    const style = getComputedStyle(message);
    const bounds = message.getBoundingClientRect();
    const padding = parseFloat(style.paddingTop);
    const text = {x: bounds.x, y: bounds.y + padding, width: bounds.width, height: bounds.height - padding};
    const container = message.parentElement.getBoundingClientRect();
    const lines = new Map();
    const leaves = document.createTreeWalker(message, NodeFilter.SHOW_TEXT);
    while (leaves.nextNode()) {
      const range = document.createRange();
      range.selectNodeContents(leaves.currentNode);
      for (const rect of range.getClientRects()) {
        if (rect.width > 0) lines.set(rect.top, Math.max(lines.get(rect.top) ?? 0, rect.right - text.x));
      }
    }
    return {text, fieldHeight: container.height, textOffset: text.y - container.y, padding,
      fontSize: parseFloat(style.fontSize), fontWeight: Number(style.fontWeight),
      lineHeight: parseFloat(style.lineHeight), lines: [...lines].sort(([a], [b]) => a - b), ink: []};
  }), targets.map(target => target?.id));
  if (state.layout.some(Boolean) || output) {
    const buffer = await page.screenshot();
    if (output) await writeFile(output, buffer);
    const image = PNG.sync.read(buffer);
    for (const clock of state.layout) {
      if (clock) clock.ink = inkBands(image, clock.text);
    }
  }
  return state;
}

export async function capturePickerClockFeedback(open, output) {
  const result = {};
  for (const locale of ['en-GB', 'fr-FR']) {
    for (const kind of ['single', 'range']) {
      for (const validation of ['native', 'aria']) {
        const popupTime = {kind, min, max, granularity: 'second', start: min, end: max, 'clock-feedback': ''};
        if (validation === 'aria') popupTime.validation = validation;
        if (kind === 'range') popupTime['host-error'] = '';
        const {page, context} = await open({locale, browserLocale: locale, popupTime});
        const session = await context.newCDPSession(page);
        const key = name => page.keyboard.press(name);
        const snap = () => capture(page, session);
        const show = async () => {
          await page.locator(trigger).click();
          await page.locator(`${dialog} [role="grid"]`).waitFor();
        };
        const seconds = i => page.locator(`${dialog} [data-type="second"][contenteditable]`).nth(i);
        const blur = () => page.locator(`${dialog} [role="grid"] [tabindex="0"]`).first().focus();
        try {
          await show();
          const opened = await snap();
          await seconds(0).focus();
          await key('ArrowDown');
          const startEdited = await snap();
          await blur();
          const startBlurred = await captureClockLayout(page, await snap(),
            validation === 'native' ? join(output, `${locale}-${kind}-below.png`) : undefined);
          await seconds(0).focus();
          await key('ArrowUp');
          const startRepaired = await snap();
          await blur();
          const repairBlurred = await captureClockLayout(page, await snap(),
            validation === 'native' ? join(output, `${locale}-${kind}-below-repaired.png`) : undefined);
          if (kind === 'single') await page.evaluate(start => window.replaceBoundsFixture({start}), max);
          const upperSecond = seconds(kind === 'range' ? 1 : 0);
          await upperSecond.focus();
          await key('ArrowUp');
          const upperEdited = await snap();
          await blur();
          const upperBlurred = await captureClockLayout(page, await snap(),
            validation === 'native' ? join(output, `${locale}-${kind}-above.png`) : undefined);
          await upperSecond.focus();
          await key('ArrowDown');
          const upperRepaired = await snap();
          await blur();
          const upperRepairBlurred = await captureClockLayout(page, await snap(),
            validation === 'native' ? join(output, `${locale}-${kind}-above-repaired.png`) : undefined);
          if (kind === 'single') await page.evaluate(start => window.replaceBoundsFixture({start}), min);
          await seconds(0).focus();
          await key('ArrowDown');
          const retried = await snap();
          await blur();
          await key('Escape');
          await page.locator(dialog).waitFor({state: 'hidden'});
          const closed = await snap();
          await show();
          const reopened = await snap();
          assert.equal(opened.clocks.length, kind === 'range' ? 2 : 1);
          result[`${locale}.${kind}.${validation}`] = {opened, startEdited, startBlurred, startRepaired, repairBlurred,
            upperEdited, upperBlurred, upperRepaired, upperRepairBlurred, retried, closed, reopened};
        } finally { await context.close(); }
      }
    }
  }
  return result;
}

export async function capturePickerClockFormatHoldouts(open) {
  const captures = {};
  const locales = ['en-US', 'en-GB', 'fr-FR', 'ja-JP', 'ar-EG', 'hi-IN', 'th-TH'];
  const newYork = [...locales.map(locale => [locale, locale]), ['en-GB', 'fr-FR'], ['ar-EG', 'en-US']]
    .map(([locale, browserLocale]) => [locale, browserLocale, 'America/New_York', '-05:00', '-04:00']);
  for (const [locale, browserLocale, zone, winter, summer] of [...newYork,
    ['en-GB', 'en-GB', 'Europe/London', '+00:00', '+01:00'],
    ['fr-FR', 'fr-FR', 'Europe/Paris', '+01:00', '+02:00'],
    ['ja-JP', 'ja-JP', 'Asia/Tokyo', '+09:00', '+09:00'],
    ['hi-IN', 'hi-IN', 'Asia/Kolkata', '+05:30', '+05:30'],
    ['en-US', 'en-US', 'America/Havana', '-05:00', '-04:00'],
    ['th-TH', 'th-TH', 'Asia/Bangkok', '+07:00', '+07:00'],
    ['ar-EG', 'ar-EG', 'Africa/Cairo', '+02:00', '+03:00'],
    ['ar-EG', 'ar-EG', 'UTC', '+00:00', '+00:00'],
    ['en-US', 'en-US', 'Australia/Adelaide', '+10:30', '+09:30'],
  ]) {
    for (const [season, wall, offset] of [['winter', min, winter], ['summer', '2024-07-28T09:30:20', summer]]) {
      const start = `${wall}${offset}[${zone}]`;
      const name = `${locale}.${browserLocale}.${season}.${zone}`;
      const {page, context} = await open({locale, browserLocale, popupTime: {
        kind: 'single', start, min: start, granularity: 'second', validation: 'aria', 'clock-feedback': '',
      }});
      try {
        const session = await context.newCDPSession(page);
        await page.locator(trigger).click();
        await page.locator(`${dialog} [data-type="second"][contenteditable]`).focus();
        const initial = await capture(page, session);
        await page.keyboard.press('ArrowDown');
        const state = await capture(page, session);
        const [clock] = state.clocks;
        const error = clock[0].describedBy.find(node => node.visible && node.slot === 'errorMessage')?.text;
        assert.ok(error, name);
        assert.ok(state.accessibility.some(node => node.focused && node.invalid === 'true' && node.description.includes(error)), name);
        await page.keyboard.press('ArrowUp');
        const repaired = await capture(page, session);
        assert.ok(repaired.clocks[0].every(segment => !segment.invalid), name);
        captures[name] = {locale, browserLocale: await page.evaluate(() => navigator.language),
          initial: initial.value, invalid: state.value, repaired: repaired.value, message: error, state};
      } finally { await context.close(); }
    }
  }
  return captures;
}
