// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';

export async function measureAnchors(browser, base, viewport) {
  const result = [];
  for (const kind of ['popover', 'menu', 'tooltip']) {
    for (const side of ['bottom', 'left', 'top', 'right']) {
      const page = await browser.newPage({viewport, reducedMotion: 'no-preference'});
      await page.goto(base + '/?scenario=motion-preference&kind=' + kind + '&placement=' + side);
      await page.locator('#motion-origin').focus();
      const rows = await page.evaluate(async kind => {
        const rows = [];
        let first, phase = 'enter';
        const start = performance.now();
        const sample = () => {
          const node = kind === 'menu' ? document.querySelector('[role=menu]')?.closest('[data-trigger]')
            : document.querySelector('#motion-surface')?.closest('[data-placement]');
          const style = node && getComputedStyle(node);
          const active = document.activeElement;
          if (node && !first) first = node;
          const row = {
            time: performance.now() - start, phase, open: window.motionOpen,
            same: node ? node === first : null, side: node?.getAttribute('data-placement'),
            focus: node?.contains(active) ? 'panel' : active?.id || active?.tagName,
            opacity: node ? Number(style.opacity) : null, translate: style?.translate,
            transitions: node?.getAnimations().map(a => {
              const {delay, duration, easing} = a.effect.getTiming();
              return {property: a.transitionProperty, delay, duration, easing};
            }) ?? []
          };
          rows.push(row);
          return row;
        };
        const change = (name, open) => {
          phase = name;
          window.motionSetOpen(open);
          sample();
        };
        await new Promise(requestAnimationFrame);
        await new Promise(requestAnimationFrame);
        window.motionSetOpen(true);
        while (performance.now() - start < 1700) {
          await new Promise(requestAnimationFrame);
          const f = sample();
          if (phase === 'enter' && f.opacity >= 0.4 && f.opacity < 0.95 && f.transitions.some(t => t.property === 'translate')) {
            change('close', false);
          } else if (phase === 'close' && f.opacity > 0 && f.opacity < rows.find(r => r.phase === 'close').opacity - 0.06) {
            change('reopen', true);
          } else if (phase === 'reopen' && f.opacity === 1 && !f.transitions.length) {
            change('settled', false);
          } else if (phase === 'settled' && f.opacity > 0 && f.opacity < 0.68) {
            change('reverse', true);
          } else if (phase === 'reverse' && f.opacity < 1 && f.opacity > rows.find(r => r.phase === 'reverse').opacity + 0.04) {
            change('dismiss', false);
          } else if (phase === 'dismiss' && f.opacity === null && f.focus === 'motion-origin') {
            break;
          }
        }
        return rows;
      }, kind);
      await page.close();
      check(kind, side, rows);
      result.push({kind, side, rows});
    }
  }
  return result;
}

function check(kind, side, rows) {
  const legs = ['enter', 'close', 'reopen', 'settled', 'reverse', 'dismiss'];
  const first = rows.findIndex(f => f.transitions.some(t => t.property === 'translate'));
  assert(first >= 0, kind + ' ' + side + ' never started moving');
  const active = rows.slice(first).filter(f => f.opacity !== null);
  const starts = active.filter((f, i) => !i || active[i - 1].phase !== f.phase);
  assert.deepEqual(starts.map(f => f.phase), legs);
  for (const f of active) {
    assert(f.same && f.side === side && f.opacity >= 0 && f.opacity <= 1);
    const [x, y = 0] = f.translate === 'none' ? [0] : f.translate.split(' ').map(Number.parseFloat);
    const offset = 4 * (1 - f.opacity);
    assert(Math.abs(x - (side === 'left' ? offset : side === 'right' ? -offset : 0)) < 0.005);
    assert(Math.abs(y - (side === 'top' ? offset : side === 'bottom' ? -offset : 0)) < 0.005);
    if (kind === 'tooltip') assert.equal(f.focus, 'motion-origin');
  }
  for (const f of starts) {
    const opening = ['enter', 'reopen', 'reverse'].includes(f.phase);
    assert.equal(f.open, opening);
    const duration = f.phase === 'enter' ? 200 : 200 * (opening ? 1 - f.opacity : f.opacity);
    if (f.phase === 'settled') assert.equal(f.opacity, 1);
    else if (f.phase !== 'enter') assert(duration > 0 && duration < 200);
    for (const name of ['opacity', 'translate']) {
      const timing = f.transitions.find(t => t.property === name);
      assert.equal(timing.delay, 0);
      assert.equal(timing.easing, opening ? 'ease' : 'cubic-bezier(0.5, 0, 1, 1)');
      assert(Math.abs(timing.duration - duration) < 0.25);
    }
    if (f.phase !== 'enter') {
      const previous = active[active.indexOf(f) - 1];
      assert(Math.abs(previous.opacity - f.opacity) < 0.001);
    }
  }
  assert.equal(rows.at(-1).opacity, null);
  assert.equal(rows.at(-1).focus, 'motion-origin');
}
