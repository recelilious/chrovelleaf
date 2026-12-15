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
    const geometry = groups.map(group => {
      const strip = group.parentElement;
      const box = strip.parentElement;
      const field = box.parentElement;
      const panel = popup.parentElement;
      const second = group.querySelector('[data-type="second"]');
      const rect = node => {
        const {x, y, width, height} = node.getBoundingClientRect();
        return {x, y, width, height};
      };
      return {field: rect(field), box: rect(box), strip: rect(strip), second: rect(second),
        label: rect(field.firstElementChild), panel: rect(panel), scrollX: strip.scrollLeft, scrollY: panel.scrollTop};
    });
    return {value: window.pickerFixtureValue, events: window.dateEvents, focus: document.activeElement.getAttribute('aria-label'),
      anchorErrors: anchors.filter(node => node.getClientRects().length).map(node => node.textContent), clocks, geometry};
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
    const inkWidth = Math.max(text.width, ...lines.values());
    return {text, inkWidth, fieldHeight: container.height, textOffset: text.y - container.y, padding,
      fontSize: parseFloat(style.fontSize), fontWeight: Number(style.fontWeight),
      lineHeight: parseFloat(style.lineHeight), lines: [...lines].sort(([a], [b]) => a - b), ink: []};
  }), targets.map(target => target?.id));
  if (state.layout.some(Boolean) || output) {
    const buffer = await page.screenshot();
    if (output) await writeFile(output, buffer);
    const image = PNG.sync.read(buffer);
    for (const [index, clock] of state.layout.entries()) {
      if (!clock) continue;
      const {panel} = state.geometry[index];
      const height = Math.max(0, Math.min(clock.text.height, panel.y + panel.height - clock.text.y));
      clock.visibleHeight = height;
      clock.ink = inkBands(image, {...clock.text,
        width: Math.min(clock.inkWidth, panel.x + panel.width - clock.text.x), height});
    }
  }
  return state;
}

export async function capturePickerClockFeedback(open, output, coarse = false) {
  const result = {};
  for (const locale of coarse ? ['fr-FR'] : ['en-GB', 'fr-FR']) {
    for (const kind of coarse ? ['range'] : ['single', 'range']) {
      for (const validation of coarse ? ['aria', 'form-native'] : ['native', 'aria', 'form-native']) {
        const popupTime = {kind, min, max, granularity: 'second', start: min, end: max, 'clock-feedback': ''};
        if (validation !== 'native') popupTime.validation = validation === 'aria' ? 'aria' : 'native';
        if (kind === 'range') popupTime['host-error'] = '';
        if (coarse) popupTime['public-form'] = '';
        const {page, context} = await open({locale, browserLocale: locale, popupTime, coarse, mobile: false});
        const session = await context.newCDPSession(page);
        const key = name => page.keyboard.press(name);
        const snap = () => capture(page, session);
        const paint = async phase => captureClockLayout(page, await snap(), join(output, `${locale}-${kind}-${validation}-${phase}.png`));
        const show = async (keyboard = false) => {
          if (keyboard) await key('Enter');
          else await page.locator(trigger).click();
          await page.locator(`${dialog} [role="grid"]`).waitFor();
          // Finish finite CSS transitions before recording the mounted layout and its ink.
          await page.screenshot({animations: 'disabled'});
          await page.waitForFunction(selector => {
            const popup = document.querySelector(selector);
            if (!popup) return false;
            for (let element = popup; element; element = element.parentElement) {
              if (element.hasAttribute('data-entering') || Number(getComputedStyle(element).opacity) < 1) return false;
            }
            return true;
          }, dialog);
        };
        const seconds = i => page.locator(`${dialog} [data-type="second"][contenteditable]`).nth(i);
        const blur = () => page.locator(`${dialog} [role="grid"] [tabindex="0"]`).first().focus();
        try {
          await show();
          const opened = await paint('opened');
          await seconds(0).focus();
          await key('ArrowDown');
          const startEdited = await paint('below-edit');
          await blur();
          const startBlurred = await paint('below-blur');
          await seconds(0).focus();
          await key('ArrowUp');
          const startRepaired = await paint('below-repair');
          await blur();
          const repairBlurred = await paint('below-repair-blur');
          if (kind === 'single') await page.evaluate(start => window.replaceBoundsFixture({start}), max);
          const upperSecond = seconds(kind === 'range' ? 1 : 0);
          await upperSecond.focus();
          await key('ArrowUp');
          const upperEdited = await paint('above-edit');
          await blur();
          const upperBlurred = await paint('above-blur');
          await upperSecond.focus();
          await key('ArrowDown');
          const upperRepaired = await paint('above-repair');
          await blur();
          const upperRepairBlurred = await paint('above-repair-blur');
          if (kind === 'single') await page.evaluate(start => window.replaceBoundsFixture({start}), min);
          await seconds(0).focus();
          await key('ArrowDown');
          const retried = await paint('retry');
          await blur();
          await key('Escape');
          await page.locator(dialog).waitFor({state: 'hidden'});
          if (coarse) await page.waitForFunction(selector => document.activeElement === document.querySelector(selector), trigger);
          const closed = await paint('closed');
          await show(coarse);
          const reopened = await paint('reopened');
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
