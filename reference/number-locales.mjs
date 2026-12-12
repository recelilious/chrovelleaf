// SPDX-License-Identifier: Apache-2.0
import {readFile} from 'node:fs/promises';

export const cases = (await readFile(new URL('../examples/numbers/locale-cases.tsv', import.meta.url), 'utf8'))
  .trimEnd().split(/\r?\n/).map((line, id) => {
    const [locale, input, grouping, editStyle = 'decimal', currency = 'USD'] = line.split('\t');
    return {id, locale, input, grouping: grouping === 'true', editStyle, currency};
  });

export const displays = [
  ['host-large', 'decimal', 1234567.5, 1234.5, 12345.5],
  ['host-signed', 'decimal', -1234.5, -12345.5, -1234.5],
  ['host-currency', 'currency', -1234.5, -2.375, 1.125],
  ['host-percent', 'percent', 0.125, 0.125, 0.375],
  ['host-currency-collapse', 'currency', 1.125, 1.125, 2.375],
  ['host-percent-approximate', 'percent', 0, 0, 0],
];
export const phases = [...displays.map(([phase]) => phase),
  'typed', 'enter', 'retyped', 'blur-equivalent', 'typed-negative', 'blur-negative'];

export async function captureLocales(makePage) {
  const page = await makePage('light', 1, '?locale');
  const input = page.getByRole('textbox', {name: 'Amount', exact: true});
  const outside = page.getByRole('button', {name: 'Outside', exact: true});
  const rows = [];
  try {
    for (const test of cases) {
      const load = async (phase, style, value, start, end) => {
        const key = test.id + ':' + phase;
        await page.evaluate(data => window.setLocaleCase(data), {...test, key, style, value, start, end, sliderValue: phase === 'edit' ? -0.125 : value});
        await page.locator('#behavior[data-case="' + key + '"]').waitFor({state: 'attached'});
        await page.evaluate(() => { window.numericEvents.length = 0; });
      };
      const sample = async phase => {
        const observed = await input.evaluate(element => ({
          text: element.value, model: window.localeValue(), focused: document.activeElement === element,
          events: window.numericEvents.map(([, value]) => value)
        }));
        rows.push({id: test.id, phase, ...observed,
          slider: await page.locator('#locale-slider output').textContent(),
          range: await page.locator('#locale-range output').textContent()});
      };
      for (const spec of displays) {
        await load(...spec);
        await sample(spec[0]);
      }
      const editRange = test.editStyle === 'percent' ? [0.125, 0.375] : [-0.375, -0.375];
      await load('edit', test.editStyle, 0.5, ...editRange);
      await input.selectText();
      await input.press('Backspace');
      await input.pressSequentially(test.input);
      await sample('typed');
      await input.press('Enter');
      await sample('enter');
      const displayed = await input.inputValue();
      await input.selectText();
      if (test.locale === 'pa-Guru-IN') await input.pressSequentially(displayed);
      else await page.keyboard.insertText(displayed);
      await sample('retyped');
      await outside.focus();
      await sample('blur-equivalent');
      await input.selectText();
      await input.press('Backspace');
      await input.pressSequentially('-' + test.input);
      await sample('typed-negative');
      await outside.focus();
      await sample('blur-negative');
    }
  } finally {
    await page.context().close();
  }
  return rows;
}
