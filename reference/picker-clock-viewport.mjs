import assert from 'node:assert/strict';
import {join} from 'node:path';

const trigger = '#popup-time-picker button';
const popup = '[data-placement]';
const grid = '[role="dialog"] [role="grid"]';
const cases = [
  ['range-room-below', 'range', 650, 48, true],
  ['range-room-above', 'range', 650, 530, true],
  ['range-no-flip', 'range', 650, 530, false],
  ['range-overflow-below', 'range', 360, 145, true],
  ['range-overflow-above', 'range', 375, 210, true],
  ['single-overflow', 'single', 360, 145, true],
];

const wait = page => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
const replace = (page, values) => page.evaluate(next => window.replaceBoundsFixture(next), values);

function state(page) {
  return page.evaluate(({trigger, popup}) => {
    const button = document.querySelector(trigger);
    const anchor = button.closest('[role="presentation"]');
    const dialog = document.querySelector('[role="dialog"]');
    const panel = dialog?.closest(popup);
    const scroll = dialog?.parentElement;
    const active = document.activeElement;
    const rect = node => node ? (({x, y, width, height}) => [x, y, width, height])(node.getBoundingClientRect()) : null;
    const clocks = [...(dialog?.querySelectorAll('[data-type="hour"]') ?? [])].map(hour => {
      const group = hour.closest('[role="group"]');
      const described = group.getAttribute('aria-labelledby')?.split(' ').map(id => document.getElementById(id)?.textContent).join(' ');
      const input = [...group.querySelectorAll('[contenteditable]')];
      const field = group.parentElement.parentElement;
      const [x, y, width, height] = rect(hour);
      const hit = document.elementFromPoint(x + width / 2, y + height / 2);
      return {name: described, rect: rect(field), hour: rect(hour), focus: input.includes(active), hit: hour.contains(hit),
        hitKind: hit?.dataset.type ?? hit?.tagName ?? null};
    });
    return {viewport: [innerWidth, innerHeight], anchor: rect(anchor), panel: rect(panel),
      placement: panel?.dataset.placement ?? null, scroll: scroll ? {offset: scroll.scrollTop, height: scroll.clientHeight, content: scroll.scrollHeight} : null,
      open: button.getAttribute('aria-expanded') === 'true', calendarError: [...(dialog?.querySelectorAll('[slot="errorMessage"]') ?? [])]
        .some(error => error.textContent === 'Appointment validation error'),
      focus: active === button ? 'trigger' : active.dataset.type ?? active.getAttribute('role'), clocks, value: window.pickerFixtureValue};
  }, {trigger, popup});
}

export async function capturePickerClockViewport(open, output) {
  const traces = {};
  for (const [name, kind, height, y, flip] of cases) {
    const upper = '2024-02-29T17:45:00';
    const valid = '2024-02-28T09:30:00';
    const invalid = '2024-02-28T09:29:00';
    const {context, page} = await open({dimensions: {width: 720, height}, locale: 'en-GB', browserLocale: 'en-GB',
      popupTime: {kind, 'validation-timing': '', 'no-flip': flip ? '0' : '1',
        start: valid, end: upper, min: valid, max: upper, 'keep-open': ''}});
    try {
      await page.evaluate(({trigger, y}) => Object.assign(document.querySelector(trigger).closest('[role="presentation"]').style,
        {position: 'absolute', left: '32px', top: `${y}px`, width: '360px', height: '32px', boxSizing: 'border-box'}), {trigger, y});
      const show = async () => {
        await page.locator(trigger).click();
        await page.locator(grid).waitFor();
        await page.locator(popup).filter({has: page.locator(grid)}).last().evaluate(async element => {
          await Promise.allSettled(element.getAnimations().map(animation => animation.finished));
        });
        await wait(page);
      };
      const snap = async () => { await wait(page); return state(page); };
      const trace = {};
      await show();
      trace.opened = await snap();
      await replace(page, {start: invalid, end: upper, invalid: true});
      trace.error = await snap();
      await page.screenshot({path: join(output, `${name}-error.png`), animations: 'disabled'});
      await replace(page, {start: valid, end: upper, invalid: null});
      trace.repair = await snap();
      const focusClock = async (index, direction) => {
        for (let steps = 0; steps < 15; ++steps) {
          await page.keyboard.press(direction);
          const current = await snap();
          if (current.clocks[index].focus) return current;
        }
        throw new Error(`${name} did not reach clock ${index} with ${direction}`);
      };
      trace.firstTab = await focusClock(0, 'Tab');
      if (kind === 'range') trace.secondTab = await focusClock(1, 'Tab');
      if (kind === 'range') trace.firstBacktab = await focusClock(0, 'Shift+Tab');
      await replace(page, {start: valid, end: upper, invalid: true});
      trace.focusedError = await snap();
      await replace(page, {invalid: null});
      trace.focusedRepair = await snap();
      await page.keyboard.press('Escape');
      await page.locator(grid).waitFor({state: 'hidden'});
      trace.closed = await snap();
      await show();
      trace.reopened = await snap();
      const [px, py, pw, ph] = trace.reopened.panel;
      await page.mouse.move(px + pw - 24, py + Math.min(60, ph / 2));
      await page.mouse.wheel(0, 800);
      if (trace.reopened.scroll.content > trace.reopened.scroll.height) {
        await page.waitForFunction(() => document.querySelector('[role="dialog"]').parentElement.scrollTop > 0);
      }
      trace.wheel = await snap();
      await page.screenshot({path: join(output, `${name}-wheel.png`), animations: 'disabled'});
      trace.pointer = [];
      for (const [index, clock] of trace.wheel.clocks.entries()) {
        assert(clock.hit, `${name} clock ${index} hit after wheel: ${JSON.stringify(trace.wheel)}`);
        const [x, y, width, height] = clock.hour;
        await page.mouse.click(x + width / 2, y + height / 2);
        await page.keyboard.press(index ? 'ArrowDown' : 'ArrowUp');
        trace.pointer.push(await snap());
      }
      await page.mouse.move(px + pw - 24, py + Math.min(60, ph / 2));
      await page.mouse.wheel(0, -800);
      await page.waitForFunction(() => document.querySelector('[role="dialog"]').parentElement.scrollTop === 0);
      trace.wheelUp = await snap();
      traces[name] = trace;
    } finally { await context.close(); }
  }
  return traces;
}
