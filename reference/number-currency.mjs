// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

export const cases = (await readFile(new URL('../examples/numbers/currency-cases.tsv', import.meta.url), 'utf8'))
  .trim().split(/\r?\n/).map(line => {
    const [id, locale, currency, minimum, maximum] = line.split('\t');
    return {id, locale, currency, minimum: Number(minimum), maximum: Number(maximum)};
  });

export const windowPhases = ['host', 'host-negative', 'typed', 'enter', 'blur-draft', 'blur'];
export const phases = id => [...windowPhases, 'paste', ...(['bhd', 'jpy'].includes(id) ? ['partial-paste'] : []),
  ...(id === 'jpy' ? ['invalid-full-paste'] : []),
  'presentation-recommit'];

export async function captureCurrency(makePage) {
  const page = await makePage('light', 1, '?currency');
  const input = page.getByRole('textbox', {name: 'Currency', exact: true});
  const outside = page.locator('#currency-outside');
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  const rows = [];
  try {
    for (const test of cases) {
      await page.evaluate(value => window.setCurrencyCase(value), test);
      await page.waitForFunction(id => document.querySelector('#behavior').dataset.case === id, test.id);
      await page.evaluate(() => { window.numericEvents.length = 0; });
      const textFor = name => page.locator(`#currency-${name} output`).textContent();
      const sample = async phase => {
        const observed = await page.evaluate(() => ({
          model: window.currencyValue(),
          events: window.numericEvents.map(([, value]) => value)
        }));
        rows.push({id: test.id, phase, text: await input.inputValue(), ...observed,
          slider: await textFor('slider'), range: await textFor('range'), negative: await textFor('negative'),
          mixed: await textFor('mixed'), near: await textFor('near')});
      };
      await sample('host');
      await page.evaluate(() => window.assignCurrencyValue(-1.125));
      await page.waitForFunction(() => window.currencyValue() === -1.125);
      await sample('host-negative');
      const draft = test.locale === 'ar-EG' ? '٧٫١٢٥' : test.locale === 'en-US' ? '7.125' : '7,125';
      await input.selectText();
      await input.pressSequentially(draft);
      await sample('typed');
      await input.press('Enter');
      await sample('enter');
      await input.selectText();
      await input.pressSequentially('-' + draft);
      await sample('blur-draft');
      await outside.focus();
      await sample('blur');
      await input.selectText();
      const pasted = test.locale === 'ar-EG' ? '-٢٫٣٧٥' : test.locale === 'en-US' ? '-2.375' : '-2,375';
      await page.evaluate(text => navigator.clipboard.writeText(text), pasted);
      await input.press('Control+v');
      await sample('paste');
      const displayed = await input.inputValue();
      if (test.id === 'bhd' || test.id === 'jpy') {
        await input.press('End');
        await input.press('Shift+ArrowLeft');
        await page.evaluate(text => navigator.clipboard.writeText(text), test.id === 'bhd' ? '8' : '2.5');
        await input.press('Control+v');
        await sample('partial-paste');
      }
      if (test.id === 'jpy') {
        await input.selectText();
        await page.evaluate(() => navigator.clipboard.writeText('invalid'));
        await input.press('Control+v');
        await sample('invalid-full-paste');
      }
      await input.selectText();
      await page.evaluate(text => navigator.clipboard.writeText(text), displayed);
      await input.press('Control+v');
      await input.press('Enter');
      await sample('presentation-recommit');
    }
  } finally {
    await page.context().close();
  }
  assert.equal(rows.length, cases.reduce((count, test) => count + phases(test.id).length, 0));
  return rows;
}
