// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {join} from 'node:path';

const cases = [
  // First entry and the next arrow target, in forward and reverse order.
  ['plain', ['a', 'c', 'f', 'e'], 'multiple', 'checkbox'],
  ['disabled-ends', ['c', 'd', 'e', 'd'], 'multiple', 'checkbox', '', 'a,b,f'],
  ['selected', ['c', 'd', 'e', 'd'], 'multiple', 'checkbox', 'e,c'],
  ['single', ['d', 'e', 'd', 'c'], 'single', 'checkbox', 'd'],
  ['no-selection', ['a', 'c', 'f', 'e'], 'none', 'checkbox'],
  ['highlight', ['a', 'c', 'f', 'e'], 'single', 'highlight'],
  ['highlight-seed', ['c', 'd', 'e', 'd'], 'multiple', 'highlight', 'e,c'],
  ['all-disabled', Array(4).fill('grid'), 'multiple', 'checkbox', '', 'a,b,c', 3],
  ['empty', Array(4).fill('grid'), 'multiple', 'checkbox', '', 'b', 0],
  ['virtual', ['a', 'c', 'row-9999', 'row-9998'], 'multiple', 'checkbox', '', 'b', 10000],
  ['disabled-seed', null, 'multiple', 'checkbox', 'b']
];

export async function captureTabEntry(browser, origin, output) {
  assert.equal(browser.version(), '141.0.7390.37');
  const page = await browser.newPage({locale: 'en-US', viewport: {width: 420, height: 240}, deviceScaleFactor: 1});
  const lines = [];
  try {
    for (const [name, targets, mode, style, selected = '', disabled = 'b', count = 6] of cases) {
      const params = new URLSearchParams({mode, style, disabled, count});
      if (selected) params.set('selected', selected);
      for (const reverse of [false, true]) {
        await page.goto(origin + '/?' + params);
        await page.getByRole('grid', {name: 'Files'}).waitFor();
        const from = reverse ? 'after' : 'before';
        const enter = reverse ? 'Shift+Tab' : 'Tab';
        const exit = reverse ? 'Tab' : 'Shift+Tab';
        await page.locator('#' + from).focus();
        const steps = [enter, reverse ? 'ArrowUp' : 'ArrowDown', enter, exit, exit];
        const states = [];
        for (const key of steps) {
          await page.keyboard.press(key);
          const state = await page.evaluate(async seed => {
            await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
            const active = document.activeElement;
            const row = active.closest('[role=row]');
            const grid = document.querySelector('[role=grid]');
            const events = window.fixtureEvents.filter(([kind]) => kind === 'selection');
            const keys = events.at(-1)?.[1] ?? (seed ? seed.split(',').sort() : []);
            const r = row?.getBoundingClientRect();
            const g = grid.getBoundingClientRect();
            return {focus: row?.dataset.key ?? (active === grid ? 'grid' : active.id || 'other'),
              selected: keys.join(','), changes: events.length, visible: !row || (r.top >= g.top && r.bottom <= g.bottom),
              realized: grid.querySelectorAll('[role=row]').length, scroll: grid.scrollTop};
          }, selected);
          states.push(state);
        }
        if (!targets) {
          console.log('Disabled preselection (diagnostic only)', from, states);
          continue;
        }
        const [first, next] = targets.slice(reverse ? 2 : 0);
        assert.deepEqual(states.map(s => s.focus), [first, next, reverse ? 'before' : 'after', next, from], name);
        assert(states.every(s => s.visible), name + ' clipped focused row');
        if (count > 6 && reverse) assert(states[0].scroll > 0 && states[0].realized < count);
        lines.push([name, mode, style, count, disabled, selected, from, ...states.map(s =>
          [s.focus, s.selected, s.changes].join('/'))].join('\t'));
      }
    }
  } finally {
    await page.close();
  }
  await writeFile(join(output, 'listview-tab-entry.tsv'), lines.join('\n') + '\n');
  console.log(lines.length, 'ListView traversals recorded');
}
