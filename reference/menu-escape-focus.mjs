// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const plan = JSON.parse(await readFile(new URL('../examples/menus-consumer/src/menu-escape-focus-cases.json', import.meta.url)));
const until = (page, predicate) => page.waitForFunction(predicate, undefined, {timeout: 2700});

export function capture() {
  const start = performance.now();
  const read = () => {
    const menu = document.querySelector('[role="menu"][aria-label="Commands"]');
    const child = document.querySelector('[role="menu"][aria-label="Branch"]');
    const panel = menu?.closest('[data-trigger]');
    const active = document.activeElement;
    const row = active?.closest('[role="menuitem"]');
    return {
      ms: performance.now() - start, open: window.tabCycleOpen, painted: Boolean(panel),
      entering: panel?.hasAttribute('data-entering') ?? false,
      exiting: panel?.hasAttribute('data-exiting') ?? false,
      opacity: panel ? Number(getComputedStyle(panel).opacity) : 0,
      child: Boolean(child && !child.closest('[data-exiting]')),
      focus: row ? row.textContent.trim() : active === menu ? 'menu' : active === child ? 'child-menu'
        : active?.id === 'tab-trigger' ? 'trigger' : active === document.body ? 'body' : active?.id ?? '',
      callbackFocus: window.escapeCallbackFocus ?? null,
      events: window.menuTrace.filter(([name]) => name === 'open' || name === 'action')
    };
  };
  const keys = [];
  const focus = [];
  const frames = [];
  function frame() {
    frames.push(read());
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
  document.addEventListener('focusin', () => focus.push(read()), true);
  for (const type of ['keydown', 'keyup']) {
    document.addEventListener(type, e => {
      if (e.key === 'Escape') keys.push({type, repeat: e.repeat, ...read()});
    }, true);
  }
  window.escapeProbe = {read, keys, focus, frames};
}

export async function open(page, mode, point) {
  if (mode === 'keyboard') {
    await page.locator('#tab-trigger').focus();
    await page.keyboard.press('ArrowDown');
  } else {
    const button = mode === 'context' ? 'right' : 'left';
    await page.mouse.move(...point);
    await page.mouse.down({button});
    if (mode === 'long-press') await until(page, () => window.tabCycleOpen);
    await page.mouse.up({button});
  }
  await until(page, () => window.tabCycleOpen);
}

async function run(page, origin, mode, path) {
  const shape = path === 'nested-repeat' ? 'nested' : path === 'empty' ? 'empty' : 'row';
  await page.emulateMedia({reducedMotion: path === 'reduced' ? 'reduce' : 'no-preference'});
  await page.goto(`${origin}/?tab-cycle=${mode}&shape=${shape}&escape-focus=${path}`);
  const trigger = page.locator('#tab-trigger');
  await trigger.waitFor();
  const {x, y, width, height} = await trigger.boundingBox();
  const point = [x + width / 2, y + height / 2];
  await page.evaluate(capture);
  await page.locator('#before').focus();
  await open(page, mode, point);
  const states = {};
  const mark = async name => { states[name] = await page.evaluate(() => window.escapeProbe.read()); };
  if (path === 'entering') {
    await until(page, () => {
      const {opacity, focus} = window.escapeProbe.read();
      return opacity > 0 && opacity < 0.9 && (focus === 'menu' || focus === 'Alpha');
    });
  } else {
    if (path === 'reduced') await until(page, () =>
      window.escapeProbe.frames.filter(sample => sample.open && sample.opacity === 1).length >= 3);
    else await until(page, () => {
      const {frames, read} = window.escapeProbe;
      const current = read();
      return current.opacity === 1 && !current.entering
        && frames.some(sample => sample.open && sample.opacity > 0 && sample.opacity < 1);
    });
    if (path !== 'empty' && path !== 'reduced') {
      const label = path === 'nested-repeat' ? 'Branch' : 'Bravo';
      if (mode === 'keyboard') await page.keyboard.press('ArrowDown');
      else {
        const bounds = await page.getByRole('menuitem', {name: label}).boundingBox();
        await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
      }
      await page.waitForFunction(label => window.escapeProbe.read().focus === label, label, {timeout: 2700});
      if (path === 'nested-repeat') {
        await page.keyboard.press('ArrowRight');
        await until(page, () => window.escapeProbe.read().focus === 'Child first');
      }
    }
  }
  await mark('ready');
  await page.keyboard.down('Escape');
  await mark('first');
  if (path === 'repeat' || path === 'nested-repeat') {
    await page.keyboard.down('Escape');
    await mark('repeat');
  }
  await page.keyboard.up('Escape');
  if (path === 'nested-repeat' && (await page.evaluate(() => window.tabCycleOpen))) {
    await page.keyboard.press('Escape');
    await mark('second-press');
  }
  if (['host-exit', 'reopen', 'reopen-host', 'repeat'].includes(path)) {
    await until(page, () => {
      const {exiting, opacity} = window.escapeProbe.read();
      return exiting && opacity > 0 && opacity < 1;
    });
    await mark('exit');
  }
  if (path === 'host-exit' || path === 'reopen-host') {
    await page.locator('#after').focus();
    await mark('host');
  }
  if (path.startsWith('reopen')) {
    await open(page, mode, point);
    await mark('reopen-dispatch');
    await until(page, () => window.escapeProbe.read().focus === 'body');
    await mark('reopened');
    await page.keyboard.press('Escape');
    await mark('gated');
    if (await page.evaluate(() => window.tabCycleOpen)) {
      await page.keyboard.press('Tab');
      await mark('recovered');
      await page.keyboard.press('Escape');
      await mark('reclosed');
    }
  }
  await until(page, () => !window.escapeProbe.read().painted);
  // The FocusScope can restore on the animation frame following removal.
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await mark('settled');
  const observations = await page.evaluate(() => {
    const {keys, focus, frames} = window.escapeProbe;
    return {keys, focus, frames};
  });
  if (path === 'entering') assert.ok(observations.keys[0].opacity > 0 && observations.keys[0].opacity < 1);
  return {states, ...observations};
}

export async function menuEscapeFocus(browser, origin) {
  const page = await browser.newPage({viewport: {width: 640, height: 420}});
  try {
    const cases = {};
    for (const mode of plan.modes) {
      cases[mode] = {};
      for (const path of [...plan.paths, ...(plan.extra[mode] ?? [])]) {
        try {
          const trace = await run(page, origin, mode, path);
          cases[mode][path] = trace;
          console.log(mode, path, JSON.stringify(trace.states));
        } catch (error) {
          const state = await page.evaluate(() => window.escapeProbe?.read());
          throw new Error(`${mode}/${path}: ${JSON.stringify(state)}`, {cause: error});
        }
      }
    }
    return cases;
  } finally {
    await page.context().close();
  }
}
