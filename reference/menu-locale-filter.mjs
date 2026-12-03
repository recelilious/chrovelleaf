import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const cases = JSON.parse(readFileSync(new URL('../examples/menus-consumer/src/locale-filter-cases.json', import.meta.url)));

export async function localizedOptions(browser, origin) {
  const result = {};
  const page = await browser.newPage({viewport: {width: 640, height: 470}});
  try {
    const locales = [...new Set(cases.map(([, locale]) => locale))];
    result.ignorePunctuation = await page.evaluate(tags => Object.fromEntries(tags.map(locale => [locale,
      new Intl.Collator(locale, {usage: 'search', sensitivity: 'base'}).resolvedOptions().ignorePunctuation])), locales);
    assert.deepEqual(Object.values(result.ignorePunctuation), locales.map(() => false));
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
        result[kind][id] = {locale, visible: expected, committed, inputFocused: true};
      }
    }
    return result;
  } finally {
    await page.context().close();
  }
}
