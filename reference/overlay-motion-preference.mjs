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

async function start(browser, url, viewport, kind, reducedMotion, variant = '') {
  const page = await browser.newPage({viewport, reducedMotion});
  await page.goto(url + '/?scenario=motion-preference&kind=' + kind + '&variant=' + variant);
  await page.locator('#motion-origin').focus();
  await page.evaluate(kind => {
    const identities = new WeakMap();
    let serial = 0;
    window.motionFrame = () => {
      const panel = document.querySelector(kind === 'dialog' ? '[role=dialog], [role=alertdialog]' : '#motion-surface');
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
          delay: background.transitionDelay, transitions: backdrop.getAnimations().map(a => a.effect.getTiming())},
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

function checkModalDelay(rows, mode, reduced) {
  const before = rows.find(f => f.phase === 'before-close');
  const exit = rows.filter(f => f.phase === 'exit');
  const first = exit[0];
  const active = rows.slice(rows.indexOf(before)).filter(f => f.surface !== null);
  const timing = (frame, property) => frame.transitions.find(t => t.property === property);
  const offset = f => f.translate === 'none' || f.translate === '0px' ? 0 : Number.parseFloat(f.translate.split(' ')[1]);
  assert(rows.every(f => f.reduced === reduced));
  assert(before.focusWithin && before.open && first.exiting && !first.open);
  assert(active.every(f => f.surface === before.surface && f.focusWithin && f.focus === before.focus));
  assert.equal(first.opacity, before.opacity);
  assert.equal(first.translate, before.translate);
  const backdrop = first.backdrop.transitions[0];
  assert.equal(backdrop.easing, 'cubic-bezier(0.45, 0, 0.4, 1)');
  assert.equal(backdrop.delay, 0);
  assert(Math.abs(backdrop.duration - 130 * first.backdrop.opacity) < 0.5);
  if (mode === 'settled') {
    assert.equal(first.opacity, 1);
    assert.equal(timing(first, 'opacity').duration, 130);
    assert(exit.some(partial));
    assert(active.every(f => offset(f) === 0));
  } else {
    assert.equal(first.opacity, 0);
    assert.equal(offset(first), 20);
    assert.equal(timing(first, 'opacity'), undefined);
    assert.equal(timing(first, 'translate').duration, 250);
    assert.equal(timing(first, 'translate').delay, 160);
    assert(active.some(f => f.opacity === 0 && offset(f) > 0 && offset(f) < 20));
    assert(active.every((f, i) => !i || offset(f) <= offset(active[i - 1]) + 0.01));
  }
  if (mode === 'reopen') {
    const resumed = rows.filter(f => f.phase === 'reopen');
    assert.equal(resumed[0].opacity, 0);
    assert.equal(timing(resumed[0], 'opacity').delay, 160);
    assert.equal(timing(resumed[0], 'opacity').duration, 250);
    assert(resumed.some(f => offset(f) === 0 && partial(f)));
    assert.equal(resumed.at(-1).opacity, 1);
  } else {
    if (mode === 'dismiss') assert(active.every(f => f.opacity === 0));
    assert.equal(exit.at(-1).surface, null);
    assert.equal(exit.at(-1).focus, 'motion-origin');
  }
}

export async function measureDelayKeys(browser, url, viewport) {
  const cases = [];
  for (const variant of ['dialog', 'custom', 'alert', 'fullscreen', 'fullscreenTakeover']) {
    for (const key of variant === 'alert' ? ['Escape', 'Enter'] : ['Escape']) {
      const page = await start(browser, url, viewport, 'dialog', 'no-preference', variant);
      const before = await page.evaluate(async () => {
        window.motionSetOpen(true);
        const started = performance.now();
        while (performance.now() - started < 1000) {
          await new Promise(requestAnimationFrame);
          const f = window.motionFrame();
          if (f.opacity === 0 && f.backdrop?.opacity >= 0.12 && f.transitions.some(t => t.property === 'translate')) break;
        }
        document.querySelector('#motion-child, [data-testid="rsp-AlertDialog-confirmButton"]').focus();
        return window.motionFrame();
      });
      const sample = () => page.evaluate(() => ({...window.motionFrame(), events: [...window.overlayTrace]}));
      await page.keyboard.press(key);
      const first = await sample();
      await page.keyboard.press(key);
      const second = await sample();
      assert(before.open && before.surface && before.focusWithin && before.opacity === 0);
      for (const sample of [first, second]) {
        assert(!sample.open && sample.exiting && sample.opacity === 0);
        assert.equal(sample.surface, before.surface);
        assert.equal(sample.focus, before.focus);
      }
      const primary = key === 'Enter';
      assert.deepEqual(first.events, primary ? ['close', 'primary'] : ['close']);
      assert.deepEqual(second.events, primary ? ['close', 'primary', 'primary'] : ['close']);
      await page.waitForFunction(() => !window.motionFrame().surface
        && document.activeElement?.id === 'motion-origin', null, {timeout: 2000});
      const after = await sample();
      assert.deepEqual(after.events, second.events);
      assert(!after.open && after.surface === null);
      assert.equal(after.focus, 'motion-origin');
      cases.push({variant, key, before, first, second, after});
      await page.close();
    }
  }
  return cases;
}

export async function measureModalDelay(browser, url, viewport) {
  const results = [];
  for (const variant of ['dialog', 'custom', 'alert', 'fullscreen', 'fullscreenTakeover']) {
    for (const preference of ['no-preference', 'reduce']) {
      for (const mode of ['dismiss', 'reopen', 'settled']) {
        const page = await start(browser, url, viewport, 'dialog', preference, variant);
        const rows = await page.evaluate(async mode => {
          const rows = [];
          const first = performance.now();
          let phase = 'entry', closedAt;
          const sample = () => {
            const f = {...window.motionFrame(), phase, elapsed: Math.round(performance.now() - first)};
            rows.push(f);
            return f;
          };
          window.motionSetOpen(true);
          for (;;) {
            await new Promise(requestAnimationFrame);
            const f = sample();
            if (f.elapsed > 1800) throw Error('Delayed modal stuck in ' + phase);
            const ready = mode === 'settled' ? f.opacity === 1 && f.transitions.length === 0
              : f.opacity === 0 && f.backdrop?.opacity >= 0.03 && f.transitions.some(t => t.property === 'translate');
            if (phase === 'entry' && ready) {
              const child = document.querySelector('#motion-child, [data-testid="rsp-AlertDialog-confirmButton"]');
              child.focus();
              phase = 'before-close';
              sample();
              window.motionSetOpen(false);
              phase = 'exit';
              closedAt = f.elapsed;
              sample();
            } else if (phase === 'exit' && mode === 'reopen' && f.elapsed - closedAt >= 28) {
              window.motionSetOpen(true);
              phase = 'reopen';
              sample();
            } else if (phase === 'exit' && mode !== 'reopen' && f.opacity === null && f.focus === 'motion-origin') {
              break;
            } else if (phase === 'reopen' && f.opacity === 1 && f.transitions.length === 0) {
              break;
            }
          }
          return rows;
        }, mode);
        checkModalDelay(rows, mode, preference === 'reduce');
        results.push({variant, preference, mode, rows});
        await page.close();
      }
    }
  }
  return results;
}

async function interruptEntry(page, reopen) {
  return page.evaluate(async reopen => {
    const rows = [];
    const start = performance.now();
    let phase = 'enter';
    window.motionSetOpen(true);
    for (;;) {
      await new Promise(requestAnimationFrame);
      const frame = window.motionFrame();
      const elapsed = Math.round(performance.now() - start);
      rows.push({...frame, phase, elapsed});
      if (elapsed > 2000) throw Error('Dialog interruption timed out in ' + phase);
      if (phase === 'enter' && frame.opacity >= 0.35) {
        document.querySelector('#motion-child').focus();
        window.motionSetOpen(false);
        phase = 'exit';
        rows.push({...window.motionFrame(), phase, elapsed});
      } else if (phase === 'exit' && frame.opacity === null) {
        break;
      } else if (phase === 'exit' && reopen && frame.opacity > 0 && frame.opacity < rows.find(f => f.phase === 'exit').opacity) {
        window.motionSetOpen(true);
        phase = 'reopen';
        rows.push({...window.motionFrame(), phase, elapsed});
      } else if (phase === 'reopen' && frame.opacity === 1 && frame.transitions.length === 0) {
        break;
      }
    }
    return rows;
  }, reopen);
}

function checkInterruption(rows, reopen, reduced) {
  const exit = rows.filter(f => f.phase === 'exit');
  const reversal = rows.filter(f => f.phase === 'reopen');
  const first = exit[0];
  const offset = f => f.translate === 'none' || f.translate === '0px' ? 0 : Number.parseFloat(f.translate.split(' ')[1]);
  const timing = (frame, property) => frame.transitions.find(t => t.property === property);
  assert(rows.every(f => f.reduced === reduced));
  assert(first.opacity >= 0.35 && first.opacity < 0.8 && first.surface !== null);
  assert(Math.abs(offset(first) - 20 * (1 - first.opacity)) < 0.1);
  assert.equal(timing(first, 'opacity').delay, 0);
  assert(Math.abs(timing(first, 'opacity').duration - 130 * first.opacity) < 0.5);
  assert.equal(timing(first, 'translate').duration, 250);
  assert.equal(timing(first, 'translate').delay, 160);
  const live = [...exit, ...reversal].filter(f => f.surface !== null);
  assert(live.every(f => f.surface === first.surface && f.focus === 'motion-child'));
  assert(live.every((f, i) => !i || offset(f) <= offset(live[i - 1]) + 0.01));
  assert(exit.some(f => partial(f) && f.opacity < first.opacity && offset(f) > 0 && offset(f) < offset(first)));
  if (reopen) {
    const resumed = reversal[0];
    assert.equal(timing(resumed, 'opacity').delay, 160);
    assert(Math.abs(timing(resumed, 'opacity').duration - 250 * (1 - resumed.opacity)) < 0.5);
    assert(reversal.some(f => f.opacity === resumed.opacity && offset(f) < offset(resumed)));
    assert.equal(reversal.at(-1).opacity, 1);
    assert.equal(offset(reversal.at(-1)), 0);
  } else {
    assert(exit.some(f => f.opacity === 0 && offset(f) > 0 && timing(f, 'translate')));
    assert.equal(exit.at(-1).surface, null);
  }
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
        for (const reopen of [false, true]) {
          const fresh = await start(browser, url, viewport, kind, preference);
          const rows = await interruptEntry(fresh, reopen);
          checkInterruption(rows, reopen, preference === 'reduce');
          if (!reopen) await fresh.waitForFunction(() => document.activeElement?.id === 'motion-origin');
          profiles[preference][reopen ? 'interruptedReversal' : 'interruptedExit'] = rows;
          await fresh.close();
        }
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
