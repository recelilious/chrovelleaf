// SPDX-License-Identifier: Apache-2.0
const modes = new Map([
  ['legacy', undefined], ['auto', 'auto'], ['always', 'always'], ['min2', 'min2'],
  ['true', true], ['never', false], ['legacy-off', false],
]);
// Both slider implementations can snap these binary-exact values on the same grid.
const step = 1 / 256;
const percentAmount = magnitude => Math.round(magnitude / 100 / step) * step;

function* cases() {
  for (const locale of ['en-US', 'es-ES', 'pl-PL', 'en-IN']) {
    for (const style of ['decimal', 'currency', 'percent']) {
      for (const magnitude of [999, 1000, 9999, 10000, -999, -1000, -9999, -10000]) {
        const value = style === 'percent' ? percentAmount(magnitude) : magnitude;
        for (const mode of modes.keys()) {
          yield {locale, style, mode, value, start: Math.min(0, value), end: Math.max(0, value)};
        }
      }
    }
  }
  for (const mode of modes.keys()) {
    for (const [locale, style, value, start, end] of [
      ['en-IN', 'decimal', 1234567, 100000, 1234567],
      ['en-US', 'currency', 1000, 1000, 2000],
      ['en-US', 'currency', -1000, -2000, -1000],
      ['en-US', 'currency', -1000, -1000, -1000],
      ['es-ES', 'currency', 1000, -1000, 1000],
      ['fr-FR', 'currency', 1000, 1000, 2000],
      ['de-CH', 'currency', 1000, 1000, 2000],
      ['es-ES', 'currency', 1000 - step, 1000 - step, 1000],
      ['en-US', 'percent', 10, percentAmount(999), 10],
      ['ar-EG', 'percent', 12345, 10, 12345],
      ['en-US-u-va-posix', 'decimal', 1000, 1000, 10000],
    ]) yield {locale, style, mode, value, start, end};
    for (const [locale, style, input] of [
      ['en-US', 'decimal', '1,000'], ['es-ES', 'decimal', '1.000'],
      ['en-IN', 'decimal', '12,34,567'], ['de-CH', 'decimal', "1'000"],
      ['fr-FR', 'decimal', '1\u202f000'], ['ar-EG', 'decimal', '١٬٠٠٠'],
      ['en-US', 'currency', '1,000.25'], ['es-ES', 'percent', '1.000'],
      ['en-US-u-va-posix', 'decimal', '1,000'],
    ]) yield {locale, style, mode, value: 7, start: 0, end: 10, input};
  }
  // First change visible grouping, then change mode while the committed text stays the same.
  yield {locale: 'en-US', style: 'decimal', mode: 'always', value: 1000, start: 1000, end: 2000,
    input: '9,999', next: 'never'};
  yield {locale: 'es-ES', style: 'decimal', mode: 'auto', value: 7, start: 0, end: 10,
    input: '1.000', next: 'min2'};
}

export function groupingCheckpoints() {
  return [...cases()].flatMap(({input, next}, id) => {
    const phases = !input ? ['initial']
      : next ? ['initial', 'draft', 'live', 'blur']
        : ['initial', 'draft', 'enter', 'negative-draft', 'blur'];
    return phases.map(phase => ({id, phase}));
  });
}

export async function captureGrouping(makePage) {
  const page = await makePage('light', 1, '?locale');
  const field = page.getByRole('textbox', {name: 'Amount', exact: true});
  const outside = page.getByRole('button', {name: 'Outside', exact: true});
  const rows = [];
  const manifest = [];
  try {
    for (const [id, test] of [...cases()].entries()) {
      const {locale, style, mode, value, start, end, input = '', next = ''} = test;
      manifest.push([id, locale, style, mode, value, start, end, input, next].join('\t'));
      const load = async (grouping, revision) => {
        await page.evaluate(spec => window.setLocaleCase(spec), {...test, currency: 'EUR',
          key: String(id), revision, grouping: true, useGrouping: modes.get(grouping),
          spectrumProvider: true, sliderStep: step});
        await page.locator(`#behavior[data-case="${id}"][data-revision="${revision}"]`).waitFor({state: 'attached'});
      };
      const sample = async phase => {
        const observed = await field.evaluate(element => ({
          text: element.value, model: window.localeValue(), focused: document.activeElement === element,
          events: window.numericEvents.map(([, value]) => value),
        }));
        rows.push({id, phase, ...observed,
          slider: await page.locator('#locale-slider output').textContent(),
          range: await page.locator('#locale-range output').textContent()});
      };
      const enterDraft = async text => {
        await field.selectText();
        await field.press('Backspace');
        await field.pressSequentially(text);
      };
      await load(mode, 'initial');
      await page.evaluate(() => { window.numericEvents.length = 0; });
      await sample('initial');
      if (!input) continue;

      await enterDraft(input);
      await sample('draft');
      if (next) {
        await load(next, 'live');
        await sample('live');
      } else {
        await field.press('Enter');
        await sample('enter');
        await enterDraft('-' + input);
        await sample('negative-draft');
      }
      await outside.focus();
      await sample('blur');
    }
  } finally {
    await page.context().close();
  }
  return {rows, manifest: manifest.join('\n') + '\n'};
}
