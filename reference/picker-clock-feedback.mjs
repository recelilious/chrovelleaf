import assert from 'node:assert/strict';
import {join} from 'node:path';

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
          const startBlurred = await snap();
          if (validation === 'native') await page.screenshot({path: join(output, `${locale}-${kind}-below.png`)});
          await seconds(0).focus();
          await key('ArrowUp');
          const startRepaired = await snap();
          await blur();
          const repairBlurred = await snap();
          const upper = {};
          if (kind === 'range') {
            await seconds(1).focus();
            await key('ArrowUp');
            upper.edited = await snap();
            await blur();
            upper.blurred = await snap();
            await seconds(1).focus();
            await key('ArrowDown');
            upper.repaired = await snap();
            await blur();
            upper.repairBlurred = await snap();
          }
          await seconds(0).focus();
          await key('ArrowDown');
          await blur();
          await key('Escape');
          await page.locator(dialog).waitFor({state: 'hidden'});
          const closed = await snap();
          await show();
          const reopened = await snap();
          assert.equal(opened.clocks.length, kind === 'range' ? 2 : 1);
          result[`${locale}.${kind}.${validation}`] = {opened, startEdited, startBlurred, startRepaired, repairBlurred, upper, closed, reopened};
        } finally { await context.close(); }
      }
    }
  }
  return result;
}
