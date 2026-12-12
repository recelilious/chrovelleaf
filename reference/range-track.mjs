// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const pair = field => field.split(',').map(Number);
export const cases = (await readFile(new URL('../examples/numbers/range-track-cases.tsv', import.meta.url), 'utf8'))
  .trimEnd().split(/\r?\n/).map(line => {
    const [id, axis, kind, grid, initial, press, move, offset, cross, owner, down, last] = line.split('\t');
    const [minimum, maximum, step] = pair(grid);
    return {id, axis, kind, minimum, maximum, step, initial: pair(initial), press: Number(press),
      move: move === '-' ? null : Number(move), offset: Number(offset), cross: Number(cross),
      owner, down: pair(down), last: pair(last)};
  });

export function expectedRows(test) {
  const {id, owner, initial, down, last, move} = test;
  const same = (a, b) => a[0] === b[0] && a[1] === b[1];
  const changed = same(initial, down) ? [] : [['change', ...down]];
  const rows = [{id, phase: 'press', owner, range: down, events: [...changed]}];
  if (move !== null) {
    if (!same(down, last)) changed.push(['change', ...last]);
    rows.push({id, phase: 'move', owner, range: last, events: [...changed]});
  }
  rows.push({id, phase: 'release', owner, range: last, events: [...changed, ['end', ...last]]});
  return rows;
}

export async function captureRangeTrack(makePage) {
  const page = await makePage('light', 1, '?range-track');
  const rows = [];
  try {
    for (const test of cases.filter(({axis}) => axis !== 'vertical')) {
      await page.evaluate(value => window.setRangeTrackCase(value), test);
      const section = page.locator(`#behavior[data-case="${test.id}"]`);
      const track = section.locator('[data-orientation]').filter({has: page.locator('input')}).last();
      const inputs = track.locator('input[type=range]');
      const bounds = await track.boundingBox();
      assert(bounds && await inputs.count() === 2, test.id);
      const multiplier = test.axis === 'rtl' ? -1 : 1;
      const point = (percent, cross = 0) => {
        const horizontal = test.axis === 'rtl' ? 100 - percent : percent;
        // A browser element's right edge is exclusive. Nudge endpoint track
        // presses inside its hit area while preserving the snapped value.
        const pos = test.kind === 'track' && !cross ? Math.min(bounds.width - 1, Math.max(1, bounds.width * horizontal / 100))
          : bounds.width * horizontal / 100 + test.offset * multiplier;
        return {x: bounds.x + pos, y: bounds.y + bounds.height / 2 + cross};
      };
      const down = point(test.press);
      const hit = await track.evaluate((rail, {x, y}) => {
        const target = document.elementFromPoint(x, y);
        if (!rail.contains(target)) return 'outside';
        const inputs = [...rail.querySelectorAll('input[type=range]')];
        return inputs.findIndex(input => [...rail.children].find(child => child.contains(input))?.contains(target));
      }, down);
      assert.equal(hit, test.kind === 'track' ? -1 : test.owner === 'lower' ? 0 : 1, test.id + ' hit area');
      const sample = async phase => {
        const result = await inputs.evaluateAll(items => ({
          owner: ['lower', 'upper'][items.indexOf(document.activeElement)] ?? 'outside',
          range: items.map(input => Number(input.value)),
          events: window.rangeTrackEvents
        }));
        return {id: test.id, phase, ...result};
      };
      assert.deepEqual(await inputs.evaluateAll(items => items.map(input => Number(input.value))), test.initial, test.id);
      await page.mouse.move(down.x, down.y);
      await page.mouse.down();
      const trace = [await sample('press')];
      if (test.move !== null) {
        const move = point(test.move, test.cross);
        await page.mouse.move(move.x, move.y);
        trace.push(await sample('move'));
      }
      await page.mouse.up();
      trace.push(await sample('release'));
      assert.deepEqual(trace, expectedRows(test), test.id);
      rows.push(...trace);
    }
    return rows;
  } finally {
    await page.context().close();
  }
}
