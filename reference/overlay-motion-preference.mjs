// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';

const controls = ['dialog', 'popover', 'tooltip'];

async function record(page, action, until) {
  return page.evaluate(async ({action, until}) => {
    const start = performance.now();
    if (action !== null) window.motionSetOpen(action);
    const result = [];
    do {
      const frame = window.motionFrame();
      result.push({...frame, elapsed: Math.round(performance.now() - start)});
      if (until === 'partial' ? frame.opacity > 0 && frame.opacity < 0.98
        : until === 'shown' ? result.length >= 3 && frame.opacity === 1 && !frame.exiting && !frame.entering
          && !frame.transitions.some(t => t.property === 'opacity' || t.property === 'translate') : frame.opacity === null) break;
      await new Promise(requestAnimationFrame);
    } while (performance.now() - start < 1800);
    return result;
  }, {action, until});
}

async function start(browser, url, viewport, kind, reducedMotion) {
  const page = await browser.newPage({viewport, reducedMotion});
  await page.goto(url + '/?scenario=motion-preference&kind=' + kind);
  await page.locator('#motion-origin').focus();
  await page.evaluate(kind => {
    const identities = new WeakMap();
    let serial = 0;
    window.motionFrame = () => {
      const panel = document.querySelector(kind === 'dialog' ? '[role=dialog]' : '#motion-surface');
      const node = panel?.closest('[data-placement]') ?? (panel?.parentElement?.hasAttribute('data-rac') ? panel.parentElement : panel);
      const backdrop = kind === 'dialog' && node?.parentElement?.parentElement;
      const style = node && getComputedStyle(node);
      const background = backdrop && getComputedStyle(backdrop);
      if (node && !identities.has(node)) identities.set(node, ++serial);
      return {
        reduced: matchMedia('(prefers-reduced-motion: reduce)').matches,
        open: window.motionOpen,
        focus: document.activeElement?.id || document.activeElement?.getAttribute('role') || document.activeElement?.tagName,
        focusWithin: node?.contains(document.activeElement) ?? false,
        surface: node ? identities.get(node) : null,
        opacity: style ? Number(style.opacity) : null,
        translate: style?.translate ?? null,
        entering: Boolean(node?.hasAttribute('data-entering')),
        exiting: Boolean(node?.hasAttribute('data-exiting')),
        duration: style?.transitionDuration ?? null,
        delay: style?.transitionDelay ?? null,
        backdrop: background && {opacity: Number(background.opacity), duration: background.transitionDuration,
          delay: background.transitionDelay},
        transitions: node?.getAnimations().map(a => ({property: a.transitionProperty, ...a.effect.getTiming()})) ?? []
      };
    };
  }, kind);
  return page;
}

const partial = frame => frame.opacity > 0 && frame.opacity < 0.98;
const opacityTiming = (frames, duration, delay = 0) => frames.some(f => f.transitions.some(t =>
  t.property === 'opacity' && t.duration === duration && t.delay === delay));

function assertOpening(rows, kind, reduced) {
  assert(rows.every(row => row.reduced === reduced), `${kind} preference differs`);
  assert.equal(rows.at(-1).opacity, 1, `${kind} opens`);
  assert(rows.some(partial), `${kind} paints partial entrance: ${JSON.stringify(rows)}`);
  assert(opacityTiming(rows, kind === 'dialog' ? 250 : 200, kind === 'dialog' ? 160 : 0), `${kind} uses pinned enter timing`);
  assert(rows.some(f => f.translate !== 'none' && f.translate !== '0px' && f.translate !== null), `${kind} has travel`);
  if (kind === 'dialog') assert(rows.some(f => f.backdrop?.duration === '0.25s' && f.backdrop.delay === '0s' && partial(f.backdrop)));
  if (kind === 'tooltip') assert(rows.every(f => f.focus === 'motion-origin'));
  else assert(rows.at(-1).focusWithin, `${kind} focuses its open surface`);
}

export async function measureMotionPreference(browser, url, viewport) {
  const result = {};
  for (const kind of controls) {
    const expectedExit = kind === 'dialog' ? 130 : 200;
    const activateChild = page => kind === 'tooltip' ? Promise.resolve() : page.locator('#motion-child').focus();
    const profiles = {};
    for (const preference of ['no-preference', 'reduce']) {
      const page = await start(browser, url, viewport, kind, preference);
      const enter = await record(page, true, 'shown');
      assertOpening(enter, kind, preference === 'reduce');
      await activateChild(page);
      const beforeReversal = await record(page, false, 'partial');
      assert(partial(beforeReversal.at(-1)), `${kind} remains visible in exit before reversal`);
      assert(opacityTiming(beforeReversal, expectedExit), `${kind} uses pinned exit timing`);
      const focus = kind === 'tooltip' ? 'motion-origin' : 'motion-child';
      assert.equal(beforeReversal.at(-1).focus, focus, `${kind} keeps focus through the fade`);
      const reversal = await record(page, true, 'shown');
      assert.equal(reversal.at(-1).opacity, 1, `${kind} reopens`);
      assert(reversal.every(f => f.surface === beforeReversal.at(-1).surface), `${kind} reuses the exiting surface`);
      assert(reversal.every(f => f.focus === focus), `${kind} retains focus on reversal`);
      await activateChild(page);
      const exit = await record(page, false, 'gone');
      assert(exit.some(partial), `${kind} paints partial exit`);
      if (kind === 'dialog') assert(exit.some(f => f.backdrop?.duration === '0.13s' && partial(f.backdrop)));
      assert.equal(exit.at(-1).opacity, null, `${kind} unmounts at exit completion`);
      await page.waitForFunction(() => document.activeElement?.id === 'motion-origin');
      profiles[preference] = {enter, beforeReversal, reversal, exit, restored: await page.evaluate(() => window.motionFrame())};
      if (kind === 'dialog') {
        // A live reversal keeps the old element. After unmount, the new modal
        // must start a complete entry even when opened again immediately.
        assert(reversal.every(f => f.translate === 'none' || f.translate === '0px'), 'reversal stays centered');
        const remount = await record(page, true, 'shown');
        assertOpening(remount, kind, preference === 'reduce');
        assert(remount.every(f => f.surface !== enter.at(-1).surface), 'completed exit unmounts the old surface');
        assert(remount.some(f => f.opacity === 0 && f.translate === '0px 20px'),
          'a new dialog starts 20px below its resting position');
        profiles[preference].remount = remount;
      }
      await page.close();
    }
    const page = await start(browser, url, viewport, kind, 'no-preference');
    const enterBeforeSwitch = await record(page, true, 'partial');
    assert(partial(enterBeforeSwitch.at(-1)), `${kind} has an entrance to interrupt`);
    await page.emulateMedia({reducedMotion: 'reduce'});
    const enterAfterSwitch = await record(page, null, 'shown');
    assert(enterAfterSwitch.every(row => row.reduced) && enterAfterSwitch.some(partial), `${kind} continues entrance after reduce`);
    assert.equal(enterAfterSwitch.at(-1).opacity, 1);
    await activateChild(page);
    await page.emulateMedia({reducedMotion: 'no-preference'});
    const exitBeforeSwitch = await record(page, false, 'partial');
    assert(partial(exitBeforeSwitch.at(-1)), `${kind} has an exit to interrupt`);
    await page.emulateMedia({reducedMotion: 'reduce'});
    const exitAfterSwitch = await record(page, null, 'gone');
    assert(exitAfterSwitch.every(row => row.reduced) && exitAfterSwitch.some(partial), `${kind} continues exit after reduce`);
    assert.equal(exitAfterSwitch.at(-1).opacity, null);
    assert(exitAfterSwitch.some(row => partial(row) && row.focus === (kind === 'tooltip' ? 'motion-origin' : 'motion-child')));
    await page.waitForFunction(() => document.activeElement?.id === 'motion-origin');
    profiles.liveSwitch = {enterBeforeSwitch, enterAfterSwitch, exitBeforeSwitch, exitAfterSwitch,
      restored: await page.evaluate(() => window.motionFrame())};
    await page.close();
    result[kind] = profiles;
  }
  return result;
}
