import assert from 'node:assert/strict';

const cases = [
  ['canonical', 'en-US', 'Cafe\u0301', 'caf\u00e9', true],
  ['accent', 'en-US', 'Caf\u00e9', 'cafe', true],
  ['english-i', 'en-US', 'ISPARTA', 'is', true],
  ['turkish-dotless', 'tr-TR', 'ISPARTA', '\u0131s', true],
  ['turkish-dotted', 'tr-TR', '\u0130zmir', 'iz', true],
  ['turkish-distinction', 'tr-TR', 'ISPARTA', 'is', false],
  ['english-ring', 'en-US', '\u00c5re', 'are', true],
  ['swedish-ring', 'sv-SE', '\u00c5re', 'are', false],
  ['german-expansion', 'de-DE', 'Stra\u00dfe', 'strasse', false],
  ['punctuation', 'en-US', 'A-B', 'ab', false],
  ['custom-hit', 'tr-TR', '\u0130zmir', 'match', true, true],
  ['custom-miss', 'tr-TR', '\u0130zmir', 'iz', false, true],
];

export async function localizedOptions(browser, origin) {
  const result = {};
  const page = await browser.newPage({viewport: {width: 640, height: 470}});
  try {
    for (const [kind, probes] of [
      ['combo', cases], ['autocomplete', cases],
      ['unfiltered', [['unrelated', 'sv-SE', '\u00c5re', 'unrelated', true]]],
    ]) {
      result[kind] = {};
      for (const [id, locale, label, query, expected, custom] of probes) {
        const params = new URLSearchParams({'option-kind': kind, 'option-locale': locale, 'option-label': label});
        if (custom) params.set('option-custom', '');
        await page.goto(`${origin}/?${params}`);
        const field = page.getByRole(kind === 'combo' ? 'combobox' : 'searchbox', {name: 'Localized option'});
        const row = page.getByRole(kind === 'combo' ? 'option' : 'menuitem', {name: label, exact: true});
        await field.focus();
        if (kind === 'combo') await field.press('ArrowDown');
        await row.waitFor();
        await field.fill(query);
        try { await row.waitFor({state: expected ? 'visible' : 'hidden', timeout: 3000}); }
        catch (error) { throw new Error(`${kind}/${id} option visibility`, {cause: error}); }
        assert.equal(await field.inputValue(), query, id);
        assert(await field.evaluate(input => input === document.activeElement), id);
        let committed = null;
        if (expected && kind !== 'unfiltered') {
          await field.press('ArrowDown');
          await field.press('Enter');
          const event = kind === 'combo' ? 'choice' : 'action';
          await page.waitForFunction(type => window.menuTrace.some(entry => entry[0] === type), event);
          committed = await page.evaluate(type => window.menuTrace.find(entry => entry[0] === type)[1], event);
          assert.equal(committed, 'candidate', id);
        }
        result[kind][id] = {locale, visible: expected, committed};
      }
    }
    return result;
  } finally {
    await page.context().close();
  }
}
