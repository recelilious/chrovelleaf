import assert from 'node:assert/strict';
import {join} from 'node:path';

const anchor = '#popup-time-picker';
const dialog = '[role="dialog"]';
const calendar = `${dialog} [role="grid"] [tabindex="0"]`;
const trigger = `${anchor} button`;
const min = '2024-02-28T09:30:00';
const max = '2024-02-29T17:45:00';
const start = '2024-02-28T09:30:00';
const end = '2024-02-29T17:45:00';
const tooEarly = '2024-02-28T09:29:00';
const tooLate = '2024-02-29T17:46:00';

const key = (page, input) => page.keyboard.press(input);
const replace = (page, values) => page.evaluate(values => window.replaceBoundsFixture(values), values);
const focusMinute = (page, parent, index = 0) => page.locator(`${parent} [data-type="minute"]`).nth(index).focus();
async function step(page, parent, input, index = 0) {
  await focusMinute(page, parent, index);
  await key(page, input);
}

async function show(page) {
  await page.locator(trigger).click();
  await page.waitForFunction(selector => document.activeElement?.closest(selector), `${dialog} [role="grid"]`);
}

async function dismiss(page) {
  await key(page, 'Escape');
  await page.locator(dialog).waitFor({state: 'hidden'});
}

async function save(page) {
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  return page.evaluate(({anchor, dialog}) => {
    const field = document.querySelector(anchor);
    const popup = document.querySelector(dialog);
    const active = document.activeElement;
    const clockGroups = [...(popup?.querySelectorAll('[data-type="hour"]') ?? [])].map(hour => hour.closest('[role="group"]'));
    const read = segments => ({invalid: segments.some(part => part.getAttribute('aria-invalid') === 'true'),
      describedErrors: [...new Set(segments.flatMap(part => (part.getAttribute('aria-describedby') ?? '').split(' ')))]
        .map(id => document.getElementById(id)?.textContent).filter(text => /validation error|Value must/.test(text ?? ''))});
    const errorText = element => [...(element?.querySelectorAll('[slot="errorMessage"]') ?? [])]
      .filter(node => node.getClientRects().length > 0).map(node => node.textContent.trim());
    const nativeInvalid = element => [...element.querySelectorAll('input[type="text"][hidden]')].some(input => !input.validity.valid);
    return {
      value: window.pickerFixtureValue,
      open: field.querySelector('button').getAttribute('aria-expanded') === 'true',
      anchor: {...read([...field.querySelectorAll('[data-type][contenteditable]')]),
        marked: !!field.querySelector('[data-invalid]'), errors: errorText(field)},
      clocks: clockGroups.map(group => ({...read([...group.querySelectorAll('[data-type][contenteditable]')]),
        marked: !!group.closest('[data-invalid]'), nativeInvalid: nativeInvalid(group.parentElement)})),
      calendarErrors: errorText(popup).filter(text => text === 'Appointment validation error'),
      nativeInvalid: nativeInvalid(field),
      focus: active.dataset.type ?? active.getAttribute('aria-label') ?? active.id,
      events: window.dateEvents,
    };
  }, {anchor, dialog});
}

export async function capturePickerValidationTiming(open, output) {
  const traces = {};
  for (const kind of ['single', 'range']) {
    const last = kind === 'range' ? 1 : 0;
    for (const mode of ['default', 'aria']) {
      async function run(name, overrides, exercise) {
        const popupTime = {'validation-timing': '', kind, min, max, start, end, ...overrides};
        if (mode === 'aria') popupTime.validation = 'aria';
        const {page, context} = await open({locale: 'en-GB', browserLocale: 'en-GB', popupTime});
        const record = {};
        try {
          assert.equal(await page.evaluate(() => navigator.language), 'en-GB');
          await exercise(page, async phase => { record[phase] = await save(page); });
          traces[`${kind}.${mode}.${name}`] = record;
        } catch (error) {
          throw new Error(`${kind}.${mode}.${name}: ${JSON.stringify(await save(page))}`, {cause: error});
        } finally {
          await context.close();
        }
      }

      await run('host', {start: tooEarly}, async (page, capture) => {
        await capture('initial');
        await focusMinute(page, anchor);
        await page.locator('#after').focus();
        await capture('unchangedBlur');
        await show(page);
        await capture('opened');
        if (mode === 'default') {
          const surface = page.locator('[data-placement]').filter({has: page.locator(dialog)}).last();
          await surface.screenshot({path: join(output, `browser-${kind}-default-open.png`), animations: 'disabled'});
        }
        await dismiss(page);
        await capture('cancelled');
        await replace(page, {start, end});
        await capture('hostValid');
        await focusMinute(page, anchor);
        await replace(page, {start: tooEarly, end});
        await capture('hostInvalidWhileFocused');
        await page.locator('#after').focus();
        await capture('hostThenBlur');
        await replace(page, {start, end});
        await capture('hostRepairAfterError');
        await page.locator('#fixture-submit').click();
        await capture('validSubmitAfterError');
        await replace(page, {invalid: true});
        await capture('forcedInvalid');
        await replace(page, {invalid: null});
        await capture('releasedValid');
        await replace(page, {start: tooEarly, end: tooLate, invalid: false});
        await capture('forcedValid');
        await replace(page, {invalid: null});
        await capture('removedOverride');
      });

      await run('anchor', {}, async (page, capture) => {
        await step(page, anchor, 'ArrowDown');
        await capture('edited');
        if (last) {
          await focusMinute(page, anchor, last);
          await capture('secondEndpointFocus');
        }
        await page.locator('#after').focus();
        await capture('blurred');
        await step(page, anchor, 'ArrowUp');
        await capture('repaired');
        await page.locator('#after').focus();
        await capture('repairBlurred');
      });

      await run('popup', {}, async (page, capture) => {
        await show(page);
        await step(page, dialog, 'ArrowDown');
        await capture('startEdited');
        if (last) {
          await step(page, dialog, 'ArrowUp', last);
          await capture('endEdited');
        }
        await page.locator(calendar).first().focus();
        await capture('clockBlurred');
        if (last) {
          await step(page, dialog, 'ArrowDown', last);
          await capture('endRepaired');
        }
        await step(page, dialog, 'ArrowUp');
        await capture('startRepaired');
        await page.locator(calendar).first().focus();
        await capture('repairBlurred');
        await dismiss(page);
        await capture('closed');
        await show(page);
        await capture('reopened');
      });

      await run('cancel', {}, async (page, capture) => {
        await show(page);
        await step(page, dialog, 'ArrowDown');
        await page.locator(calendar).first().focus();
        await capture('markedClock');
        await dismiss(page);
        await capture('cancelled');
        await show(page);
        await capture('reopened');
      });

      await run('submit', {start: tooEarly}, async (page, capture) => {
        await page.locator('#fixture-submit').click();
        await capture('invalidSubmit');
        await page.locator('#fixture-reset').click();
        await capture('reset');
        await page.locator('#fixture-submit').click();
        await capture('resubmitted');
      });

      await run('selection', {start: '2024-02-29T09:29:00', end: '2024-02-29T10:30:00'}, async (page, capture) => {
        await show(page);
        await key(page, 'ArrowLeft');
        await key(page, 'Enter');
        if (last) {
          await capture('rangeAnchor');
          await key(page, 'ArrowRight');
          await key(page, 'Enter');
        }
        await page.locator(dialog).waitFor({state: 'hidden'});
        await capture('selected');
      });
    }
  }
  return traces;
}
