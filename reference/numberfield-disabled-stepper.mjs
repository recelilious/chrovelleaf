// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';

export const disabledStepperPaths = ['direct', 'from-editor', 'outside', 'hold', 'tab-disabled', 'back-disabled', 'tab', 'back'];

async function capture(page, theme, slot, path) {
  const stepper = page.locator(`.number [slot=${slot}]`);
  const editor = page.locator('.number input');
  const delta = slot === 'increment' ? 2 : -2;
  const held = path === 'hold';
  const first = held ? 7 + delta : 7;
  const rows = [];
  const mark = async (action, owner, disabled, value, changes = []) => {
    const actual = await stepper.evaluate(button => {
      const active = document.activeElement;
      const input = document.querySelector('.number input');
      return {
        owner: active === button ? button.slot : active === input ? 'editor' : active.id || active.tagName,
        disabled: button.getAttribute('aria-disabled') === 'true',
        tabIndex: button.tabIndex,
        value: Number(input.value),
        changes: window.numericEvents.splice(0)
      };
    });
    assert.deepEqual(actual, {owner, disabled, tabIndex: -1, value, changes},
      `${theme}/${slot}/${path}/${action}`);
    rows.push({action, ...actual});
  };
  const disable = async disabled => {
    await page.evaluate(flag => window.setNumericDisabled(flag), disabled);
    await page.locator(disabled ? '.number input:disabled' : '.number input:enabled')
      .waitFor({state: 'attached', timeout: 5000});
    await page.clock.runFor(32);
    assert.equal(await editor.isDisabled(), disabled);
  };

  await page.evaluate(() => window.setNumericNumber(7));
  await page.waitForFunction(() => document.querySelector('.number input').value === '7');
  await page.clock.install();
  await page.clock.pauseAt(new Date(Date.now() + 100));
  if (path === 'from-editor') await editor.focus();
  await stepper.focus();
  await mark('entered', slot, false, 7);
  if (held) {
    await page.keyboard.down('Space');
    await page.clock.runFor(25);
  }
  await disable(true);
  await mark('disabled', slot, true, first, held ? [['number', first]] : []);
  let owner = slot;
  if (held) {
    await page.clock.runFor(560);
    await mark('held', slot, true, first);
    await page.keyboard.up('Space');
  } else if (path === 'outside') {
    await page.locator('#after-amount').focus();
    owner = 'after-amount';
  } else if (path === 'tab-disabled' || path === 'back-disabled') {
    await page.keyboard.press(path === 'tab-disabled' ? 'Tab' : 'Shift+Tab');
    owner = path === 'tab-disabled' ? 'after-amount' : 'before';
  } else {
    await page.keyboard.press('Space');
    await page.keyboard.press('Enter');
  }
  await mark('disabled-action', owner, true, first);
  await disable(false);
  await mark('reenabled', owner, false, first);
  if (path === 'tab' || path === 'back') {
    await page.keyboard.press(path === 'tab' ? 'Tab' : 'Shift+Tab');
    await mark('traversed', path === 'tab' ? 'after-amount' : 'editor', false, first);
  } else if (owner === slot) {
    await page.keyboard.press('Enter');
    await mark('activated', slot, false, first + delta, [['number', first + delta]]);
  }
  return {theme, slot, path, rows};
}

export async function captureDisabledStepper(makePage) {
  const cases = [];
  for (const theme of ['light', 'dark']) {
    for (const slot of ['increment', 'decrement']) {
      for (const path of disabledStepperPaths) {
        const page = await makePage(theme, 1, '?focus');
        try {
          cases.push(await capture(page, theme, slot, path));
        } finally {
          await page.context().close();
        }
      }
    }
  }
  return cases;
}

export async function captureDisabledStepperDepartures(makePage) {
  const cases = [];
  for (const theme of ['light', 'dark']) {
    for (const slot of ['increment', 'decrement']) {
      for (const path of ['hide', 'remove']) {
        const page = await makePage(theme, 1, '?focus');
        try {
          const stepper = page.locator(`.number [slot=${slot}]`);
          const input = page.locator('.number input');
          const rows = [];
          const mark = async (action, expectedOwner) => {
            const sample = await page.evaluate(() => ({
              owner: document.activeElement.slot || document.activeElement.tagName,
              value: window.getNumericNumber(),
              changes: window.numericEvents.splice(0)
            }));
            assert.deepEqual(sample, {owner: expectedOwner, value: 7, changes: []}, `${theme}/${slot}/${path}/${action}`);
            rows.push({action, ...sample});
          };
          await page.evaluate(() => window.setNumericNumber(7));
          await page.waitForFunction(() => window.getNumericNumber() === 7);
          await stepper.focus();
          await mark('entered', slot);
          await page.evaluate(() => window.setNumericDisabled(true));
          await page.locator('.number input:disabled').waitFor({state: 'attached'});
          assert.equal(await stepper.getAttribute('aria-disabled'), 'true');
          await stepper.evaluate(el => el.click());
          await mark('disabled-action', slot);
          await page.evaluate(path => path === 'hide' ? window.setNumericHideStepper(true) :
            window.setNumericAmountPresent(false), path);
          await stepper.waitFor({state: 'detached'});
          await mark('disappeared', 'BODY');
          await page.evaluate(() => {
            window.setNumericHideStepper(false);
            window.setNumericAmountPresent(true);
          });
          await stepper.waitFor({state: 'attached'});
          await mark('restored', 'BODY');
          await page.evaluate(() => window.setNumericDisabled(false));
          await page.locator('.number input:enabled').waitFor({state: 'attached'});
          assert.equal(await input.isDisabled(), false);
          await page.keyboard.press('Enter');
          await mark('reenabled', 'BODY');
          cases.push({theme, slot, path, rows});
        } finally {
          await page.context().close();
        }
      }
    }
  }
  return cases;
}
