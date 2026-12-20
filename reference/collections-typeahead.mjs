// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {join} from 'node:path';

// The labels stay Alpha, Bravo (disabled), Charlie and Delta. Only textValue varies.
// The final string records the focused key after each input, starting after Tab and Space.
const cases = [
  ['accent', 'en-US', 'Écho', 'École', 'Echo', 'e', 'c'],
  ['turkish', 'tr-TR', 'istanbul', 'Izmir', 'İzmir', 'i', 'd'],
  ['english', 'en-US', 'istanbul', 'Izmir', 'İzmir', 'i', 'c'],
  ['swedish', 'sv-SE', 'Apple', 'Åland', 'Aarhus', 'a', 'd'],
  ['english-ring', 'en-US', 'Apple', 'Åland', 'Aarhus', 'a', 'c'],
  ['spanish', 'es-ES', 'Norte', 'Ñandú', 'Nube', 'n', 'd'],
  ['inclusive', 'fr-FR', 'École', 'Été', 'École', 'End,e', 'dd'],
  ['wrap', 'fr-FR', 'École', 'Été', 'Nord', 'End,e', 'dc'],
  ['buffer', 'fr-FR', 'Café noir', 'Café au lait', 'Café noir', 'c,a,f,e,Space,n', 'cccccd'],
  ['miss-reset', 'fr-FR', 'Öland', 'Été', 'Öland', 'e,z,o', 'ccd'],
  ['decomposed', 'en-US', 'Été', 'E\u0301té', 'Etna', 'e,t', 'cd'],
  ['supplementary', 'en-US', '🚀A', '🚀B', '🚀A', '🚀,a', 'cd'],
  ['no-expansion', 'de-DE', 'SS', 'ßa', 'SS', 's,s', 'ad']
];

export async function captureTypeahead(browser, origin, output) {
  assert.equal(browser.version(), '141.0.7390.37');
  const lines = [];
  for (const [name, locale, b, c, d, input, expected] of cases) {
    const page = await browser.newPage({locale, viewport: {width: 420, height: 240}, deviceScaleFactor: 1});
    try {
      const values = {a: 'Start', b, c, d};
      await page.goto(origin + '/?count=4&action&search-values=' + encodeURIComponent(JSON.stringify(values)));
      await page.getByRole('grid', {name: 'Files'}).waitFor();
      assert.equal(await page.evaluate(() => navigator.language), locale);
      await page.locator('#before').focus();
      await page.keyboard.press('Tab');
      await page.keyboard.press('Space');
      const state = () => page.evaluate(() => ({
        focus: document.activeElement?.closest('[role=row]')?.dataset.key,
        selection: [...document.querySelectorAll('[role=row][aria-selected=true]')].map(r => r.dataset.key),
        events: window.fixtureEvents
      }));
      const seed = {focus: 'a', selection: ['a'], events: [['selection', ['a']]]};
      assert.deepEqual(await state(), seed, name + ' seed');
      const cdp = await page.context().newCDPSession(page);
      let focus = '';
      for (const key of input.split(',')) {
        if (key === '🚀') {
          // Playwright's US keyboard layout does not map supplementary characters.
          for (const type of ['keyDown', 'keyUp']) {
            await cdp.send('Input.dispatchKeyEvent', {type, key, text: type === 'keyDown' ? key : ''});
          }
        } else {
          await page.keyboard.press(key);
        }
        const current = await state();
        assert.deepEqual(current, {...seed, focus: current.focus}, name + ' selection');
        focus += current.focus;
      }
      assert.equal(focus, expected, name);
      // A live action distinguishes silent focus changes from an unwired callback.
      for (const key of ['Escape', 'Home', 'Enter']) await page.keyboard.press(key);
      assert.deepEqual(await state(), {
        focus: 'a', selection: [], events: [...seed.events, ['selection', []], ['action', 'a']]
      }, name + ' action control');
      lines.push([name, locale, b, c, d, input, focus].join('\t'));
    } finally {
      await page.close();
    }
  }
  await writeFile(join(output, 'listview-typeahead.tsv'), lines.join('\n') + '\n');
  console.log('Captured ' + lines.length + ' ListView typeahead cases in Chromium ' + browser.version());
}
